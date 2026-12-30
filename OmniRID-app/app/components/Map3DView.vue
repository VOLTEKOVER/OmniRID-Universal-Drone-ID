<script setup lang="ts">
import type * as T from 'three'
import type { AdsbAircraft } from '~/composables/useAdsbTraffic'
import { basemapTileSource, OSM_LAYER_META, type BasemapId, type OsmLayerId } from '~/config/mapLayers'
import { zoneColor, type UasZoneFeature } from '~/config/uasZones'
import type { GeoJsonFeature, OsmElement } from '~/utils/osm'
import { fetchOverpass } from '~/utils/osm'
import { solarPosition } from '~/utils/solar'
import { fetchElevationGrid, gridElevation, type TerrainGrid } from '~/utils/terrain'

interface Map3DPoint {
  lat: number
  lng: number
}

interface Map3DDrone extends Map3DPoint {
  altitudeAgl: number | null
  altitudeMsl: number | null
}

interface Map3DNearby extends Map3DPoint {
  id?: string
  alt?: number | string
  altitude?: number | string
}

const props = withDefaults(defineProps<{
  center: Map3DPoint
  dark?: boolean
  basemap?: BasemapId
  zones?: UasZoneFeature[]
  showZones?: boolean
  route?: Map3DPoint[]
  routeAltitudeAgl?: number
  drone?: Map3DDrone | null
  takeoff?: Map3DPoint | null
  aircraft?: AdsbAircraft[]
  showTraffic?: boolean
  nearby?: Map3DNearby[]
  measurePoints?: Map3DPoint[]
  weatherPoint?: Map3DPoint | null
  osmFeatures?: Partial<Record<OsmLayerId, GeoJsonFeature[]>>
  osmEnabled?: Partial<Record<OsmLayerId, boolean>>
  rainRadarUrl?: string | null
}>(), {
  dark: true,
  basemap: 'street',
  zones: () => [],
  showZones: true,
  route: () => [],
  routeAltitudeAgl: 50,
  drone: null,
  takeoff: null,
  aircraft: () => [],
  showTraffic: true,
  nearby: () => [],
  measurePoints: () => [],
  weatherPoint: null,
  osmFeatures: () => ({}),
  osmEnabled: () => ({}),
  rainRadarUrl: null
})

const basemapCredit = computed(() => basemapTileSource(props.basemap, props.dark).credit)

const emit = defineEmits<{
  'close': []
  'map-click': [point: Map3DPoint]
}>()

interface OrbitControlsLike {
  target: T.Vector3
  enableDamping: boolean
  dampingFactor: number
  minDistance: number
  maxDistance: number
  minPolarAngle: number
  maxPolarAngle: number
  screenSpacePanning: boolean
  autoRotate: boolean
  autoRotateSpeed: number
  update: () => void
  dispose: () => void
}

const SPAN_M = 1600
const BUILDING_RADIUS_M = 450
const MAX_BUILDINGS = 140
const MAX_TREES = 180
const MAX_GREEN_AREAS = 32
const MAX_ZONE_POLYGONS = 120
const MAX_CONTEXT_FEATURES = 260
const MAX_AIRCRAFT = 60
const MAX_ZONE_HEIGHT_M = 650
const METRES_PER_DEG_LAT = 111_132

const container = ref<HTMLElement | null>(null)
const loading = ref(true)
const warning = ref('')
const buildingCount = ref(0)
const zoneCount = ref(0)
const trafficCount = ref(0)
const treeCount = ref(0)
const terrainLabel = ref('')
const autoRotate = ref(false)
const viewApi = ref<{
  reset: () => void
  top: () => void
  setAutoRotate: (value: boolean) => void
  zoomIn: () => void
  zoomOut: () => void
} | null>(null)

let cleanup: (() => void) | undefined
let disposed = false

const resetView = () => viewApi.value?.reset()
const topView = () => viewApi.value?.top()
const zoomIn = () => viewApi.value?.zoomIn()
const zoomOut = () => viewApi.value?.zoomOut()
const toggleAutoRotate = () => {
  autoRotate.value = !autoRotate.value
  viewApi.value?.setAutoRotate(autoRotate.value)
}
defineExpose({ resetView, topView, toggleAutoRotate, zoomIn, zoomOut })

const parseNumberTag = (raw: unknown): number | null => {
  const text = String(raw ?? '').trim().toLowerCase()
  if (!text) return null
  const match = text.match(/-?\d+(?:\.\d+)?/)
  if (!match) return null
  const value = Number(match[0])
  return Number.isFinite(value) ? value : null
}

const buildingHeight = (tags: Record<string, string>): number => {
  const direct = parseNumberTag(tags.height ?? tags['building:height'])
  if (direct !== null && direct > 0) return Math.min(180, direct)
  const levels = parseNumberTag(tags['building:levels'] ?? tags.levels)
  if (levels !== null && levels > 0) return Math.min(180, levels * 3.2)
  const type = String(tags.building ?? '').toLowerCase()
  if (/garage|shed|hut|kiosk|carport/.test(type)) return 3
  if (/house|detached|bungalow|terrace/.test(type)) return 7
  if (/apartments|residential|commercial|retail|office|hotel|hospital|school/.test(type)) return 15
  if (/industrial|warehouse|hangar|factory/.test(type)) return 11
  return 9
}

const buildingBase = (tags: Record<string, string>): number => {
  const base = parseNumberTag(tags['building:min_height'] ?? tags.min_height)
  return base !== null && base > 0 ? Math.min(120, base) : 0
}

const simplifyRing = (ring: unknown, maximum = 280): Array<[number, number]> => {
  if (!Array.isArray(ring)) return []
  const points: Array<[number, number]> = []
  for (const entry of ring) {
    if (!Array.isArray(entry) || entry.length < 2) continue
    const lng = Number(entry[0])
    const lat = Number(entry[1])
    if (Number.isFinite(lng) && Number.isFinite(lat)) points.push([lng, lat])
  }
  if (points.length <= maximum) return points
  const step = Math.ceil(points.length / maximum)
  const reduced = points.filter((_, index) => index % step === 0)
  if (reduced.length && points.length && reduced[reduced.length - 1] !== points[points.length - 1]) {
    reduced.push(points[points.length - 1]!)
  }
  return reduced
}

onBeforeUnmount(() => {
  disposed = true
  cleanup?.()
  cleanup = undefined
  viewApi.value = null
})

onMounted(async () => {
  const el = container.value
  if (!el) return

  const [THREE, { OrbitControls }] = await Promise.all([
    import('three'),
    import('three/examples/jsm/controls/OrbitControls.js')
  ])
  if (disposed) return

  const dark = props.dark
  const compact = window.matchMedia('(max-width: 768px)').matches
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const center = { lat: props.center.lat, lng: props.center.lng }
  const lngScale = Math.max(1, 111_320 * Math.cos(center.lat * Math.PI / 180))
  const half = SPAN_M / 2

  const project = (lng: number, lat: number): { x: number, z: number } => ({
    x: (lng - center.lng) * lngScale,
    z: (center.lat - lat) * METRES_PER_DEG_LAT
  })
  const unproject = (x: number, z: number): Map3DPoint => ({
    lat: center.lat - z / METRES_PER_DEG_LAT,
    lng: center.lng + x / lngScale
  })

  const worldPixel = (lat: number, lng: number, zoom: number): { x: number, y: number } => {
    const size = 256 * Math.pow(2, zoom)
    const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat))
    const sinLat = Math.sin(clampedLat * Math.PI / 180)
    return {
      x: (lng + 180) / 360 * size,
      y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * size
    }
  }

  interface TextureTileBounds {
    zoom: number
    minX: number
    minY: number
    width: number
    height: number
  }

  const textureUv = (lat: number, lng: number, meta: TextureTileBounds): [number, number] => {
    const pixel = worldPixel(lat, lng, meta.zoom)
    const u = (pixel.x - meta.minX * 256) / meta.width
    const v = (pixel.y - meta.minY * 256) / meta.height
    return [Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, 1 - v))]
  }

  const applyTextureUv = (geometry: T.BufferGeometry, meta: TextureTileBounds) => {
    const position = geometry.getAttribute('position')
    if (!position) return
    const uvs = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i++) {
      const point = unproject(position.getX(i), position.getZ(i))
      const [u, v] = textureUv(point.lat, point.lng, meta)
      uvs[i * 2] = u
      uvs[i * 2 + 1] = v
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  }

  const { externalDataEnabled } = useExternalData()

  let grid: TerrainGrid | null = null
  const groundY = (lat: number, lng: number): number => grid ? gridElevation(grid, lat, lng) : 0
  let terrainGeometry: T.BufferGeometry | null = null
  let terrainMaterial: T.MeshStandardMaterial | null = null
  let basemapTexture: T.Texture | null = null
  let basemapMeta: TextureTileBounds | null = null
  let basemapRequest = 0
  let radarTexture: T.Texture | null = null
  let radarMeta: TextureTileBounds | null = null

  const scene = new THREE.Scene()
  const background = new THREE.Color(dark ? 0x06090d : 0xdce8f0)
  scene.background = background

  const camera = new THREE.PerspectiveCamera(46, Math.max(1, el.clientWidth) / Math.max(1, el.clientHeight), 1, 14_000)
  const focusY = Math.max(60, Math.min(500, props.drone?.altitudeAgl ?? props.routeAltitudeAgl ?? 90))
  const initialTarget = new THREE.Vector3(0, focusY * 0.55, 0)
  const initialPosition = new THREE.Vector3(0, focusY + 430, 880)
  camera.position.copy(initialPosition)

  let renderer: T.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  } catch {
    loading.value = false
    warning.value = 'WebGL is unavailable in this browser. The 2D map remains available.'
    return
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.4 : 1.9))
  renderer.setSize(Math.max(1, el.clientWidth), Math.max(1, el.clientHeight))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = dark ? 1.05 : 1.15
  renderer.shadowMap.enabled = !compact
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D map view')
  renderer.domElement.setAttribute('role', 'img')
  el.appendChild(renderer.domElement)

  const controls = new OrbitControls(camera, renderer.domElement) as unknown as OrbitControlsLike
  controls.target.copy(initialTarget)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.minDistance = 45
  controls.maxDistance = 5200
  controls.minPolarAngle = 0.06
  controls.maxPolarAngle = Math.PI * 0.495
  controls.screenSpacePanning = false
  controls.autoRotate = false
  controls.autoRotateSpeed = 0.45
  controls.update()

  const ambient = new THREE.HemisphereLight(dark ? 0xbfdbfe : 0xffffff, dark ? 0x1b2a24 : 0x7c8a70, dark ? 0.85 : 1)
  scene.add(ambient)

  const solar = solarPosition(new Date(), center.lat, center.lng)
  const sunAngle = Math.max(6, solar.elevation) * Math.PI / 180
  const sunAzimuth = solar.azimuth * Math.PI / 180
  const sun = new THREE.DirectionalLight(dark ? 0xfff1c9 : 0xfff7e0, dark ? 2.1 : 2.4)
  sun.position.set(
    Math.sin(sunAzimuth) * Math.cos(sunAngle) * 1800,
    Math.sin(sunAngle) * 1800,
    -Math.cos(sunAzimuth) * Math.cos(sunAngle) * 1800
  )
  sun.castShadow = !compact
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -1000
  sun.shadow.camera.right = 1000
  sun.shadow.camera.top = 1000
  sun.shadow.camera.bottom = -1000
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 5000
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 1.5
  scene.add(sun)
  const fill = new THREE.DirectionalLight(dark ? 0x7dd3fc : 0xbfdbfe, dark ? 0.3 : 0.45)
  fill.position.set(-900, 500, -600)
  scene.add(fill)

  const terrainGroup = new THREE.Group()
  const radarGroup = new THREE.Group()
  const buildingGroup = new THREE.Group()
  const vegetationGroup = new THREE.Group()
  const zoneGroup = new THREE.Group()
  const routeGroup = new THREE.Group()
  const measureGroup = new THREE.Group()
  const weatherGroup = new THREE.Group()
  const droneGroup = new THREE.Group()
  const trafficGroup = new THREE.Group()
  const contextGroup = new THREE.Group()
  scene.add(radarGroup, terrainGroup, buildingGroup, vegetationGroup, zoneGroup, routeGroup, measureGroup, weatherGroup, droneGroup, trafficGroup, contextGroup)

  const buildingMaterials = [
    new THREE.MeshStandardMaterial({ color: dark ? 0x475569 : 0xc3cdd8, roughness: 0.82, metalness: 0.05, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: dark ? 0x64748b : 0xb0bdca, roughness: 0.78, metalness: 0.05, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: dark ? 0x94a3b8 : 0x94a3b8, roughness: 0.74, metalness: 0.05, flatShading: true })
  ]
  const routeMaterial = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0x92400e,
    emissiveIntensity: 0.55,
    roughness: 0.35,
    metalness: 0.15
  })
  const droneMaterial = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 1.1,
    roughness: 0.28,
    metalness: 0.2
  })
  const takeoffMaterial = new THREE.MeshBasicMaterial({ color: 0x22c55e })
  const trafficMaterial = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0369a1,
    emissiveIntensity: 0.8,
    roughness: 0.4
  })
  const nearbyMaterial = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.8,
    roughness: 0.4
  })
  const measureMaterial = new THREE.MeshBasicMaterial({ color: 0xfb7185 })
  const weatherMaterial = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.9,
    roughness: 0.35
  })
  const radarMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide
  })

  const disposeMaterial = (material: T.Material) => {
    const mapped = material as T.Material & { map?: T.Texture | null }
    mapped.map?.dispose()
    material.dispose()
  }

  const disposeObject = (object: T.Object3D) => {
    object.traverse((child) => {
      const mesh = child as T.Mesh
      mesh.geometry?.dispose()
      const material = mesh.material
      if (Array.isArray(material)) material.forEach(disposeMaterial)
      else if (material) disposeMaterial(material)
    })
    object.clear()
  }

  const clearGroup = (group: T.Group) => {
    for (const child of [...group.children]) {
      group.remove(child)
      disposeObject(child)
    }
  }

  const shapeFromPoints = (points: Array<{ x: number, z: number }>): T.Shape => {
    const shape = new THREE.Shape()
    if (!points.length) return shape
    shape.moveTo(points[0]!.x, -points[0]!.z)
    for (let i = 1; i < points.length; i++) shape.lineTo(points[i]!.x, -points[i]!.z)
    shape.closePath()
    return shape
  }

  const addOutlinedLoop = (
    group: T.Group,
    points: Array<{ x: number, z: number }>,
    y: number,
    material: T.LineBasicMaterial
  ) => {
    if (points.length < 3) return
    const vertices = points.map(point => new THREE.Vector3(point.x, y, point.z))
    const geometry = new THREE.BufferGeometry().setFromPoints(vertices)
    group.add(new THREE.LineLoop(geometry, material))
  }

  const createLabel = (text: string, color: string): T.Sprite => {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 64
    const context = canvas.getContext('2d')
    if (context) {
      context.fillStyle = 'rgba(2,6,23,0.78)'
      context.beginPath()
      context.roundRect(4, 8, 248, 48, 12)
      context.fill()
      context.fillStyle = color
      context.font = '600 26px system-ui, sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(text, 128, 33)
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false
    }))
    sprite.scale.set(88, 22, 1)
    sprite.renderOrder = 20
    return sprite
  }

  const clearRadarGroup = () => {
    for (const child of [...radarGroup.children]) {
      radarGroup.remove(child)
      const mesh = child as T.Mesh
      mesh.geometry?.dispose()
    }
  }

  const buildRadarMesh = () => {
    clearRadarGroup()
    if (!terrainGeometry || !radarTexture || !radarMeta) {
      radarMaterial.map = null
      radarMaterial.needsUpdate = true
      return
    }
    radarMaterial.map = radarTexture
    radarMaterial.needsUpdate = true
    const geometry = terrainGeometry.clone()
    applyTextureUv(geometry, radarMeta)
    const mesh = new THREE.Mesh(geometry, radarMaterial)
    mesh.position.y = 1.2
    mesh.renderOrder = 2
    radarGroup.add(mesh)
  }

  const loadRadar = async () => {
    if (!externalDataEnabled.value) return
    clearRadarGroup()
    radarTexture?.dispose()
    radarTexture = null
    radarMeta = null
    const template = props.rainRadarUrl
    if (!template) {
      radarMaterial.map = null
      radarMaterial.needsUpdate = true
      return
    }
    const zoom = 13
    const pixel = worldPixel(center.lat, center.lng, zoom)
    const tileX = Math.floor(pixel.x / 256)
    const tileY = Math.floor(pixel.y / 256)
    const url = template
      .replace('{z}', String(zoom))
      .replace('{x}', String(tileX))
      .replace('{y}', String(tileY))
    try {
      const loader = new THREE.TextureLoader()
      loader.setCrossOrigin('anonymous')
      const texture = await loader.loadAsync(url)
      if (disposed) {
        texture.dispose()
        return
      }
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = THREE.ClampToEdgeWrapping
      texture.wrapT = THREE.ClampToEdgeWrapping
      radarTexture = texture
      radarMeta = { zoom, minX: tileX, minY: tileY, width: 256, height: 256 }
      buildRadarMesh()
    } catch {
      /* radar tiles are optional */
    }
  }

  const loadBasemap = async () => {
    if (!externalDataEnabled.value) return
    const request = ++basemapRequest
    const source = basemapTileSource(props.basemap, props.dark)
    let zoom = Math.min(16, source.maxZoom)
    const tileBounds = (level: number) => {
      const north = center.lat + half / METRES_PER_DEG_LAT
      const south = center.lat - half / METRES_PER_DEG_LAT
      const west = center.lng - half / lngScale
      const east = center.lng + half / lngScale
      return {
        minX: Math.floor(worldPixel(north, west, level).x / 256),
        maxX: Math.floor(worldPixel(south, east, level).x / 256),
        minY: Math.max(0, Math.floor(worldPixel(north, west, level).y / 256)),
        maxY: Math.min(2 ** level - 1, Math.floor(worldPixel(south, east, level).y / 256))
      }
    }

    let bounds = tileBounds(zoom)
    while ((bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1) > 16 && zoom > 12) {
      bounds = tileBounds(--zoom)
    }

    const columns = bounds.maxX - bounds.minX + 1
    const rows = bounds.maxY - bounds.minY + 1
    const loader = new THREE.TextureLoader()
    loader.setCrossOrigin('anonymous')

    try {
      const tiles = await Promise.all(Array.from({ length: columns * rows }, async (_, index) => {
        const x = bounds.minX + index % columns
        const y = bounds.minY + Math.floor(index / columns)
        const wrappedX = ((x % 2 ** zoom) + 2 ** zoom) % 2 ** zoom
        const subdomain = ['a', 'b', 'c'][(x + y) % 3] ?? 'a'
        const url = source.url
          .replace('{s}', subdomain)
          .replace('{z}', String(zoom))
          .replace('{x}', String(wrappedX))
          .replace('{y}', String(y))
        return { x, y, texture: await loader.loadAsync(url) }
      }))
      if (disposed || request !== basemapRequest) {
        tiles.forEach(tile => tile.texture.dispose())
        return
      }

      const canvas = document.createElement('canvas')
      canvas.width = columns * 256
      canvas.height = rows * 256
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Unable to create the map texture canvas.')
      for (const tile of tiles) {
        context.drawImage(
          tile.texture.image as CanvasImageSource,
          (tile.x - bounds.minX) * 256,
          (tile.y - bounds.minY) * 256,
          256,
          256
        )
        tile.texture.dispose()
      }

      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      const previousTexture = basemapTexture
      basemapTexture = texture
      basemapMeta = { zoom, minX: bounds.minX, minY: bounds.minY, width: canvas.width, height: canvas.height }
      if (terrainGeometry) applyTextureUv(terrainGeometry, basemapMeta)
      if (terrainMaterial) {
        terrainMaterial.map = texture
        terrainMaterial.vertexColors = false
        terrainMaterial.color.set(0xffffff)
        terrainMaterial.needsUpdate = true
      }
      previousTexture?.dispose()
      if (warning.value.startsWith('Basemap unavailable:')) warning.value = ''
    } catch (error) {
      if (disposed || request !== basemapRequest) return
      warning.value = error instanceof Error
        ? `Basemap unavailable: ${error.message}`
        : 'Basemap unavailable. The 3D terrain remains visible.'
    }
  }

  const buildTerrain = (data: TerrainGrid) => {
    if (terrainMaterial) terrainMaterial.map = null
    terrainMaterial = null
    clearGroup(terrainGroup)
    const segments = data.segments
    const step = data.spanM / segments
    const positions: number[] = []
    const colors: number[] = []
    const indices: number[] = []
    const low = new THREE.Color(dark ? 0x18342a : 0x9dbd8d)
    const high = new THREE.Color(dark ? 0x4f6650 : 0xc7d9b6)

    for (let row = 0; row <= segments; row++) {
      for (let col = 0; col <= segments; col++) {
        const elevation = data.elevations[row]?.[col] ?? data.minM
        const relative = elevation - data.minM
        const x = -half + col * step
        const z = -half + row * step
        positions.push(x, relative, z)
        const t = Math.min(1, relative / Math.max(1, data.maxM - data.minM))
        const color = low.clone().lerp(high, t)
        colors.push(color.r, color.g, color.b)
      }
    }

    for (let row = 0; row < segments; row++) {
      for (let col = 0; col < segments; col++) {
        const a = row * (segments + 1) + col
        const b = a + 1
        const c = a + segments + 1
        const d = c + 1
        indices.push(a, c, b, b, c, d)
      }
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    if (basemapMeta) applyTextureUv(geometry, basemapMeta)
    terrainGeometry = geometry
    const material = new THREE.MeshStandardMaterial({
      map: basemapTexture,
      vertexColors: !basemapTexture,
      roughness: 0.97,
      metalness: 0.02
    })
    terrainMaterial = material
    const mesh = new THREE.Mesh(geometry, material)
    mesh.receiveShadow = true
    terrainGroup.add(mesh)

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(data.spanM, 24, data.spanM),
      new THREE.MeshStandardMaterial({ color: dark ? 0x0b1712 : 0x8aa07c, roughness: 1 })
    )
    base.position.y = -13
    base.receiveShadow = true
    terrainGroup.add(base)
    terrainLabel.value = `${Math.round(data.minM)}–${Math.round(data.maxM)} m MSL`
    buildRadarMesh()
  }

  const buildFlatGround = () => {
    if (terrainMaterial) terrainMaterial.map = null
    terrainMaterial = null
    clearGroup(terrainGroup)
    clearRadarGroup()
    const geometry = new THREE.PlaneGeometry(SPAN_M, SPAN_M, 8, 8)
    geometry.rotateX(-Math.PI / 2)
    if (basemapMeta) applyTextureUv(geometry, basemapMeta)
    terrainGeometry = geometry
    const material = new THREE.MeshStandardMaterial({
      color: basemapTexture ? 0xffffff : dark ? 0x18342a : 0x9dbd8d,
      map: basemapTexture,
      roughness: 0.98
    })
    terrainMaterial = material
    const mesh = new THREE.Mesh(geometry, material)
    mesh.receiveShadow = true
    terrainGroup.add(mesh)
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(SPAN_M, 24, SPAN_M),
      new THREE.MeshStandardMaterial({ color: dark ? 0x0b1712 : 0x8aa07c, roughness: 1 })
    )
    base.position.y = -13
    terrainGroup.add(base)
  }

  interface BuildingDescriptor {
    points: Array<{ x: number, z: number }>
    height: number
    base: number
  }

  type TreeKind = 'broadleaf' | 'conifer' | 'shrub'

  interface TreeDescriptor {
    x: number
    z: number
    height: number
    kind: TreeKind
    color: number
  }

  interface GreenAreaDescriptor {
    points: Array<{ x: number, z: number }>
    kind: TreeKind
    spacing: number
  }

  interface SceneFeatures {
    buildings: BuildingDescriptor[]
    trees: TreeDescriptor[]
    greenAreas: GreenAreaDescriptor[]
  }

  const pointInRing = (point: { x: number, z: number }, ring: Array<{ x: number, z: number }>): boolean => {
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!
      const b = ring[j]!
      const crosses = (a.z > point.z) !== (b.z > point.z)
        && point.x < ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x
      if (crosses) inside = !inside
    }
    return inside
  }

  const treeKind = (tags: Record<string, string>): TreeKind => {
    if (tags.natural === 'scrub') return 'shrub'
    if (
      tags.leaf_type === 'needleleaved'
      || /pine|fir|spruce|larch|cedar|conifer/i.test(`${tags.species ?? ''} ${tags.taxon ?? ''}`)
    ) return 'conifer'
    return 'broadleaf'
  }

  const treeHeight = (tags: Record<string, string>, kind: TreeKind): number => {
    const height = parseNumberTag(tags.height)
    if (height !== null && height >= 2) return Math.min(24, height)
    if (kind === 'shrub') return 2.5 + Math.random() * 1.5
    if (tags.landuse === 'orchard') return 4 + Math.random() * 2
    return kind === 'conifer' ? 8 + Math.random() * 7 : 6 + Math.random() * 7
  }

  const treeFoliageColor = (kind: TreeKind, tags: Record<string, string>): number => {
    if (kind === 'conifer') return 0x28583c
    if (kind === 'shrub') return 0x557c3e
    if (tags.leaf_cycle === 'evergreen') return 0x3e7548
    return 0x54894b
  }

  const buildBuildings = (descriptors: BuildingDescriptor[]) => {
    clearGroup(buildingGroup)
    const counts = descriptors.length
    descriptors.forEach((descriptor, index) => {
      const points = descriptor.points
      if (points.length < 3) return
      let minX = Infinity
      let maxX = -Infinity
      let minZ = Infinity
      let maxZ = -Infinity
      for (const point of points) {
        minX = Math.min(minX, point.x)
        maxX = Math.max(maxX, point.x)
        minZ = Math.min(minZ, point.z)
        maxZ = Math.max(maxZ, point.z)
      }
      if (maxX < -half || minX > half || maxZ < -half || minZ > half) return
      const centerX = (minX + maxX) / 2
      const centerZ = (minZ + maxZ) / 2
      const centrePoint = unproject(centerX, centerZ)
      const ground = groundY(centrePoint.lat, centrePoint.lng)
      const base = Math.max(0, descriptor.base)
      const height = Math.max(2, descriptor.height - base)
      const shape = shapeFromPoints(points)
      let geometry: T.ExtrudeGeometry
      try {
        geometry = new THREE.ExtrudeGeometry(shape, {
          depth: height,
          bevelEnabled: false,
          curveSegments: 1,
          steps: 1
        })
      } catch {
        return
      }
      geometry.rotateX(-Math.PI / 2)
      geometry.translate(0, ground + base + 0.35, 0)
      const bucket = height > 45 ? 2 : height > 16 ? 1 : 0
      const material = buildingMaterials[bucket] ?? buildingMaterials[0]!
      const mesh = new THREE.Mesh(geometry, material)
      mesh.castShadow = !compact
      mesh.receiveShadow = true
      mesh.userData.building = index
      buildingGroup.add(mesh)
    })
    buildingCount.value = counts
  }

  const renderVegetation = (features: SceneFeatures) => {
    clearGroup(vegetationGroup)
    const trees = features.trees.slice(0, MAX_TREES)
    for (let areaIndex = 0; areaIndex < features.greenAreas.length && trees.length < MAX_TREES; areaIndex++) {
      const area = features.greenAreas[areaIndex]!
      const minX = Math.max(-BUILDING_RADIUS_M, Math.min(...area.points.map(point => point.x)))
      const maxX = Math.min(BUILDING_RADIUS_M, Math.max(...area.points.map(point => point.x)))
      const minZ = Math.max(-BUILDING_RADIUS_M, Math.min(...area.points.map(point => point.z)))
      const maxZ = Math.min(BUILDING_RADIUS_M, Math.max(...area.points.map(point => point.z)))
      if (minX >= maxX || minZ >= maxZ) continue

      for (let x = minX + area.spacing / 2; x < maxX && trees.length < MAX_TREES; x += area.spacing) {
        for (let z = minZ + area.spacing / 2; z < maxZ && trees.length < MAX_TREES; z += area.spacing) {
          const jitterX = Math.sin(x * 12.9898 + z * 78.233 + areaIndex * 37.719) * area.spacing * 0.22
          const jitterZ = Math.cos(x * 4.1414 + z * 17.113 + areaIndex * 19.193) * area.spacing * 0.22
          const point = { x: x + jitterX, z: z + jitterZ }
          if (!pointInRing(point, area.points)) continue
          if (trees.some(tree => Math.hypot(tree.x - point.x, tree.z - point.z) < 9)) continue
          const tags = { natural: area.kind === 'shrub' ? 'scrub' : '', landuse: area.spacing < 24 ? 'orchard' : '' }
          trees.push({
            ...point,
            height: area.kind === 'shrub' ? 2.5 + Math.abs(jitterX) * 0.08 : 7 + Math.abs(jitterZ) * 0.25,
            kind: area.kind,
            color: treeFoliageColor(area.kind, tags)
          })
        }
      }
    }

    if (!trees.length) {
      treeCount.value = 0
      return
    }

    const dummy = new THREE.Object3D()
    const trunkGeometry = new THREE.CylinderGeometry(0.13, 0.2, 1, 5)
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x795b3f, roughness: 1 })
    const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, trees.length)
    trunks.castShadow = !compact
    trees.forEach((tree, index) => {
      const point = unproject(tree.x, tree.z)
      const ground = groundY(point.lat, point.lng)
      dummy.position.set(tree.x, ground + tree.height * 0.17, tree.z)
      dummy.rotation.set(0, (index * 2.399) % (Math.PI * 2), 0)
      dummy.scale.set(tree.height * 0.035, tree.height * 0.34, tree.height * 0.035)
      dummy.updateMatrix()
      trunks.setMatrixAt(index, dummy.matrix)
    })
    trunks.instanceMatrix.needsUpdate = true
    vegetationGroup.add(trunks)

    for (const kind of ['broadleaf', 'conifer', 'shrub'] as const) {
      const selected = trees.filter(tree => tree.kind === kind)
      if (!selected.length) continue
      const geometry = kind === 'conifer'
        ? new THREE.ConeGeometry(1, 1, 7)
        : kind === 'shrub'
          ? new THREE.IcosahedronGeometry(1, 0)
          : new THREE.SphereGeometry(1, 8, 6)
      const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true })
      const canopies = new THREE.InstancedMesh(geometry, material, selected.length)
      canopies.castShadow = !compact
      selected.forEach((tree, index) => {
        const point = unproject(tree.x, tree.z)
        const ground = groundY(point.lat, point.lng)
        const width = kind === 'conifer' ? tree.height * 0.23 : kind === 'shrub' ? tree.height * 0.34 : tree.height * 0.29
        const height = kind === 'conifer' ? tree.height * 0.62 : kind === 'shrub' ? tree.height * 0.42 : tree.height * 0.48
        const center = kind === 'shrub' ? 0.62 : kind === 'conifer' ? 0.64 : 0.72
        dummy.position.set(tree.x, ground + tree.height * center, tree.z)
        dummy.rotation.set(0, (index * 1.618) % (Math.PI * 2), 0)
        dummy.scale.set(width, height, width)
        dummy.updateMatrix()
        canopies.setMatrixAt(index, dummy.matrix)
        canopies.setColorAt(index, new THREE.Color(tree.color).multiplyScalar(0.88 + (index % 5) * 0.06))
      })
      canopies.instanceMatrix.needsUpdate = true
      if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true
      vegetationGroup.add(canopies)
    }
    treeCount.value = trees.length
  }

  const fetchSceneFeatures = async (signal: AbortSignal): Promise<SceneFeatures> => {
    const around = `around:${BUILDING_RADIUS_M},${center.lat.toFixed(5)},${center.lng.toFixed(5)}`
    const query = `[out:json][timeout:22];way["building"](${around});out geom ${MAX_BUILDINGS};(node["natural"="tree"](${around});way["landuse"~"^(forest|orchard|vineyard|plant_nursery)$"](${around});way["natural"~"^(wood|scrub|tree_row)$"](${around});way["leisure"="park"](${around}););out geom ${MAX_TREES + MAX_GREEN_AREAS};`
    const elements = await fetchOverpass(query, signal)
    const features: SceneFeatures = { buildings: [], trees: [], greenAreas: [] }
    for (const element of elements as OsmElement[]) {
      const tags = element.tags ?? {}
      if (element.type === 'node' && tags.natural === 'tree') {
        const lat = Number(element.lat)
        const lng = Number(element.lon)
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || features.trees.length >= MAX_TREES) continue
        const kind = treeKind(tags)
        const local = project(lng, lat)
        features.trees.push({ ...local, height: treeHeight(tags, kind), kind, color: treeFoliageColor(kind, tags) })
        continue
      }
      if (element.type !== 'way' || !Array.isArray(element.geometry)) continue
      const ring = simplifyRing(element.geometry.map(point => [point.lon, point.lat]))
      if (ring.length < 3) continue
      if (tags.building) {
        features.buildings.push({
          points: ring.map(([lng, lat]) => project(lng, lat)),
          height: buildingHeight(tags),
          base: buildingBase(tags)
        })
        continue
      }
      if (features.greenAreas.length >= MAX_GREEN_AREAS) continue
      const isWooded = ['forest', 'orchard', 'vineyard', 'plant_nursery'].includes(tags.landuse ?? '')
        || ['wood', 'scrub', 'tree_row'].includes(tags.natural ?? '')
        || tags.leisure === 'park'
      if (!isWooded) continue
      const kind = treeKind(tags)
      features.greenAreas.push({
        points: ring.map(([lng, lat]) => project(lng, lat)),
        kind,
        spacing: tags.landuse === 'orchard' ? 18 : tags.leisure === 'park' ? 38 : kind === 'shrub' ? 24 : 30
      })
    }
    return features
  }

  const zonePolygons = (zone: UasZoneFeature): number[][][][] => {
    const geometry = zone.geometry
    if (!geometry) return []
    if (geometry.type === 'Polygon') return [geometry.coordinates as number[][][]]
    if (geometry.type === 'MultiPolygon') return geometry.coordinates as number[][][][]
    return []
  }

  const renderZones = () => {
    clearGroup(zoneGroup)
    if (!props.showZones || !props.zones.length) {
      zoneCount.value = 0
      return
    }
    let rendered = 0
    let polygonBudget = MAX_ZONE_POLYGONS

    for (const zone of props.zones) {
      if (polygonBudget <= 0) break
      const color = new THREE.Color(zoneColor(zone))
      const rawLower = Number(zone.properties.lowerLimit)
      const rawUpper = Number(zone.properties.upperLimit)
      const lower = Number.isFinite(rawLower) ? Math.max(0, rawLower) : 0
      const upper = Number.isFinite(rawUpper) ? Math.max(lower + 2, rawUpper) : 120
      const cappedUpper = Math.min(upper, MAX_ZONE_HEIGHT_M)
      if (cappedUpper <= lower + 1) continue
      let zoneRendered = false

      for (const polygon of zonePolygons(zone)) {
        if (polygonBudget <= 0) break
        const outer = simplifyRing(polygon[0])
        if (outer.length < 3) continue
        const points = outer.map(([lng, lat]) => project(lng, lat))
        let minX = Infinity
        let maxX = -Infinity
        let minZ = Infinity
        let maxZ = -Infinity
        for (const point of points) {
          minX = Math.min(minX, point.x)
          maxX = Math.max(maxX, point.x)
          minZ = Math.min(minZ, point.z)
          maxZ = Math.max(maxZ, point.z)
        }
        if (maxX < -half * 1.4 || minX > half * 1.4 || maxZ < -half * 1.4 || minZ > half * 1.4) continue

        const centre = unproject((minX + maxX) / 2, (minZ + maxZ) / 2)
        const ground = groundY(centre.lat, centre.lng)
        const bottom = ground + lower
        const top = ground + cappedUpper
        const shape = shapeFromPoints(points)
        for (const hole of polygon.slice(1)) {
          const holePoints = simplifyRing(hole)
          if (holePoints.length < 3) continue
          const path = new THREE.Path()
          const projected = holePoints.map(([lng, lat]) => project(lng, lat))
          path.moveTo(projected[0]!.x, -projected[0]!.z)
          for (let i = 1; i < projected.length; i++) path.lineTo(projected[i]!.x, -projected[i]!.z)
          path.closePath()
          shape.holes.push(path)
        }

        let geometry: T.ExtrudeGeometry
        try {
          geometry = new THREE.ExtrudeGeometry(shape, {
            depth: Math.max(2, top - bottom),
            bevelEnabled: false,
            curveSegments: 1,
            steps: 1
          })
        } catch {
          continue
        }
        geometry.rotateX(-Math.PI / 2)
        geometry.translate(0, bottom, 0)
        const material = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.13,
          side: THREE.DoubleSide,
          depthWrite: false
        })
        const mesh = new THREE.Mesh(geometry, material)
        mesh.renderOrder = 2
        zoneGroup.add(mesh)

        const outlineMaterial = new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity: 0.7
        })
        addOutlinedLoop(zoneGroup, points, bottom, outlineMaterial)
        addOutlinedLoop(zoneGroup, points, top, outlineMaterial)
        const step = Math.max(1, Math.floor(points.length / 6))
        for (let i = 0; i < points.length; i += step) {
          const point = points[i]!
          const geometryLine = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(point.x, bottom, point.z),
            new THREE.Vector3(point.x, top, point.z)
          ])
          zoneGroup.add(new THREE.Line(geometryLine, outlineMaterial))
        }

        polygonBudget--
        zoneRendered = true
      }

      if (zoneRendered) rendered++
    }
    zoneCount.value = rendered
  }

  const renderRoute = () => {
    clearGroup(routeGroup)
    const route = props.route
    if (!route.length) return
    const altitude = Math.max(0, Number(props.routeAltitudeAgl) || 0)
    const positions = route.map((point) => {
      const local = project(point.lng, point.lat)
      return new THREE.Vector3(local.x, groundY(point.lat, point.lng) + altitude + 2, local.z)
    })
    positions.forEach((position, index) => {
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(index === 0 ? 5 : 4, 14, 10), routeMaterial)
      sphere.position.copy(position)
      sphere.castShadow = !compact
      routeGroup.add(sphere)
    })
    for (let i = 1; i < positions.length; i++) {
      const start = positions[i - 1]!
      const end = positions[i]!
      const direction = end.clone().sub(start)
      const length = direction.length()
      if (length < 0.5) continue
      const geometry = new THREE.CylinderGeometry(1.7, 1.7, length, 7)
      const mesh = new THREE.Mesh(geometry, routeMaterial)
      mesh.position.copy(start).add(end).multiplyScalar(0.5)
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
      mesh.castShadow = !compact
      routeGroup.add(mesh)
    }
  }

  const renderDrone = () => {
    clearGroup(droneGroup)
    const drone = props.drone
    if (!drone) return
    const local = project(drone.lng, drone.lat)
    const ground = groundY(drone.lat, drone.lng)
    const altitude = Math.max(0, drone.altitudeAgl ?? 0)
    const y = ground + altitude
    const body = new THREE.Group()
    body.position.set(local.x, y, local.z)

    const hub = new THREE.Mesh(new THREE.BoxGeometry(9, 3, 9), droneMaterial)
    hub.castShadow = !compact
    body.add(hub)
    const armGeometry = new THREE.BoxGeometry(26, 1.3, 1.3)
    for (const angle of [Math.PI / 4, -Math.PI / 4, 3 * Math.PI / 4, -3 * Math.PI / 4]) {
      const arm = new THREE.Mesh(armGeometry, droneMaterial)
      arm.rotation.y = angle
      arm.castShadow = !compact
      body.add(arm)
    }
    const rotorGeometry = new THREE.CylinderGeometry(6.5, 6.5, 0.8, 18)
    const rotorMaterial = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.7 })
    const rotorOffsets: Array<[number, number]> = [[9, 9], [-9, 9], [9, -9], [-9, -9]]
    for (const [x, z] of rotorOffsets) {
      const rotor = new THREE.Mesh(rotorGeometry, rotorMaterial)
      rotor.position.set(x, 1.4, z)
      body.add(rotor)
    }
    droneGroup.add(body)

    const lineGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(local.x, ground, local.z),
      new THREE.Vector3(local.x, y, local.z)
    ])
    const dashed = new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 8, gapSize: 5, transparent: true, opacity: 0.8 })
    const line = new THREE.Line(lineGeometry, dashed)
    line.computeLineDistances()
    droneGroup.add(line)

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(15, 19, 32),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(local.x, ground + 0.7, local.z)
    droneGroup.add(ring)

    const label = createLabel(`${Math.round(altitude)} m AGL`, '#7dd3fc')
    label.position.set(local.x, y + 18, local.z)
    droneGroup.add(label)
  }

  const renderTakeoff = () => {
    const takeoff = props.takeoff
    if (!takeoff) return
    const local = project(takeoff.lng, takeoff.lat)
    const ground = groundY(takeoff.lat, takeoff.lng)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(12, 16, 32),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(local.x, ground + 0.6, local.z)
    droneGroup.add(ring)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 18, 6), takeoffMaterial)
    pole.position.set(local.x, ground + 9, local.z)
    droneGroup.add(pole)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(4, 7, 10), takeoffMaterial)
    cap.position.set(local.x, ground + 21, local.z)
    droneGroup.add(cap)
  }

  const renderMeasure = () => {
    clearGroup(measureGroup)
    const points = props.measurePoints
    if (!points.length) return
    const positions = points.map((point) => {
      const local = project(point.lng, point.lat)
      return new THREE.Vector3(local.x, groundY(point.lat, point.lng) + 3, local.z)
    })
    positions.forEach((position, index) => {
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(index === 0 ? 5 : 4, 14, 10), measureMaterial)
      sphere.position.copy(position)
      measureGroup.add(sphere)
    })
    for (let i = 1; i < positions.length; i++) {
      const start = positions[i - 1]!
      const end = positions[i]!
      const direction = end.clone().sub(start)
      const length = direction.length()
      if (length < 0.5) continue
      const geometry = new THREE.CylinderGeometry(1.4, 1.4, length, 6)
      const mesh = new THREE.Mesh(geometry, measureMaterial)
      mesh.position.copy(start).add(end).multiplyScalar(0.5)
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
      measureGroup.add(mesh)
    }
  }

  const renderWeatherPoint = () => {
    clearGroup(weatherGroup)
    const point = props.weatherPoint
    if (!point) return
    const local = project(point.lng, point.lat)
    const ground = groundY(point.lat, point.lng)
    const pin = new THREE.Mesh(new THREE.ConeGeometry(7, 16, 8), weatherMaterial)
    pin.position.set(local.x, ground + 20, local.z)
    pin.rotation.x = Math.PI
    weatherGroup.add(pin)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(9, 12, 28),
      new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(local.x, ground + 0.6, local.z)
    weatherGroup.add(ring)
  }

  const aircraftAltitude = (aircraft: AdsbAircraft): number => {
    const raw = aircraft.alt_geom ?? aircraft.alt_baro
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw * 0.3048)
    const text = String(raw ?? '').toLowerCase()
    if (text === 'ground' || !text) return 0
    const value = Number(text)
    return Number.isFinite(value) ? Math.max(0, value * 0.3048) : 0
  }

  const renderTraffic = () => {
    clearGroup(trafficGroup)
    let shown = 0
    if (props.showTraffic) {
      for (const aircraft of props.aircraft) {
        if (shown >= MAX_AIRCRAFT) break
        const local = project(aircraft.lon, aircraft.lat)
        if (Math.abs(local.x) > SPAN_M * 4 || Math.abs(local.z) > SPAN_M * 4) continue
        const ground = groundY(aircraft.lat, aircraft.lon)
        const altitude = Math.min(1200, Math.max(25, aircraftAltitude(aircraft)))
        const y = ground + altitude
        const marker = new THREE.Mesh(new THREE.ConeGeometry(11, 26, 4), trafficMaterial)
        marker.position.set(local.x, y, local.z)
        marker.rotation.y = Math.PI / 4
        trafficGroup.add(marker)
        const lineGeometry = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(local.x, ground, local.z),
          new THREE.Vector3(local.x, y, local.z)
        ])
        const line = new THREE.Line(lineGeometry, new THREE.LineBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.28
        }))
        trafficGroup.add(line)
        shown++
      }
    }

    for (const drone of props.nearby) {
      if (shown >= MAX_AIRCRAFT) break
      const lat = Number(drone.lat)
      const lng = Number(drone.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
      const local = project(lng, lat)
      if (Math.abs(local.x) > SPAN_M * 2 || Math.abs(local.z) > SPAN_M * 2) continue
      const ground = groundY(lat, lng)
      const rawAltitude = Number(drone.altitude ?? drone.alt)
      const altitude = Number.isFinite(rawAltitude) ? Math.min(600, Math.max(5, rawAltitude)) : 30
      const marker = new THREE.Mesh(new THREE.SphereGeometry(8, 14, 10), nearbyMaterial)
      marker.position.set(local.x, ground + altitude, local.z)
      trafficGroup.add(marker)
      shown++
    }
    trafficCount.value = shown
  }

  const featurePolygons = (feature: GeoJsonFeature): number[][][][] => {
    if (feature.geometry.type === 'Polygon') return [feature.geometry.coordinates as number[][][]]
    if (feature.geometry.type === 'MultiPolygon') return feature.geometry.coordinates as number[][][][]
    return []
  }

  const featureLines = (feature: GeoJsonFeature): number[][][] => {
    if (feature.geometry.type === 'LineString') return [feature.geometry.coordinates as number[][]]
    if (feature.geometry.type === 'MultiLineString') return feature.geometry.coordinates as number[][][]
    return []
  }

  const featurePoints = (feature: GeoJsonFeature): number[][] => {
    if (feature.geometry.type === 'Point') return [feature.geometry.coordinates as number[]]
    if (feature.geometry.type === 'MultiPoint') return feature.geometry.coordinates as number[][]
    return []
  }

  const addFlatPolygon = (rings: number[][][], color: T.Color, opacity: number) => {
    const outer = simplifyRing(rings[0], 180)
    if (outer.length < 3) return
    const points = outer.map(([lng, lat]) => project(lng, lat))
    const shape = shapeFromPoints(points)
    for (const hole of rings.slice(1)) {
      const holePoints = simplifyRing(hole, 120)
      if (holePoints.length < 3) continue
      const path = new THREE.Path()
      const projected = holePoints.map(([lng, lat]) => project(lng, lat))
      path.moveTo(projected[0]!.x, -projected[0]!.z)
      for (let i = 1; i < projected.length; i++) path.lineTo(projected[i]!.x, -projected[i]!.z)
      path.closePath()
      shape.holes.push(path)
    }
    let geometry: T.ShapeGeometry
    try {
      geometry = new THREE.ShapeGeometry(shape, 2)
    } catch {
      return
    }
    geometry.rotateX(-Math.PI / 2)
    let sumX = 0
    let sumZ = 0
    for (const point of points) {
      sumX += point.x
      sumZ += point.z
    }
    const centre = unproject(sumX / points.length, sumZ / points.length)
    geometry.translate(0, groundY(centre.lat, centre.lng) + 0.55, 0)
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.renderOrder = 1
    contextGroup.add(mesh)
  }

  const addLineFeature = (coordinates: number[][], color: T.Color, opacity: number) => {
    if (coordinates.length < 2) return
    const points = coordinates.map((coordinate) => {
      const lng = Number(coordinate[0])
      const lat = Number(coordinate[1])
      const local = project(lng, lat)
      return new THREE.Vector3(local.x, groundY(lat, lng) + 1.1, local.z)
    })
    const geometry = new THREE.BufferGeometry().setFromPoints(points)
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity })
    contextGroup.add(new THREE.Line(geometry, material))
  }

  const addPointFeature = (lng: number, lat: number, color: T.Color, size: number) => {
    const local = project(lng, lat)
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(size, 10, 8),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
    )
    mesh.position.set(local.x, groundY(lat, lng) + size + 1, local.z)
    contextGroup.add(mesh)
  }

  const renderContext = () => {
    clearGroup(contextGroup)
    const enabled = props.osmEnabled
    const features = props.osmFeatures
    let budget = MAX_CONTEXT_FEATURES
    for (const id of Object.keys(features) as OsmLayerId[]) {
      if (budget <= 0) break
      if (!enabled[id]) continue
      const list = features[id] ?? []
      const meta = OSM_LAYER_META[id]
      if (!meta) continue
      const color = new THREE.Color(meta.color)
      for (const feature of list) {
        if (budget <= 0) break
        const polygons = featurePolygons(feature)
        for (const rings of polygons) {
          if (budget <= 0) break
          const opacity = id === 'protected' ? 0.16 : id === 'sensitive' ? 0.2 : 0.14
          addFlatPolygon(rings, color, opacity)
          budget--
        }
        const lines = featureLines(feature)
        for (const coordinates of lines) {
          if (budget <= 0) break
          addLineFeature(coordinates, color, id === 'transport' ? 0.7 : 0.55)
          budget--
        }
        const points = featurePoints(feature)
        for (const coordinates of points) {
          if (budget <= 0) break
          const lng = Number(coordinates[0])
          const lat = Number(coordinates[1])
          if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue
          addPointFeature(lng, lat, color, id === 'obstacles' ? 6 : 4)
          budget--
        }
      }
    }
  }

  const renderAll = () => {
    renderZones()
    renderRoute()
    renderMeasure()
    renderWeatherPoint()
    renderDrone()
    renderTakeoff()
    renderTraffic()
    renderContext()
  }

  const resetView = () => {
    camera.position.copy(initialPosition)
    controls.target.copy(initialTarget)
    controls.update()
  }
  const topView = () => {
    camera.position.set(0, Math.max(1400, focusY * 8), 0.1)
    controls.target.set(0, 0, 0)
    controls.update()
  }
  const zoomBy = (factor: number) => {
    const offset = camera.position.clone().sub(controls.target)
    const distance = offset.length()
    const next = Math.min(controls.maxDistance, Math.max(controls.minDistance, distance * factor))
    offset.setLength(next)
    camera.position.copy(controls.target).add(offset)
    controls.update()
  }
  const zoomIn = () => zoomBy(0.78)
  const zoomOut = () => zoomBy(1.28)
  viewApi.value = {
    reset: resetView,
    top: topView,
    zoomIn,
    zoomOut,
    setAutoRotate: (value: boolean) => {
      controls.autoRotate = value && !reduceMotion
    }
  }

  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  const rayPoint = new THREE.Vector3()
  let pointerStart: { x: number, y: number, id: number } | null = null

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId }
  }
  const onPointerUp = (event: PointerEvent) => {
    const start = pointerStart
    pointerStart = null
    if (!start || start.id !== event.pointerId) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return
    const rect = renderer.domElement.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera)
    let targetY = 0
    let hit: Map3DPoint | null = null
    for (let i = 0; i < 4; i++) {
      groundPlane.constant = -targetY
      if (!raycaster.ray.intersectPlane(groundPlane, rayPoint)) return
      hit = unproject(rayPoint.x, rayPoint.z)
      targetY = groundY(hit.lat, hit.lng)
    }
    if (hit) emit('map-click', hit)
  }
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointerup', onPointerUp)

  renderAll()
  void loadBasemap()
  void loadRadar()

  let dataAbort = new AbortController()
  const stops = [
    watch(() => [props.basemap, props.dark], () => { void loadBasemap() }),
    watch(externalDataEnabled, (allowed) => {
      if (allowed) {
        void loadBasemap()
        void loadRadar()
        void loadData()
        return
      }
      dataAbort.abort()
      basemapRequest++
      basemapTexture?.dispose()
      basemapTexture = null
      basemapMeta = null
      clearRadarGroup()
      radarTexture?.dispose()
      radarTexture = null
      radarMeta = null
      if (terrainMaterial) {
        terrainMaterial.map = null
        terrainMaterial.needsUpdate = true
      }
      if (radarMaterial) {
        radarMaterial.map = null
        radarMaterial.needsUpdate = true
      }
      grid = null
      clearGroup(terrainGroup)
      clearGroup(buildingGroup)
      clearGroup(vegetationGroup)
      treeCount.value = 0
      buildFlatGround()
      renderAll()
      loading.value = false
      warning.value = ''
    }),
    watch(() => props.zones, renderZones, { deep: true }),
    watch(() => props.showZones, renderZones),
    watch(() => props.route, renderRoute, { deep: true }),
    watch(() => props.routeAltitudeAgl, renderRoute),
    watch(() => props.drone, renderDrone, { deep: true }),
    watch(() => props.takeoff, () => {
      renderDrone()
      renderTakeoff()
    }, { deep: true }),
    watch(() => props.aircraft, renderTraffic, { deep: true }),
    watch(() => props.showTraffic, renderTraffic),
    watch(() => props.nearby, renderTraffic, { deep: true }),
    watch(() => props.measurePoints, renderMeasure, { deep: true }),
    watch(() => props.weatherPoint, renderWeatherPoint, { deep: true }),
    watch(() => props.rainRadarUrl, () => { void loadRadar() }),
    watch(() => props.osmFeatures, renderContext, { deep: true }),
    watch(() => props.osmEnabled, renderContext, { deep: true })
  ]

  const resize = () => {
    if (!container.value) return
    const width = Math.max(1, container.value.clientWidth)
    const height = Math.max(1, container.value.clientHeight)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setSize(width, height)
  }
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(el)

  let frame = 0
  const animate = () => {
    if (disposed) return
    frame = requestAnimationFrame(animate)
    controls.update()
    renderer.render(scene, camera)
  }
  animate()

  const onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(frame)
      frame = 0
    } else if (!frame && !disposed) {
      animate()
    }
  }
  document.addEventListener('visibilitychange', onVisibility)

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') emit('close')
  }
  window.addEventListener('keydown', onKey)

  cleanup = () => {
    stops.forEach(stop => stop())
    basemapRequest++
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('keydown', onKey)
    dataAbort.abort()
    resizeObserver.disconnect()
    cancelAnimationFrame(frame)
    renderer.setAnimationLoop(null)
    controls.dispose()
    renderer.domElement.removeEventListener('pointerdown', onPointerDown)
    renderer.domElement.removeEventListener('pointerup', onPointerUp)
    if (terrainMaterial) terrainMaterial.map = null
    clearGroup(terrainGroup)
    clearRadarGroup()
    clearGroup(buildingGroup)
    clearGroup(vegetationGroup)
    clearGroup(zoneGroup)
    clearGroup(routeGroup)
    clearGroup(measureGroup)
    clearGroup(weatherGroup)
    clearGroup(droneGroup)
    clearGroup(trafficGroup)
    clearGroup(contextGroup)
    buildingMaterials.forEach(material => material.dispose())
    routeMaterial.dispose()
    droneMaterial.dispose()
    takeoffMaterial.dispose()
    trafficMaterial.dispose()
    nearbyMaterial.dispose()
    measureMaterial.dispose()
    weatherMaterial.dispose()
    radarMaterial.dispose()
    clearRadarGroup()
    radarTexture?.dispose()
    radarTexture = null
    basemapTexture?.dispose()
    basemapTexture = null
    renderer.dispose()
    renderer.domElement.remove()
  }

  const loadData = async () => {
    dataAbort.abort()
    dataAbort = new AbortController()
    const signal = dataAbort.signal
    if (!externalDataEnabled.value) {
      buildFlatGround()
      renderAll()
      loading.value = false
      return
    }
    loading.value = true
    let sceneFeatures: SceneFeatures | null = null
    const terrainPromise = fetchElevationGrid(center, SPAN_M, 8, signal)
      .then((data) => {
        if (disposed || !externalDataEnabled.value || signal.aborted) return
        grid = data
        buildTerrain(data)
        if (sceneFeatures) {
          buildBuildings(sceneFeatures.buildings)
          renderVegetation(sceneFeatures)
        }
        renderAll()
        loading.value = false
      })
      .catch((error: unknown) => {
        if (signal.aborted) return
        warning.value = error instanceof Error
          ? `Terrain unavailable: ${error.message}`
          : 'Terrain unavailable. Using a flat ground plane.'
        if (disposed) return
        buildFlatGround()
        if (sceneFeatures) {
          buildBuildings(sceneFeatures.buildings)
          renderVegetation(sceneFeatures)
        }
        renderAll()
        loading.value = false
      })
    const featurePromise = fetchSceneFeatures(signal)
      .then((features) => {
        if (disposed || !externalDataEnabled.value || signal.aborted) return
        sceneFeatures = features
        buildBuildings(features.buildings)
        renderVegetation(features)
        renderAll()
      })
      .catch((error: unknown) => {
        if (signal.aborted) return
        warning.value = error instanceof Error
          ? `Buildings and vegetation unavailable: ${error.message}`
          : 'Buildings and vegetation unavailable.'
      })

    await Promise.allSettled([terrainPromise, featurePromise])
  }

  void loadData()
})
</script>

<template>
  <div class="absolute inset-0 h-full w-full overflow-hidden bg-default" aria-label="3D map scene">
    <div ref="container" class="absolute inset-0" />

    <div
      class="pointer-events-auto absolute left-3 top-52 z-10 flex items-center gap-1 rounded-lg border border-default bg-default/90 p-1 shadow-lg"
      aria-label="3D view controls"
    >
      <UButton
        size="sm"
        square
        color="neutral"
        variant="ghost"
        icon="i-lucide-plus"
        aria-label="Zoom into 3D map"
        title="Zoom in"
        @click="zoomIn"
      />
      <UButton
        size="sm"
        square
        color="neutral"
        variant="ghost"
        icon="i-lucide-minus"
        aria-label="Zoom out of 3D map"
        title="Zoom out"
        @click="zoomOut"
      />
      <UButton
        size="sm"
        square
        color="neutral"
        variant="ghost"
        icon="i-lucide-maximize"
        aria-label="Reset 3D view"
        title="Reset view"
        @click="resetView"
      />
      <UButton
        size="sm"
        square
        color="neutral"
        variant="ghost"
        icon="i-lucide-map"
        aria-label="3D top view"
        title="Top view"
        @click="topView"
      />
      <UButton
        size="sm"
        square
        :color="autoRotate ? 'primary' : 'neutral'"
        :variant="autoRotate ? 'soft' : 'ghost'"
        icon="i-lucide-orbit"
        aria-label="Toggle 3D orbit"
        title="Auto-orbit"
        :aria-pressed="autoRotate"
        @click="toggleAutoRotate"
      />
      <span class="px-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
        3D
      </span>
      <UButton
        size="sm"
        square
        color="neutral"
        variant="ghost"
        icon="i-lucide-x"
        aria-label="Close 3D map"
        title="Close 3D view"
        @click="emit('close')"
      />
    </div>

    <div
      v-if="loading"
      class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-default/40"
      role="status"
      aria-live="polite"
    >
      <div class="flex items-center gap-2 rounded-lg border border-default bg-default/95 px-3 py-2 text-xs text-muted shadow-lg">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" aria-hidden="true" />
        Loading 3D terrain…
      </div>
    </div>

    <p
      v-if="warning"
      class="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-md border border-warning/40 bg-default/95 px-2 py-1 text-[10px] text-warning shadow"
      role="status"
    >
      {{ warning }}
    </p>

    <div class="pointer-events-none absolute bottom-1 right-2 z-10 text-[9px] text-muted/80">
      <span>{{ basemapCredit }} · </span>
      <span v-if="terrainLabel">Terrain {{ terrainLabel }}</span>
      <span v-if="terrainLabel"> · </span>
      {{ buildingCount }} buildings · {{ treeCount }} trees · Buildings © OpenStreetMap · Terrain Open-Meteo
    </div>
  </div>
</template>
