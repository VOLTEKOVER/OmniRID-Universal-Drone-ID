<script setup lang="ts">
import type { TelemetryStatus } from '~/composables/useTelemetry'
import type {
  LeafletGeoJSONLayer,
  LeafletIcon,
  LeafletLatLng,
  LeafletLayer,
  LeafletMap,
  LeafletMarker,
  LeafletMarkerCluster,
  LeafletMouseEvent,
  LeafletPolyline,
  LeafletStatic
} from '~/types/leaflet'
import Airspace3DPanel from '~/components/Airspace3DPanel.vue'
import DashboardLayersPanel from '~/components/DashboardLayersPanel.vue'
import DashboardWeatherPanel from '~/components/DashboardWeatherPanel.vue'
import Map3DView from '~/components/Map3DView.vue'
import MissionPlannerPanel from '~/components/MissionPlannerPanel.vue'
import type { AdsbAircraft } from '~/composables/useAdsbTraffic'
import type { OverlayBounds } from '~/composables/useOsmOverlays'
import { formatDistance } from '~/utils/terrain'
import {
  OSM_LAYER_IDS,
  OSM_LAYER_META,
  airspaceColor,
  basemapTileSource,
  type BasemapId,
  type MapLayerControl,
  type OsmLayerId
} from '~/config/mapLayers'
import {
  DFLIGHT_URL,
  UAS_ALTITUDE_BANDS,
  droneSkyCheckLink,
  formatZoneLimits,
  zoneColor,
  zoneSeverity,
  zoneSeverityLabel,
  zoneSummary,
  zoneTitle,
  zonesAtPoint,
  type UasZoneFeature
} from '~/config/uasZones'

export interface NearbyDrone {
  id?: string
  uas_id?: string
  uav_id?: string
  serial?: string
  serial_number?: string
  sn?: string
  lat?: number | string
  lng?: number | string
  lon?: number | string
  latitude?: number | string
  longitude?: number | string
  alt?: number | string
  altitude?: number | string
  speed?: number | string
  heading?: number | string
  operator_id?: string
  uas_operator_id?: string
  operator?: string
  registration?: string
  rssi?: number | string
  last_seen?: number | string
  last_seen_ts?: number | string
  first_seen?: number | string
  source?: string
  sources?: Array<string | Record<string, unknown>>
  information_source?: string | Array<string | Record<string, unknown>>
  transmission_technology?: string
  protocol?: string
  tech?: string
  detection_detail?: string
  aircraft_model?: string
  aircraft_model_name?: string
  aircraft_manufacturer?: string
  manufacturer?: string
  model?: string
  detected_at?: string | number
  detected?: string
  detected_time?: string
  duration?: string
  flight_duration?: string
  total_distance?: string | number
  distance_total?: string | number
  max_height_ato?: string | number
  max_height?: string | number
  height_ato?: string | number
  max_speed?: string | number
  max_ua_operator_dist?: string | number
  max_ua_operator_distance?: string | number
  ua_operator_distance?: string | number
  max_ua_sensor_dist?: string | number
  max_ua_sensor_distance?: string | number
  ua_sensor_distance?: string | number
  label?: string
  label_and_display_color?: string
  display_color?: string
  color?: string
  track?: Array<{ lat: number, lng: number }>
  [key: string]: unknown
}

const props = withDefaults(defineProps<{
  status?: TelemetryStatus
  heightClass?: string
  nearbyDrones?: NearbyDrone[]
  showNearby?: boolean
  initialCenter?: LeafletLatLng | null
  initialZoom?: number
  ownDroneEnabled?: boolean
}>(), {
  status: () => ({}),
  heightClass: 'h-[55vh] min-h-[420px]',
  nearbyDrones: () => [],
  showNearby: true,
  initialCenter: null,
  initialZoom: 13,
  ownDroneEnabled: false
})

const colorMode = useColorMode()

const isDark = computed(() => colorMode.value === 'dark')

const TILE_URLS = {
  dark: basemapTileSource('street', true).url,
  light: basemapTileSource('street', false).url
}
const TILE_ATTRIBUTION = basemapTileSource('street', false).attribution
const SATELLITE_URL = basemapTileSource('satellite', false).url
const SATELLITE_ATTRIBUTION = basemapTileSource('satellite', false).attribution
const TOPO_URL = basemapTileSource('topo', false).url
const TOPO_ATTRIBUTION = basemapTileSource('topo', false).attribution

const MIN_UAS_ZONE_ZOOM = 9

const LOCAL_JS = '/vendor/leaflet/leaflet.js'
const LOCAL_CSS = '/vendor/leaflet/leaflet.css'
const CDN_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
const CDN_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
const MAX_HISTORY = 300
const SAVED_TRAILS_KEY = 'omnirid:dashboard-trails'
const ROUTE_PREF_KEY = 'omnirid:dashboard-route'

interface RecordedTrail {
  key: string
  label: string
  points: Array<LeafletLatLng & { timestamp: number }>
}

interface SavedTrail {
  id: string
  name: string
  savedAt: number
  tracks: RecordedTrail[]
}

const mapEl = ref<HTMLDivElement | null>(null)
const loading = ref(true)
const mapReady = ref(false)
const loadFailed = ref(false)
const tileLoadFailed = ref(false)
const locating = ref(false)

let link: LeafletStatic | null = null
let map: LeafletMap | null = null
let nearbyIcon: LeafletIcon | null = null
let ownDroneIcon: LeafletIcon | null = null
let ownDroneMarker: LeafletMarker | null = null
let ownDronePath: LeafletPolyline | null = null
let takeoffIcon: LeafletIcon | null = null
let takeoffMarker: LeafletMarker | null = null
let tileLayer: LeafletLayer | null = null
const nearbyMarkers = new Map<string, LeafletMarker>()
let nearbyCluster: LeafletMarkerCluster | null = null
const osmLayers = new Map<OsmLayerId, LeafletGeoJSONLayer>()
const adsbMarkers = new Map<string, LeafletMarker>()
let rainRadarLayer: LeafletLayer | null = null
let uasZoneLayer: LeafletGeoJSONLayer | null = null
let routeLine: LeafletPolyline | null = null
const routeMarkers: LeafletMarker[] = []
let measureLine: LeafletPolyline | null = null
const measureMarkers: LeafletMarker[] = []
let weatherMarker: LeafletMarker | null = null
let hashChangeHandler: (() => void) | null = null
const osmFetchTimeout = ref<ReturnType<typeof setTimeout> | null>(null)
const adsbFetchTimeout = ref<ReturnType<typeof setTimeout> | null>(null)
const uasZoneFetchTimeout = ref<ReturnType<typeof setTimeout> | null>(null)
const nearbyPaths = new Map<string, LeafletPolyline>()
let loadPromise: Promise<LeafletStatic | null> | null = null
const nearbyHistory = new Map<string, LeafletLatLng[]>()
const ownDroneHistory: LeafletLatLng[] = []
const recordedTracks = new Map<string, RecordedTrail>()

const showNearbyLayer = ref(true)
const showNearbyPanel = ref(false)
const nearbyFilter = ref<'all' | 'live' | 'unseen'>('all')
const nearbySort = ref<'last_seen' | 'rssi' | 'distance'>('last_seen')
const basemap = ref<BasemapId>('street')
const showLayersPanel = ref(false)
const showWeatherPanel = ref(false)
const showAirspacePanel = ref(false)
const showMissionPanel = ref(false)
const show3DView = ref(false)
const map3dRef = ref<{ zoomIn: () => void, zoomOut: () => void } | null>(null)
const planningMode = ref(false)
const routePoints = ref<LeafletLatLng[]>([])
const routeAltitudeAgl = ref(50)
const weatherPoint = ref<LeafletLatLng | null>(null)
const weatherPickMode = ref(false)
const measureMode = ref(false)
const measurePoints = ref<LeafletLatLng[]>([])
const showRainRadar = ref(false)
const rainRadarLoading = ref(false)
const rainRadarError = ref('')
const rainRadarTime = ref<number | null>(null)
const rainRadarUrl = ref<string | null>(null)
const mapCenter = ref<LeafletLatLng>({ lat: 0, lng: 0 })
const selectedZone = ref<UasZoneFeature | null>(null)
const {
  enabled: showUasZones,
  altitudeBand: zoneAltitude,
  zones: uasZones,
  visibleZones: visibleUasZones,
  loading: uasZonesLoading,
  error: uasZonesError,
  truncated: uasZonesTruncated,
  updatedAt: uasZonesUpdatedAt,
  restorePrefs: restoreUasZonePrefs,
  persistPrefs: persistUasZonePrefs,
  fetchZones: fetchUasZones,
  clear: clearUasZones
} = useUasZones()
const uasZoneCounts = computed(() => zoneSummary(visibleUasZones.value))
const uasZoneZoomHint = ref('')
const locateError = ref('')
const userPosition = ref<LeafletLatLng | null>(null)
const selectedDrone = ref<NearbyDrone | null>(null)
const seenKey = 'omnirid:nearby-seen'
const seenSet = ref<Set<string>>(new Set())
const isRecordingTrails = ref(false)
const trailName = ref('')
const savedTrails = ref<SavedTrail[]>([])
const showSavedTrails = ref(false)
const trailSaveError = ref('')
let rainController: AbortController | null = null
let adsbTimer: ReturnType<typeof setInterval> | null = null

const {
  enabled: osmEnabled,
  state: osmState,
  features: osmFeatures,
  activeCount: activeOsmCount,
  restorePrefs: restoreOsmPrefs,
  persistPrefs: persistOsmPrefs,
  load: loadOsmOverlays,
  clear: clearOsmOverlay,
  clearAll: clearOsmOverlays
} = useOsmOverlays()

const {
  enabled: adsbEnabled,
  loading: adsbLoading,
  error: adsbError,
  aircraft: adsbAircraft,
  updatedAt: adsbUpdatedAt,
  restorePrefs: restoreAdsbPrefs,
  persistPrefs: persistAdsbPrefs,
  fetchTraffic: fetchAdsbTraffic,
  clear: clearAdsbTraffic
} = useAdsbTraffic()

const loadSeen = () => {
  if (!import.meta.client) return
  try {
    const raw = localStorage.getItem(seenKey)
    if (!raw) return
    const arr = JSON.parse(raw) as string[]
    if (Array.isArray(arr)) seenSet.value = new Set(arr.filter(Boolean))
  } catch {
    /* corrupt or unavailable storage: start with an empty set */
    seenSet.value = new Set()
  }
}

const saveSeen = () => {
  if (!import.meta.client) return
  try {
    localStorage.setItem(seenKey, JSON.stringify(Array.from(seenSet.value)))
  } catch {
    /* storage full or disabled; "seen" state is best-effort */
  }
}

const droneKey = (d: NearbyDrone | null | undefined) => {
  if (!d) return ''
  return String(d.id || d.uas_id || d.serial_number || d.sn || d.serial || d.uav_id || d.detection_detail || '')
}

const isSeen = (d: NearbyDrone | null | undefined) => {
  const k = droneKey(d)
  if (!k) return false
  return seenSet.value.has(k)
}

const findNearbyById = (id: string): NearbyDrone | undefined => {
  const list = Array.isArray(props.nearbyDrones) ? props.nearbyDrones : []
  return list.find(d => droneKey(d) === id)
}

onMounted(() => {
  loadSeen()
  if (import.meta.client) {
    try {
      const checkHash = () => {
        const h = window.location.hash || ''
        if (!h.startsWith('#rx/detections/')) return
        const id = decodeURIComponent(h.split('#rx/detections/')[1] ?? '').trim()
        if (!id) return
        const found = findNearbyById(id)
        if (found) {
          selectedDrone.value = found
          selectedOwn.value = false
        }
      }
      checkHash()
      window.addEventListener('hashchange', checkHash)
      hashChangeHandler = checkHash
    } catch {
      /* malformed hash, ignore */
    }
  }
})
const showPath = ref(true)
const selectedOwn = ref(false)

const fmtNum = (v: unknown, digits = 1) => {
  const n = Number(v)
  return Number.isFinite(n) ? n.toFixed(digits) : '--'
}

const fmtInt = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n).toString() : '--'
}

const ownInfo = computed(() => {
  const s = props.status ?? {}
  const pos = currentPosition()
  return {
    lat: pos?.lat ?? Number(s.lat),
    lng: pos?.lng ?? Number(s.lon),
    alt: fmtNum(s.alt),
    altMsl: fmtNum(s.alt_msl ?? s.altitude_msl),
    speed: fmtNum(s.speed),
    vSpeed: fmtNum(s.speed_vertical ?? s.climb_rate),
    heading: Number(s.heading) || 0,
    sats: Number(s.satellites) || 0,
    fix: s.gps_valid ? 'Yes' : 'No',
    fixType: s.fix_type ?? '--',
    protocol: s.protocol ?? '--',
    standard: s.standard ?? '--',
    fw: s.fw_version ?? '--',
    uptime: s.uptime_ms ? `${Math.round(Number(s.uptime_ms) / 1000)}s` : '--',
    txTotal: fmtInt(s.tx_total),
    latRaw: Number(s.lat),
    lonRaw: Number(s.lon)
  }
})

const hasOwnPos = computed(() => currentPosition() !== null)

const currentPosition = (): LeafletLatLng | null => {
  const s = props.status ?? {}
  if (!s.gps_valid) return null
  const lat = Number(s.lat)
  const lon = Number(s.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat === 0 && lon === 0) return null
  return { lat, lng: lon }
}

const takeoffPosition = (): LeafletLatLng | null => {
  const status = props.status ?? {}
  if (status.takeoff_captured !== true) return null
  const lat = Number(status.takeoff_lat)
  const lng = Number(status.takeoff_lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null
  return { lat, lng }
}

const recordTrackPoint = (key: string, label: string, position: LeafletLatLng) => {
  if (!isRecordingTrails.value) return
  const track = recordedTracks.get(key) ?? { key, label, points: [] }
  const last = track.points[track.points.length - 1]
  if (!last || last.lat !== position.lat || last.lng !== position.lng) {
    track.points.push({ ...position, timestamp: Date.now() })
    if (track.points.length > MAX_HISTORY) track.points.shift()
  }
  recordedTracks.set(key, track)
}

const syncOwnDrone = () => {
  if (!map || !link) return
  const position = currentPosition()
  const homePosition = takeoffPosition()
  if (!props.ownDroneEnabled || !position) {
    if (ownDroneMarker) map.removeLayer(ownDroneMarker)
    if (ownDronePath) map.removeLayer(ownDronePath)
    ownDroneMarker = null
    ownDronePath = null
    takeoffMarker = null
    ownDroneHistory.length = 0
    if (!props.ownDroneEnabled) {
      if (takeoffMarker) map.removeLayer(takeoffMarker)
      takeoffMarker = null
      selectedOwn.value = false
    }
  } else {
    if (!ownDroneIcon) {
      ownDroneIcon = link.divIcon({
        className: 'cd-cardiv',
        html: '<div class="cd-map-own" aria-label="My drone"></div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      })
    }
    if (!ownDroneMarker) {
      ownDroneMarker = link.marker(position, { icon: ownDroneIcon }).addTo(map)
      ownDroneMarker.bindPopup('My drone')
      ownDroneMarker.on?.('click', () => {
        selectedOwn.value = true
        selectedDrone.value = null
      })
    } else {
      ownDroneMarker.setLatLng(position)
    }

    const previous = ownDroneHistory[ownDroneHistory.length - 1]
    if (!previous || previous.lat !== position.lat || previous.lng !== position.lng) {
      ownDroneHistory.push(position)
      if (ownDroneHistory.length > MAX_HISTORY) ownDroneHistory.shift()
    }
    recordTrackPoint('own-drone', 'My drone', position)
    if (showPath.value && ownDroneHistory.length >= 2) {
      if (!ownDronePath) {
        ownDronePath = link.polyline(ownDroneHistory, {
          color: '#3b82f6',
          weight: 4,
          opacity: 0.95,
          lineJoin: 'round',
          lineCap: 'round'
        }).addTo(map)
      } else {
        ownDronePath.setLatLngs(ownDroneHistory)
      }
    }
  }

  if (props.ownDroneEnabled && homePosition) {
    if (!takeoffIcon) {
      takeoffIcon = link.divIcon({
        className: 'cd-cardiv',
        html: '<div class="cd-map-takeoff" aria-label="Takeoff point"></div>',
        iconSize: [26, 34],
        iconAnchor: [13, 30]
      })
    }
    if (!takeoffMarker) {
      takeoffMarker = link.marker(homePosition, { icon: takeoffIcon }).addTo(map)
      takeoffMarker.bindPopup('Takeoff point')
    } else {
      takeoffMarker.setLatLng(homePosition)
    }
  } else if (takeoffMarker) {
    map.removeLayer(takeoffMarker)
    takeoffMarker = null
  }
}

const startTrailRecording = () => {
  if (!props.ownDroneEnabled) return
  recordedTracks.clear()
  trailSaveError.value = ''
  isRecordingTrails.value = true
}

const saveRecordedTrails = () => {
  const tracks = Array.from(recordedTracks.values())
    .filter(track => track.points.length > 0)
    .map(track => ({ ...track, points: [...track.points] }))
  if (!tracks.length) {
    trailSaveError.value = 'No route points recorded yet.'
    return
  }
  const saved: SavedTrail = {
    id: `${Date.now()}`,
    name: trailName.value.trim() || `Route ${new Date().toLocaleString('en-GB')}`,
    savedAt: Date.now(),
    tracks
  }
  try {
    const updated = [saved, ...savedTrails.value].slice(0, 50)
    localStorage.setItem(SAVED_TRAILS_KEY, JSON.stringify(updated))
    savedTrails.value = updated
    trailName.value = ''
    trailSaveError.value = ''
    isRecordingTrails.value = false
    recordedTracks.clear()
  } catch (error) {
    trailSaveError.value = error instanceof Error ? `Unable to save route: ${error.message}` : 'Unable to save route.'
  }
}

const loadSavedTrails = () => {
  try {
    const raw = localStorage.getItem(SAVED_TRAILS_KEY)
    if (!raw) return
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error('Saved routes have an invalid format.')
    savedTrails.value = parsed as SavedTrail[]
  } catch (error) {
    trailSaveError.value = error instanceof Error ? error.message : 'Unable to load saved routes.'
  }
}

const deleteSavedTrail = (id: string) => {
  const updated = savedTrails.value.filter(trail => trail.id !== id)
  try {
    localStorage.setItem(SAVED_TRAILS_KEY, JSON.stringify(updated))
    savedTrails.value = updated
  } catch (error) {
    trailSaveError.value = error instanceof Error ? `Unable to update saved routes: ${error.message}` : 'Unable to update saved routes.'
  }
}

const exportSavedTrail = (trail: SavedTrail) => {
  const features = trail.tracks
    .filter(track => track.points.length >= 2)
    .map(track => ({
      type: 'Feature',
      properties: { name: track.label, route: trail.name, savedAt: trail.savedAt },
      geometry: {
        type: 'LineString',
        coordinates: track.points.map(point => [point.lng, point.lat])
      }
    }))
  const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', features }, null, 2)], { type: 'application/geo+json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${trail.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}.geojson`
  anchor.click()
  URL.revokeObjectURL(url)
}

const appendStylesheet = (href: string) => {
  const el = document.createElement('link')
  el.rel = 'stylesheet'
  el.href = href
  document.head.appendChild(el)
}

const injectScript = (src: string): Promise<boolean> => new Promise((resolve) => {
  const script = document.createElement('script')
  script.src = src
  script.async = true
  script.onload = () => resolve(true)
  script.onerror = () => resolve(false)
  document.head.appendChild(script)
})

const ensureLeaflet = (): Promise<LeafletStatic | null> => {
  if (typeof window === 'undefined') return Promise.resolve(null)
  if (!loadPromise) {
    loadPromise = (async () => {
      const w = window as Window & typeof globalThis
      try {
        if (!w.L) {
          appendStylesheet(LOCAL_CSS)
          const localOk = await injectScript(LOCAL_JS)
          if (!w.L && !localOk) {
            appendStylesheet(CDN_CSS)
            await injectScript(CDN_JS)
          }
        }
        if (!w.L) {
          loadFailed.value = true
          loading.value = false
          return null
        }
        // Make L global for the plugins, which expect `window.L`.
        window.L = w.L
        // Marker cluster is optional: on failure the plain-marker path is used.
        try {
          if (!document.querySelector('link[href="/vendor/leaflet/cluster/MarkerCluster.css"]')) {
            appendStylesheet('/vendor/leaflet/cluster/MarkerCluster.css')
          }
          if (!document.querySelector('link[href="/vendor/leaflet/cluster/MarkerCluster.Default.css"]')) {
            appendStylesheet('/vendor/leaflet/cluster/MarkerCluster.Default.css')
          }
          if (typeof w.L.markerClusterGroup !== 'function') {
            await injectScript('/vendor/leaflet/cluster/leaflet.markercluster.js')
          }
        } catch {
          /* cluster plugin unavailable, fall back to individual markers */
        }
        loading.value = false
        return w.L
      } catch {
        loadFailed.value = true
        loading.value = false
        return null
      }
    })()
  }
  return loadPromise
}

const nearbyKey = (d: NearbyDrone) => {
  return String(d.id ?? d.uas_id ?? d.uav_id ?? d.serial ?? d.serial_number ?? d.sn ?? `${d.lat},${d.lng}`)
}

const toTimestamp = (raw: unknown): number | null => {
  let ts: number
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw)
    ts = Number.isNaN(parsed) ? Number.NaN : parsed
  } else {
    ts = Number(raw)
  }
  return Number.isFinite(ts) ? ts : null
}

const isLiveDrone = (d: NearbyDrone) => {
  const ts = toTimestamp(d.last_seen_ts ?? d.last_seen)
  if (ts === null) return false
  const diff = Date.now() - ts
  return diff >= 0 && diff < 60000
}

const haversine = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000
  const toRad = (x: number) => x * Math.PI / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

const bearing = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const toRad = (x: number) => x * Math.PI / 180
  const toDeg = (x: number) => x * 180 / Math.PI
  const dLon = toRad(lon2 - lon1)
  const y = Math.sin(dLon) * Math.cos(toRad(lat2))
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon)
  let brng = toDeg(Math.atan2(y, x))
  brng = (brng + 360) % 360
  return brng
}

const measureTotalM = computed(() => {
  let total = 0
  for (let i = 1; i < measurePoints.value.length; i++) {
    const a = measurePoints.value[i - 1]!
    const b = measurePoints.value[i]!
    total += haversine(a.lat, a.lng, b.lat, b.lng)
  }
  return total
})
const measureBearing = computed(() => {
  if (measurePoints.value.length < 2) return null
  const first = measurePoints.value[0]!
  const last = measurePoints.value[measurePoints.value.length - 1]!
  return bearing(first.lat, first.lng, last.lat, last.lng)
})
const airspacePosition = computed<LeafletLatLng | null>(() => {
  const position = currentPosition()
  if (position) return position
  if (Math.abs(mapCenter.value.lat) > 0.0001 || Math.abs(mapCenter.value.lng) > 0.0001) return mapCenter.value
  return null
})

const map3dCenter = computed<LeafletLatLng>(() => mapCenter.value)

const map3dDrone = computed(() => {
  if (!props.ownDroneEnabled) return null
  const position = currentPosition()
  if (!position) return null
  const rawAgl = Number(props.status?.alt)
  const rawMsl = Number(props.status?.alt_msl ?? props.status?.altitude_msl)
  return {
    lat: position.lat,
    lng: position.lng,
    altitudeAgl: props.status?.gps_valid && Number.isFinite(rawAgl) ? rawAgl : null,
    altitudeMsl: Number.isFinite(rawMsl) ? rawMsl : null
  }
})

const map3dNearby = computed(() => (showNearbyLayer.value ? (props.nearbyDrones ?? []) : [])
  .map((drone) => {
    const lat = Number(drone.lat)
    const lng = Number(drone.lng ?? drone.lon ?? drone.longitude)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
    return {
      id: nearbyKey(drone),
      lat,
      lng,
      alt: drone.alt,
      altitude: drone.altitude
    }
  })
  .filter((drone): drone is NonNullable<typeof drone> => drone !== null))

const map3dTakeoff = computed(() => takeoffPosition())

const set3DView = (value: boolean) => {
  if (show3DView.value === value) return
  show3DView.value = value
  if (!value) return
  if (showUasZones.value) void loadUasZones()
  if (activeOsmCount.value) void refreshOsmLayers()
}

const zoomMap = (delta: number) => {
  if (show3DView.value) {
    if (delta > 0) map3dRef.value?.zoomIn()
    else map3dRef.value?.zoomOut()
    return
  }
  if (!map) return
  map.setZoom(Math.max(0, Math.min(22, map.getZoom() + delta)))
}

const persistRoutePrefs = () => {
  if (!import.meta.client) return
  try {
    localStorage.setItem(ROUTE_PREF_KEY, JSON.stringify({
      points: routePoints.value.map(point => ({ lat: point.lat, lng: point.lng })),
      altitudeAgl: routeAltitudeAgl.value
    }))
  } catch {
    /* storage unavailable */
  }
}

const loadRoutePrefs = () => {
  if (!import.meta.client) return
  try {
    const raw = localStorage.getItem(ROUTE_PREF_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as { points?: unknown, altitudeAgl?: unknown }
    const points = Array.isArray(parsed.points)
      ? parsed.points
          .map(point => ({ lat: Number((point as Record<string, unknown>).lat), lng: Number((point as Record<string, unknown>).lng) }))
          .filter(point => Number.isFinite(point.lat) && Number.isFinite(point.lng) && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180)
      : []
    routePoints.value = points
    const altitude = Number(parsed.altitudeAgl)
    if (Number.isFinite(altitude)) routeAltitudeAgl.value = Math.max(0, Math.min(500, Math.round(altitude)))
  } catch {
    /* ignore malformed saved route */
  }
}

const setRouteAltitude = (value: number) => {
  if (!Number.isFinite(value)) return
  routeAltitudeAgl.value = Math.max(0, Math.min(500, Math.round(value)))
}

const removeRouteLayers = () => {
  if (map) {
    routeMarkers.forEach(marker => map?.removeLayer(marker))
    if (routeLine) map.removeLayer(routeLine)
  }
  routeMarkers.length = 0
  routeLine = null
}

const waypointIcon = (index: number, color: string) => {
  if (!link) return undefined
  return link.divIcon({
    className: 'cd-waypoint-icon',
    html: `<span style="background:${color};border-color:#fff8">${index + 1}</span>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  })
}

const renderPlanningRoute = () => {
  if (!map || !link) return
  removeRouteLayers()
  if (routePoints.value.length > 1) {
    routeLine = link.polyline(routePoints.value, {
      color: '#f59e0b',
      weight: 3,
      opacity: 0.9,
      dashArray: '6 4'
    }).addTo(map)
  }
  routePoints.value.forEach((point, index) => {
    const marker = link!.marker(point, {
      icon: waypointIcon(index, index === 0 ? '#22c55e' : '#f59e0b'),
      bubblingMouseEvents: false
    }).addTo(map!)
    routeMarkers.push(marker)
  })
}

const addRoutePoint = (point: LeafletLatLng) => {
  routePoints.value = [...routePoints.value, { lat: point.lat, lng: point.lng }]
  renderPlanningRoute()
}

const addOwnPositionToRoute = () => {
  const position = currentPosition()
  if (position) addRoutePoint(position)
}

const removeRoutePoint = (index: number) => {
  routePoints.value = routePoints.value.filter((_, i) => i !== index)
  renderPlanningRoute()
}

const clearRoute = () => {
  routePoints.value = []
  removeRouteLayers()
}

const fitRoute = () => {
  if (!map || routePoints.value.length < 2) return
  map.fitBounds(routePoints.value, { padding: [40, 40], maxZoom: 16 })
}

const exportRouteGpx = () => {
  const points = routePoints.value
  if (!points.length) return
  const waypoints = points.map((point, index) =>
    `  <wpt lat="${point.lat.toFixed(7)}" lon="${point.lng.toFixed(7)}"><name>WP${index + 1}</name></wpt>`
  ).join('\n')
  const track = points.map(point => `      <trkpt lat="${point.lat.toFixed(7)}" lon="${point.lng.toFixed(7)}" />`).join('\n')
  const gpx = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="OmniRID" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata><name>OmniRID mission route</name></metadata>',
    waypoints,
    '  <trk><name>OmniRID mission route</name><trkseg>',
    track,
    '  </trkseg></trk>',
    '</gpx>'
  ].filter(Boolean).join('\n')
  const blob = new Blob([gpx], { type: 'application/gpx+xml' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'omnirid-mission-route.gpx'
  anchor.click()
  URL.revokeObjectURL(url)
}

const removeMeasureLayers = () => {
  if (map) {
    measureMarkers.forEach(marker => map?.removeLayer(marker))
    if (measureLine) map.removeLayer(measureLine)
  }
  measureMarkers.length = 0
  measureLine = null
}

const renderMeasure = () => {
  if (!map || !link) return
  removeMeasureLayers()
  if (measurePoints.value.length > 1) {
    measureLine = link.polyline(measurePoints.value, {
      color: '#f43f5e',
      weight: 3,
      opacity: 0.95
    }).addTo(map)
  }
  measurePoints.value.forEach((point, index) => {
    const marker = link!.marker(point, {
      icon: waypointIcon(index, '#f43f5e'),
      bubblingMouseEvents: false
    }).addTo(map!)
    measureMarkers.push(marker)
  })
}

const clearMeasure = () => {
  measurePoints.value = []
  measureMode.value = false
  removeMeasureLayers()
}

const renderWeatherPoint = () => {
  if (!map || !link) return
  if (weatherMarker) {
    map.removeLayer(weatherMarker)
    weatherMarker = null
  }
  if (!weatherPoint.value) return
  weatherMarker = link.marker(weatherPoint.value, {
    icon: link.divIcon({
      className: 'cd-weather-point-icon',
      html: '<span class="cd-map-weather-pin"></span>',
      iconSize: [22, 22],
      iconAnchor: [11, 20]
    }),
    bubblingMouseEvents: false
  }).addTo(map)
}

const applyMapPoint = (point: LeafletLatLng) => {
  if (weatherPickMode.value) {
    weatherPoint.value = point
    weatherPickMode.value = false
    renderWeatherPoint()
    return
  }
  if (measureMode.value) {
    measurePoints.value = [...measurePoints.value, point]
    renderMeasure()
    return
  }
  if (planningMode.value) {
    addRoutePoint(point)
  }
}

const handleMapClick = (event: LeafletMouseEvent) => {
  applyMapPoint({ lat: event.latlng.lat, lng: event.latlng.lng })
}

const handleMap3DClick = (point: { lat: number, lng: number }) => {
  applyMapPoint({ lat: point.lat, lng: point.lng })
}

const closeOtherPanels = (except: 'layers' | 'weather' | 'airspace' | 'mission') => {
  if (except !== 'layers') showLayersPanel.value = false
  if (except !== 'weather') showWeatherPanel.value = false
  if (except !== 'airspace') showAirspacePanel.value = false
  if (except !== 'mission') showMissionPanel.value = false
}

const toggleLayersPanel = () => {
  const next = !showLayersPanel.value
  closeOtherPanels('layers')
  showLayersPanel.value = next
}

const toggleWeatherPanel = () => {
  const next = !showWeatherPanel.value
  closeOtherPanels('weather')
  showWeatherPanel.value = next
  if (!next) weatherPickMode.value = false
}

const startWeatherPick = () => {
  showWeatherPanel.value = true
  showLayersPanel.value = false
  showAirspacePanel.value = false
  showMissionPanel.value = false
  planningMode.value = false
  measureMode.value = false
  weatherPickMode.value = true
}

const clearWeatherPoint = () => {
  weatherPoint.value = null
  renderWeatherPoint()
}

const toggleAirspacePanel = () => {
  const next = !showAirspacePanel.value
  closeOtherPanels('airspace')
  showAirspacePanel.value = next
  if (!next) return
  planningMode.value = false
  weatherPickMode.value = false
  measureMode.value = false
  if (!showUasZones.value) {
    showUasZones.value = true
    persistUasZonePrefs()
  }
  void loadUasZones(true)
}

const toggleMissionPanel = () => {
  const next = !showMissionPanel.value
  closeOtherPanels('mission')
  showMissionPanel.value = next
  planningMode.value = next
  if (!next) return
  weatherPickMode.value = false
  measureMode.value = false
  if (!routePoints.value.length) {
    const position = currentPosition()
    if (position) addRoutePoint(position)
  }
}

const toggleMeasureMode = () => {
  if (!measureMode.value) {
    clearMeasure()
    measureMode.value = true
    planningMode.value = false
    weatherPickMode.value = false
    showLayersPanel.value = false
    showWeatherPanel.value = false
    showMissionPanel.value = false
  } else {
    measureMode.value = false
  }
}

const getOwnPos = () => {
  return userPosition.value
}

const sortedFilteredNearby = computed(() => {
  let list = (props.nearbyDrones || []).slice()
  if (nearbyFilter.value === 'live') list = list.filter(d => isLiveDrone(d))
  if (nearbyFilter.value === 'unseen') list = list.filter(d => !isSeen(d))
  const own = getOwnPos()
  if (own) {
    list = list.map((d) => {
      const lat = Number(d.lat ?? d.latitude)
      const lon = Number(d.lng ?? d.lon ?? d.longitude)
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        const dist = haversine(own.lat, own.lng, lat, lon)
        const brng = bearing(own.lat, own.lng, lat, lon)
        return { ...d, _dist_m: Math.round(dist), _bearing: Math.round(brng) }
      }
      return d
    })
  }
  list.sort((a, b) => {
    if (nearbySort.value === 'rssi') {
      const ra = Number(a.rssi)
      const rb = Number(b.rssi)
      const na = Number.isFinite(ra) ? ra : -999
      const nb = Number.isFinite(rb) ? rb : -999
      return nb - na
    }
    if (nearbySort.value === 'distance') {
      const da = Number(a._dist_m)
      const db = Number(b._dist_m)
      const na = Number.isFinite(da) ? da : Number.POSITIVE_INFINITY
      const nb = Number.isFinite(db) ? db : Number.POSITIVE_INFINITY
      return na - nb
    }
    const ta = toTimestamp(a.last_seen_ts ?? a.last_seen) ?? 0
    const tb = toTimestamp(b.last_seen_ts ?? b.last_seen) ?? 0
    return tb - ta
  })
  return list
})

const buildNearbyPopup = (d: NearbyDrone): string => {
  const model = d.aircraft_model_name ?? d.aircraft_model ?? d.model ?? ''
  const manu = d.aircraft_manufacturer ?? d.manufacturer ?? ''
  const det = String(d.detection_detail || `${manu} ${model}`.trim() || 'Nearby Remote ID')
  const operator = String(d.uas_operator_id ?? d.operator_id ?? d.operator ?? '').trim()
  const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  return [
    '<div style="font-family:ui-monospace,monospace;font-size:11px;line-height:1.4;max-width:160px">',
    `<b>${escapeHtml(det)}</b>`,
    operator ? `<div style="margin-top:4px">Operator: ${escapeHtml(operator)}</div>` : '',
    '</div>'
  ].join('')
}

const nearbyColors = ['#f59e0b', '#22d3ee', '#a78bfa', '#f43f5e', '#34d399', '#f59e0b']

const syncNearby = () => {
  if (!map) return
  for (const drone of props.nearbyDrones) {
    const lat = Number(drone.lat ?? drone.latitude)
    const lng = Number(drone.lng ?? drone.lon ?? drone.longitude)
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
      recordTrackPoint(nearbyKey(drone), String(drone.detection_detail ?? drone.uas_id ?? nearbyKey(drone)), { lat, lng })
    }
  }
  if (!link || !props.showNearby || !showNearbyLayer.value) {
    if (nearbyCluster) {
      if (map.hasLayer(nearbyCluster)) map.removeLayer(nearbyCluster)
      nearbyCluster = null
      nearbyMarkers.clear()
      ownDroneMarker = null
      ownDronePath = null
    } else {
      for (const marker of nearbyMarkers.values()) map.removeLayer(marker)
    }
    for (const path of nearbyPaths.values()) map.removeLayer(path)
    nearbyMarkers.clear()
    nearbyPaths.clear()
    return
  }
  const leaflet = link
  const seen = new Set<string>()
  const list = Array.isArray(sortedFilteredNearby.value) ? sortedFilteredNearby.value : []
  const shouldCluster = Boolean(
    leaflet.markerClusterGroup
    && !list.some(drone => drone.source === 'Development simulator')
  )
  if (nearbyCluster && !shouldCluster) {
    if (map.hasLayer(nearbyCluster)) map.removeLayer(nearbyCluster)
    nearbyCluster = null
    nearbyMarkers.clear()
  }
  if (shouldCluster && leaflet.markerClusterGroup && !nearbyCluster) {
    nearbyCluster = leaflet.markerClusterGroup({
      disableClusteringAtZoom: 16,
      iconCreateFunction: (cluster: { getChildCount: () => number }) => leaflet.divIcon({
        html: '<div style="background:rgba(59,130,246,.9);color:#fff;border-radius:50%;width:36px;height:36px;display:flex;align-items:center;justify-content:center;border:2px solid #bfdbfe;font-weight:600;font-size:12px">' + cluster.getChildCount() + '</div>',
        className: 'cd-cluster',
        iconSize: [36, 36]
      })
    })
    map.addLayer(nearbyCluster)
  }
  if (nearbyCluster) {
    const cluster = nearbyCluster
    for (const d of list) {
      const lat = Number(d.lat ?? d.latitude)
      const lon = Number(d.lng ?? d.lon ?? d.longitude)
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
      const key = nearbyKey(d)
      seen.add(key)
      let marker = nearbyMarkers.get(key)
      if (!marker) {
        marker = leaflet.marker([lat, lon], { icon: nearbyIcon ?? undefined })
        marker.on?.('click', () => selectDetection(d))
        marker.bindPopup(buildNearbyPopup(d))
        nearbyMarkers.set(key, marker)
      } else {
        marker.setLatLng([lat, lon])
        marker.setPopupContent(buildNearbyPopup(d))
        marker.off?.('click')
        marker.on?.('click', () => selectDetection(d))
      }
      cluster.addLayer(marker)
      const providedTrack = Array.isArray(d.track)
        ? d.track.filter((point): point is LeafletLatLng =>
            typeof point === 'object'
            && point !== null
            && Number.isFinite(Number(point.lat))
            && Number.isFinite(Number(point.lng))
          )
        : []
      const history = nearbyHistory.get(key) ?? []
      if (!history.length || history[history.length - 1]!.lat !== lat || history[history.length - 1]!.lng !== lon) {
        history.push({ lat, lng: lon })
      }
      if (history.length > MAX_HISTORY) history.shift()
      nearbyHistory.set(key, history)
      const trail = providedTrack.length >= 2 ? providedTrack : history
      const color = nearbyColors[seen.size % nearbyColors.length]!
      if (showPath.value && trail.length >= 2) {
        if (!nearbyPaths.has(key)) {
          nearbyPaths.set(key, leaflet.polyline(trail, {
            color,
            weight: 3,
            opacity: 0.9,
            lineJoin: 'round',
            lineCap: 'round'
          }).addTo(map))
        } else {
          nearbyPaths.get(key)!.setLatLngs(trail)
          nearbyPaths.get(key)!.setStyle({ color, weight: 3, opacity: 0.9 })
        }
      } else if (nearbyPaths.has(key)) {
        map.removeLayer(nearbyPaths.get(key)!)
        nearbyPaths.delete(key)
      }
    }
    // Ensure the cluster group is on the map and drop stale markers.
    if (!map.hasLayer(cluster)) map.addLayer(cluster)
    for (const [k, marker] of nearbyMarkers.entries()) {
      if (seen.has(k)) continue
      cluster.removeLayer(marker)
      if (nearbyPaths.has(k)) {
        map.removeLayer(nearbyPaths.get(k)!)
        nearbyPaths.delete(k)
      }
      nearbyHistory.delete(k)
      nearbyMarkers.delete(k)
    }
    return
  }
  for (const [i, d] of list.entries()) {
    const lat = Number(d.lat ?? d.latitude)
    const lng = Number(d.lng ?? d.lon ?? d.longitude)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue
    const key = nearbyKey(d)
    seen.add(key)
    const pos: LeafletLatLng = { lat, lng }
    if (!nearbyHistory.has(key)) nearbyHistory.set(key, [])
    const hist = nearbyHistory.get(key)!
    if (!hist.length || hist[hist.length - 1]!.lat !== lat || hist[hist.length - 1]!.lng !== lng) hist.push(pos)
    if (hist.length > MAX_HISTORY) hist.shift()
    const providedTrack = Array.isArray(d.track)
      ? d.track.filter((point): point is LeafletLatLng =>
          typeof point === 'object'
          && point !== null
          && Number.isFinite(Number(point.lat))
          && Number.isFinite(Number(point.lng))
        )
      : []
    const trail = providedTrack.length >= 2 ? providedTrack : hist
    if (!nearbyIcon) {
      nearbyIcon = leaflet.divIcon({
        className: 'cd-cardiv',
        html: '<div class="cd-map-nearby"></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      })
    }
    if (!nearbyMarkers.has(key)) {
      const marker = leaflet.marker(pos, { icon: nearbyIcon }).addTo(map)
      marker.bindPopup(buildNearbyPopup(d))
      marker.on?.('click', () => selectDetection(d))
      nearbyMarkers.set(key, marker)
    } else {
      const marker = nearbyMarkers.get(key)!
      marker.setLatLng(pos)
      marker.bindPopup(buildNearbyPopup(d))
    }
    if (showPath.value && trail.length >= 2) {
      const color = nearbyColors[i % nearbyColors.length]
      if (!nearbyPaths.has(key)) {
        nearbyPaths.set(key, leaflet.polyline(trail, {
          color,
          weight: 3,
          opacity: 0.9,
          lineJoin: 'round',
          lineCap: 'round'
        }).addTo(map))
      } else {
        nearbyPaths.get(key)!.setLatLngs(trail)
        nearbyPaths.get(key)!.setStyle({ color, weight: 3, opacity: 0.9 })
      }
    } else if (nearbyPaths.has(key)) {
      map.removeLayer(nearbyPaths.get(key)!)
      nearbyPaths.delete(key)
    }
  }
  for (const [key, marker] of nearbyMarkers.entries()) {
    if (!seen.has(key)) {
      map.removeLayer(marker)
      nearbyMarkers.delete(key)
    }
  }
  for (const [key, path] of nearbyPaths.entries()) {
    if (!seen.has(key)) {
      map.removeLayer(path)
      nearbyPaths.delete(key)
    }
  }
  for (const key of Array.from(nearbyHistory.keys())) {
    if (!seen.has(key)) nearbyHistory.delete(key)
  }
}

const applyStatus = () => {
  if (!link || !map) return
  syncNearby()
  syncOwnDrone()
}

const recenter = () => {
  if (!map) return
  locateError.value = ''
  if (userPosition.value) {
    map.setView(userPosition.value, Math.max(map.getZoom(), 15))
    return
  }
  locateReceiver()
}

const locateReceiver = () => {
  locateError.value = ''
  if (!navigator.geolocation) {
    locateError.value = 'Location is not available in this browser.'
    return
  }
  locating.value = true
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      userPosition.value = { lat: coords.latitude, lng: coords.longitude }
      if (map) map.setView(userPosition.value, Math.max(map.getZoom(), 15))
      locating.value = false
    },
    (error) => {
      locateError.value = error.code === error.PERMISSION_DENIED
        ? 'Location permission was denied.'
        : 'Could not determine this device’s location.'
      locating.value = false
    },
    { enableHighAccuracy: true, maximumAge: 30000, timeout: 10000 }
  )
}

const selectDetection = (drone: NearbyDrone) => {
  selectedDrone.value = drone
  selectedOwn.value = false
  showNearbyPanel.value = false
  showNearbyLayer.value = true
  const lat = Number(drone.lat ?? drone.latitude)
  const lng = Number(drone.lng ?? drone.lon ?? drone.longitude)
  if (map && Number.isFinite(lat) && Number.isFinite(lng)) {
    map.setView({ lat, lng }, Math.max(map.getZoom(), 15))
  }
}

const tileSource = (): { url: string, attribution: string, maxZoom: number } => {
  if (basemap.value === 'satellite') {
    return { url: SATELLITE_URL, attribution: SATELLITE_ATTRIBUTION, maxZoom: 19 }
  }
  if (basemap.value === 'topo') {
    return { url: TOPO_URL, attribution: TOPO_ATTRIBUTION, maxZoom: 17 }
  }
  return {
    url: TILE_URLS[isDark.value ? 'dark' : 'light'],
    attribution: TILE_ATTRIBUTION,
    maxZoom: 19
  }
}

const addTileLayer = () => {
  if (!link || !map) return
  const leaflet = link
  const theMap = map
  if (tileLayer) {
    theMap.removeLayer(tileLayer)
    tileLayer = null
  }
  tileLoadFailed.value = false
  const source = tileSource()
  const layer = leaflet.tileLayer(source.url, {
    maxZoom: source.maxZoom,
    attribution: source.attribution
  })
  tileLayer = layer
  layer.addTo(theMap)
  layer.on?.('tileerror', () => {
    if (tileLayer !== layer) return
    tileLoadFailed.value = true
  })
}

const setBasemap = (id: BasemapId) => {
  basemap.value = id
  addTileLayer()
}

const formatMapTime = (value: number | null): string => {
  if (!value) return ''
  return new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

const osmBounds = (): OverlayBounds | null => {
  if (!map) return null
  const bounds = map.getBounds()
  const sw = bounds.getSouthWest()
  const ne = bounds.getNorthEast()
  return { minLat: sw.lat, minLon: sw.lng, maxLat: ne.lat, maxLon: ne.lng }
}

const removeOsmLayer = (id: OsmLayerId) => {
  const layer = osmLayers.get(id)
  if (layer && map) map.removeLayer(layer)
  osmLayers.delete(id)
}

const osmPointIcon = (color: string): LeafletIcon | undefined => {
  if (!link) return undefined
  return link.divIcon({
    className: 'cd-cardiv',
    html: `<span class="cd-map-osm-point" style="background:${color};box-shadow:0 0 0 3px ${color}33"></span>`,
    iconSize: [12, 12],
    iconAnchor: [6, 6]
  })
}

const osmFeatureTags = (feature: unknown): Record<string, string> =>
  ((feature as { properties?: Record<string, string> } | null)?.properties ?? {})

const osmStyle = (id: OsmLayerId, feature: unknown): Record<string, unknown> => {
  const tags = osmFeatureTags(feature)
  const color = id === 'airspace' ? airspaceColor(tags) : OSM_LAYER_META[id].color
  const isLine = id === 'transport' || id === 'obstacles'
  return {
    color,
    weight: id === 'transport' ? 2.5 : id === 'airspace' ? 2 : 1.5,
    opacity: 0.85,
    fillColor: color,
    fillOpacity: isLine ? 0 : id === 'airspace' ? 0.15 : 0.18,
    dashArray: id === 'protected' ? '5 4' : undefined
  }
}

const osmDetailLines = (id: OsmLayerId, tags: Record<string, string>): string[] => {
  const lines: string[] = []
  const add = (label: string, value: string | undefined) => {
    if (value) lines.push(`${label}: ${value}`)
  }

  if (id === 'airspace') {
    add('Type', tags.airspace || tags.military || tags.boundary)
    add('Class', tags.airspace_class || tags.icao_class)
    add('Limits', [tags.lower_limit, tags.upper_limit].filter(Boolean).join(' → '))
  } else if (id === 'airports') {
    add('ICAO', tags.icao)
    add('IATA', tags.iata)
    add('Type', tags['aerodrome:type'] || tags.aeroway)
    add('Elevation', tags.ele ? `${tags.ele} m` : undefined)
  } else if (id === 'obstacles') {
    add('Type', tags.man_made || tags.power || tags['generator:source'])
    add('Height', tags.height)
  } else if (id === 'sensitive') {
    add('Type', tags.landuse || tags.amenity || tags.power || tags.leisure || tags.building)
  } else if (id === 'transport') {
    add('Type', tags.railway || tags.highway)
    add('Ref', tags.ref)
  } else if (id === 'protected') {
    add('Type', tags.boundary || tags.leisure || tags.protect_class)
  } else if (id === 'residential') {
    add('Land use', tags.landuse)
  }

  add('Operator', tags.operator)
  return lines
}

const buildOsmPopup = (id: OsmLayerId, feature: unknown): string => {
  const tags = osmFeatureTags(feature)
  const title = tags.name || tags['name:en'] || tags.ref || OSM_LAYER_META[id].label
  const lines = osmDetailLines(id, tags)
  return [
    '<div style="font-family:ui-monospace,monospace;font-size:11px;line-height:1.45;max-width:220px">',
    `<b>${escapeZoneHtml(title)}</b>`,
    ...lines.map(line => `<div style="margin-top:2px">${escapeZoneHtml(line)}</div>`),
    '</div>'
  ].join('')
}

const renderOsmLayer = (id: OsmLayerId) => {
  if (!map || !link) return
  removeOsmLayer(id)
  if (!osmEnabled[id]) return
  const features = osmFeatures.value[id]
  if (!features.length) return
  const leaflet = link
  if (!leaflet.geoJSON) return
  const meta = OSM_LAYER_META[id]
  const layer = leaflet.geoJSON({ type: 'FeatureCollection', features }, {
    style: (feature: unknown) => osmStyle(id, feature),
    pointToLayer: (_feature: unknown, latlng: LeafletLatLng) => leaflet.marker(latlng, {
      icon: osmPointIcon(meta.color),
      title: meta.label
    }),
    onEachFeature: (feature: unknown, featureLayer: GeoJsonFeatureLayer) => {
      featureLayer.bindPopup?.(buildOsmPopup(id, feature))
    }
  })
  layer.addTo(map)
  osmLayers.set(id, layer)
}

const renderOsmLayers = () => {
  for (const id of OSM_LAYER_IDS) renderOsmLayer(id)
}

const refreshOsmLayers = async (force = false) => {
  if (!map) return
  const bounds = osmBounds()
  if (!bounds) return
  await loadOsmOverlays(bounds, map.getZoom(), force)
  if (!map) return
  renderOsmLayers()
}

const scheduleOsmLoad = (delay = 900) => {
  if (osmFetchTimeout.value) clearTimeout(osmFetchTimeout.value)
  osmFetchTimeout.value = setTimeout(() => {
    osmFetchTimeout.value = null
    void refreshOsmLayers()
  }, delay)
}

const toggleOsmLayer = (id: OsmLayerId) => {
  osmEnabled[id] = !osmEnabled[id]
  persistOsmPrefs()
  if (!osmEnabled[id]) {
    removeOsmLayer(id)
    clearOsmOverlay(id)
    return
  }
  if (!map) return
  void refreshOsmLayers(true)
}

const buildAdsbPopup = (item: AdsbAircraft): string => {
  const callsign = (item.flight || item.r || item.hex || '').trim()
  const type = [item.t, item.desc].filter(Boolean).join(' · ')
  const altitudeRaw = Number(item.alt_baro)
  const altitude = item.alt_baro === 'ground'
    ? 'On ground'
    : Number.isFinite(altitudeRaw) ? `${Math.round(altitudeRaw).toLocaleString('en-US')} ft` : ''
  const speed = Number.isFinite(Number(item.gs)) ? `${Math.round(Number(item.gs))} kt` : ''
  const distance = Number.isFinite(Number(item.dst)) ? `${Number(item.dst).toFixed(1)} NM` : ''
  const lines = [type, altitude, speed, distance, item.ownOp].filter(Boolean)
  return [
    '<div style="font-family:ui-monospace,monospace;font-size:11px;line-height:1.45;max-width:200px">',
    `<b>${escapeZoneHtml(callsign || 'ADS-B aircraft')}</b>`,
    ...lines.map(line => `<div style="margin-top:2px">${escapeZoneHtml(String(line))}</div>`),
    '</div>'
  ].join('')
}

const removeAdsbLayers = () => {
  if (map) {
    for (const marker of adsbMarkers.values()) map.removeLayer(marker)
  }
  adsbMarkers.clear()
}

const renderAdsb = () => {
  if (!map || !link) return
  if (!adsbEnabled.value) {
    removeAdsbLayers()
    return
  }
  const leaflet = link
  const seen = new Set<string>()
  for (const item of adsbAircraft.value) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue
    const key = item.hex || `${item.lat},${item.lon}`
    seen.add(key)
    const track = Number(item.track)
    const icon = leaflet.divIcon({
      className: 'cd-cardiv',
      html: `<div class="cd-map-adsb" style="transform:rotate(${Number.isFinite(track) ? track : 0}deg)"><span></span></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    })
    const marker = adsbMarkers.get(key)
    if (marker) {
      marker.setLatLng([item.lat, item.lon])
      marker.setIcon(icon)
      marker.setPopupContent(buildAdsbPopup(item))
    } else {
      const created = leaflet.marker([item.lat, item.lon], { icon })
      created.bindPopup(buildAdsbPopup(item))
      created.addTo(map)
      adsbMarkers.set(key, created)
    }
  }
  for (const [key, marker] of adsbMarkers) {
    if (seen.has(key)) continue
    map.removeLayer(marker)
    adsbMarkers.delete(key)
  }
}

const refreshAdsb = async (force = false) => {
  if (!hasLinkPosition.value) return
  await fetchAdsbTraffic(linkPosition.value, 100, force)
  renderAdsb()
}

const scheduleAdsbRefresh = () => {
  if (adsbFetchTimeout.value) clearTimeout(adsbFetchTimeout.value)
  adsbFetchTimeout.value = setTimeout(() => {
    adsbFetchTimeout.value = null
    if (adsbEnabled.value) void refreshAdsb()
  }, 1500)
}

const toggleAdsb = () => {
  adsbEnabled.value = !adsbEnabled.value
  persistAdsbPrefs()
  if (!adsbEnabled.value) {
    if (adsbFetchTimeout.value) clearTimeout(adsbFetchTimeout.value)
    adsbFetchTimeout.value = null
    removeAdsbLayers()
    return
  }
  renderAdsb()
  void refreshAdsb(true)
}

const removeRainRadar = () => {
  if (map && rainRadarLayer) map.removeLayer(rainRadarLayer)
  rainRadarLayer = null
  rainRadarUrl.value = null
}

interface RainViewerFrame {
  path?: string
  time?: number
}

interface RainViewerPayload {
  radar?: { past?: RainViewerFrame[] }
}

const loadRainRadar = async () => {
  if (!map || !link) return
  rainController?.abort()
  rainController = null
  removeRainRadar()
  if (!showRainRadar.value) return

  const abort = new AbortController()
  rainController = abort
  rainRadarLoading.value = true
  rainRadarError.value = ''
  const timeout = setTimeout(() => abort.abort(), 15_000)

  try {
    const response = await fetch('https://api.rainviewer.com/public/weather-maps.json', { signal: abort.signal })
    if (!response.ok) throw new Error(`Rain radar service returned HTTP ${response.status}.`)
    const payload = await response.json() as RainViewerPayload
    const frame = payload.radar?.past?.at(-1)
    if (!frame?.path) throw new Error('No precipitation radar frames are available.')
    if (abort.signal.aborted || !map || !link) return
    const url = `https://tilecache.rainviewer.com${frame.path}/256/{z}/{x}/{y}/2/1_1.png`
    rainRadarUrl.value = url
    rainRadarLayer = link.tileLayer(url, {
      opacity: 0.55,
      maxNativeZoom: 12,
      maxZoom: 19,
      attribution: 'Radar &copy; <a href="https://www.rainviewer.com/" target="_blank" rel="noopener noreferrer">RainViewer</a>'
    })
    rainRadarLayer.addTo(map)
    rainRadarTime.value = frame.time ? frame.time * 1000 : Date.now()
  } catch (caught) {
    if (rainController !== abort) return
    rainRadarError.value = abort.signal.aborted
      ? 'Rain radar request timed out.'
      : caught instanceof Error ? caught.message : 'Unable to load rain radar.'
    rainRadarTime.value = null
    rainRadarUrl.value = null
  } finally {
    clearTimeout(timeout)
    if (rainController === abort) {
      rainController = null
      rainRadarLoading.value = false
    }
  }
}

const toggleRainRadar = () => {
  showRainRadar.value = !showRainRadar.value
  if (!showRainRadar.value) {
    rainController?.abort()
    rainController = null
    rainRadarLoading.value = false
    removeRainRadar()
    return
  }
  void loadRainRadar()
}

const layerControls = computed<MapLayerControl[]>(() => {
  const controls: MapLayerControl[] = OSM_LAYER_IDS.map((id) => {
    const meta = OSM_LAYER_META[id]
    const state = osmState[id]
    const details = [
      state.updatedAt ? `Updated ${formatMapTime(state.updatedAt)}` : '',
      state.truncated ? 'Truncated: zoom in for full detail' : ''
    ].filter(Boolean)
    return {
      id: `osm:${id}`,
      group: meta.group,
      label: meta.label,
      description: meta.description,
      icon: meta.icon,
      enabled: osmEnabled[id],
      loading: state.loading,
      error: state.error,
      count: state.count,
      detail: details.join(' · '),
      refreshable: true
    }
  })

  controls.push({
    id: 'adsb',
    group: 'traffic',
    label: 'Live aircraft (ADS-B)',
    description: 'Community ADS-B/MLAT traffic around the receiver. FLARM and radar-only targets are not included.',
    icon: 'i-lucide-plane-takeoff',
    enabled: adsbEnabled.value,
    loading: adsbLoading.value,
    error: adsbError.value,
    count: adsbAircraft.value.length,
    detail: adsbUpdatedAt.value
      ? `Updated ${formatMapTime(adsbUpdatedAt.value)} · 100 requests/day`
      : 'Refreshes every 15 minutes while enabled',
    refreshable: true
  })

  controls.push({
    id: 'radar',
    group: 'weather',
    label: 'Rain radar',
    description: 'Latest RainViewer precipitation radar frame.',
    icon: 'i-lucide-cloud-rain',
    enabled: showRainRadar.value,
    loading: rainRadarLoading.value,
    error: rainRadarError.value,
    count: null,
    detail: rainRadarTime.value ? `Frame ${formatMapTime(rainRadarTime.value)}` : '',
    refreshable: true
  })

  return controls
})

const layerAttribution = computed(() => {
  const sources: string[] = []
  if (activeOsmCount.value > 0) sources.push('OpenStreetMap contributors')
  if (adsbEnabled.value) sources.push('AvioADSB (CC BY-NC 4.0)')
  if (showRainRadar.value) sources.push('RainViewer')
  return sources
})

const toggleMapLayer = (id: string) => {
  if (id.startsWith('osm:')) {
    toggleOsmLayer(id.slice(4) as OsmLayerId)
    return
  }
  if (id === 'adsb') toggleAdsb()
  else if (id === 'radar') toggleRainRadar()
}

const refreshMapLayer = (id: string) => {
  if (id.startsWith('osm:')) void refreshOsmLayers(true)
  else if (id === 'adsb') void refreshAdsb(true)
  else if (id === 'radar') void loadRainRadar()
}

const openWeatherPanel = () => {
  showLayersPanel.value = false
  showAirspacePanel.value = false
  showMissionPanel.value = false
  showWeatherPanel.value = true
}

const escapeZoneHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const buildZonePopup = (zone: UasZoneFeature): string => {
  const color = zoneColor(zone)
  return [
    '<div style="font-family:ui-monospace,monospace;font-size:11px;line-height:1.45;max-width:240px">',
    `<div style="display:flex;gap:6px;align-items:center"><span style="width:8px;height:8px;border-radius:50%;background:${color};display:inline-block"></span><b>${escapeZoneHtml(zoneTitle(zone))}</b></div>`,
    `<div style="margin-top:4px;color:${color}">${escapeZoneHtml(zoneSeverityLabel(zone))}</div>`,
    `<div style="margin-top:2px">Altitude: ${escapeZoneHtml(formatZoneLimits(zone))}</div>`,
    zone.properties.type ? `<div style="margin-top:2px;opacity:.7">${escapeZoneHtml(String(zone.properties.type))}</div>` : '',
    '</div>'
  ].join('')
}

interface GeoJsonFeatureLayer extends LeafletLayer {
  bindPopup?(html: string): unknown
}

const renderUasZones = () => {
  if (!map || !link) return
  if (uasZoneLayer) {
    map.removeLayer(uasZoneLayer)
    uasZoneLayer = null
  }
  if (!showUasZones.value) return
  const features = visibleUasZones.value
  if (!features.length || !link.geoJSON) return
  const layer = link.geoJSON({ type: 'FeatureCollection', features }, {
    style: (feature: unknown) => {
      const zone = feature as UasZoneFeature
      const color = zoneColor(zone)
      const prohibited = zoneSeverity(zone) === 'prohibited'
      return {
        color,
        weight: prohibited ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity: prohibited ? 0.18 : 0.1
      }
    },
    onEachFeature: (feature: unknown, featureLayer: GeoJsonFeatureLayer) => {
      const zone = feature as UasZoneFeature
      featureLayer.bindPopup?.(buildZonePopup(zone))
      featureLayer.on?.('click', () => {
        selectedZone.value = zone
      })
    }
  })
  layer.addTo(map)
  uasZoneLayer = layer
}

const loadUasZones = async (force = false) => {
  if (!map || !showUasZones.value) return
  if (map.getZoom() < MIN_UAS_ZONE_ZOOM) {
    uasZoneZoomHint.value = `Zoom in to level ${MIN_UAS_ZONE_ZOOM} or closer to load UAS zones.`
    clearUasZones()
    renderUasZones()
    return
  }
  uasZoneZoomHint.value = ''
  const bounds = map.getBounds()
  const sw = bounds.getSouthWest()
  const ne = bounds.getNorthEast()
  await fetchUasZones({ minLat: sw.lat, minLon: sw.lng, maxLat: ne.lat, maxLon: ne.lng }, force)
  renderUasZones()
}

const scheduleUasZoneFetch = () => {
  if (uasZoneFetchTimeout.value) clearTimeout(uasZoneFetchTimeout.value)
  uasZoneFetchTimeout.value = setTimeout(() => {
    void loadUasZones()
  }, 700)
}

const toggleUasZones = () => {
  showUasZones.value = !showUasZones.value
  persistUasZonePrefs()
  if (!showUasZones.value) {
    if (uasZoneFetchTimeout.value) clearTimeout(uasZoneFetchTimeout.value)
    uasZoneFetchTimeout.value = null
    uasZoneZoomHint.value = ''
    selectedZone.value = null
    clearUasZones()
    renderUasZones()
    return
  }
  if (!map) return
  void loadUasZones()
}

const updateMapCenter = () => {
  if (!map) return
  const center = map.getCenter()
  mapCenter.value = { lat: center.lat, lng: center.lng }
}

const handleMapMoveEnd = () => {
  updateMapCenter()
  if (activeOsmCount.value > 0) scheduleOsmLoad()
  if (adsbEnabled.value) scheduleAdsbRefresh()
  if (showUasZones.value) scheduleUasZoneFetch()
}

const linkPosition = computed<LeafletLatLng>(() => currentPosition() ?? mapCenter.value)
const hasLinkPosition = computed(() => linkPosition.value.lat !== 0 || linkPosition.value.lng !== 0)
const droneSkyLink = computed(() => droneSkyCheckLink(linkPosition.value.lat, linkPosition.value.lng))

const weatherPosition = computed<LeafletLatLng | null>(() => weatherPoint.value ?? currentPosition())
const weatherSource = computed<'drone' | 'map' | 'picked'>(() => {
  if (weatherPoint.value) return 'picked'
  return currentPosition() ? 'drone' : 'map'
})
const weatherAltitudeMsl = computed<number | null>(() => {
  const altitude = Number(props.status?.alt_msl ?? props.status?.altitude_msl)
  return Number.isFinite(altitude) ? altitude : null
})
const weatherAltitudeAgl = computed<number | null>(() => {
  const altitude = Number(props.status?.alt)
  return props.status?.gps_valid && Number.isFinite(altitude) ? altitude : null
})

const effectiveZoneAltitude = computed(() => {
  const alt = Number(props.status?.alt)
  return props.status?.gps_valid && Number.isFinite(alt) ? alt : zoneAltitude.value
})

const ownZoneMatches = computed(() => {
  const position = currentPosition()
  if (!position) return []
  return zonesAtPoint(uasZones.value, position.lat, position.lng, effectiveZoneAltitude.value)
})

const topZone = computed(() => ownZoneMatches.value[0] ?? null)

const uasZoneUpdatedLabel = computed(() => {
  if (!uasZonesUpdatedAt.value) return ''
  return new Date(uasZonesUpdatedAt.value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
})

onMounted(async () => {
  loadSavedTrails()
  if (import.meta.server) return
  await nextTick()
  if (!mapEl.value) return
  link = await ensureLeaflet()
  if (!link || !mapEl.value) return
  const pos = currentPosition()
  map = link.map(mapEl.value, {
    center: pos ? link.latLng(pos.lat, pos.lng) : link.latLng(0, 0),
    zoom: pos ? 16 : 2,
    zoomControl: false,
    attributionControl: true
  })
  try {
    link.control?.scale({ imperial: false, metric: true, position: 'bottomleft' }).addTo(map)
  } catch {
    /* scale control is optional */
  }
  try {
    const scale = document.querySelector('.leaflet-control-scale')
    if (scale) {
      scale.classList.add('cd-scale')
    }
  } catch {
    /* scale control not rendered */
  }
  mapReady.value = true
  addTileLayer()
  map.on('moveend', handleMapMoveEnd)
  map.on('click', handleMapClick as unknown as (...args: unknown[]) => void)
  restoreUasZonePrefs()
  restoreOsmPrefs()
  restoreAdsbPrefs()
  loadRoutePrefs()
  if (props.initialCenter) map.setView(props.initialCenter, props.initialZoom)
  updateMapCenter()
  renderPlanningRoute()
  renderWeatherPoint()
  applyStatus()
  requestAnimationFrame(() => map?.invalidateSize())
  if (showUasZones.value) void loadUasZones()
  if (activeOsmCount.value > 0) void refreshOsmLayers(true)
  if (adsbEnabled.value) void refreshAdsb(true)
  adsbTimer = setInterval(() => {
    if (adsbEnabled.value) void refreshAdsb()
  }, 15 * 60_000)
})

onBeforeUnmount(() => {
  if (hashChangeHandler) {
    window.removeEventListener('hashchange', hashChangeHandler)
    hashChangeHandler = null
  }
  if (osmFetchTimeout.value) clearTimeout(osmFetchTimeout.value)
  osmFetchTimeout.value = null
  if (adsbFetchTimeout.value) clearTimeout(adsbFetchTimeout.value)
  adsbFetchTimeout.value = null
  if (uasZoneFetchTimeout.value) clearTimeout(uasZoneFetchTimeout.value)
  uasZoneFetchTimeout.value = null
  if (adsbTimer) {
    clearInterval(adsbTimer)
    adsbTimer = null
  }
  rainController?.abort()
  rainController = null
  clearUasZones()
  clearOsmOverlays()
  clearAdsbTraffic()
  const theMap = map
  if (theMap) {
    if (ownDroneMarker) theMap.removeLayer(ownDroneMarker)
    if (ownDronePath) theMap.removeLayer(ownDronePath)
    if (takeoffMarker) theMap.removeLayer(takeoffMarker)
    if (nearbyCluster && theMap.hasLayer(nearbyCluster)) {
      theMap.removeLayer(nearbyCluster)
    } else {
      for (const marker of nearbyMarkers.values()) theMap.removeLayer(marker)
    }
    nearbyMarkers.clear()
    for (const path of nearbyPaths.values()) theMap.removeLayer(path)
    for (const layer of osmLayers.values()) theMap.removeLayer(layer)
    for (const marker of adsbMarkers.values()) theMap.removeLayer(marker)
    if (tileLayer) theMap.removeLayer(tileLayer)
    if (rainRadarLayer) theMap.removeLayer(rainRadarLayer)
    if (uasZoneLayer) theMap.removeLayer(uasZoneLayer)
    routeMarkers.forEach(marker => theMap.removeLayer(marker))
    if (routeLine) theMap.removeLayer(routeLine)
    measureMarkers.forEach(marker => theMap.removeLayer(marker))
    if (measureLine) theMap.removeLayer(measureLine)
    if (weatherMarker) theMap.removeLayer(weatherMarker)
    theMap.remove()
  }
  map = null
  tileLayer = null
  nearbyMarkers.clear()
  nearbyCluster = null
  osmLayers.clear()
  adsbMarkers.clear()
  rainRadarLayer = null
  uasZoneLayer = null
  routeMarkers.length = 0
  routeLine = null
  measureMarkers.length = 0
  measureLine = null
  weatherMarker = null
})

watch([routePoints, routeAltitudeAgl], persistRoutePrefs, { deep: true })
watch(routePoints, renderPlanningRoute, { deep: true })
watch(show3DView, async (is3D) => {
  if (is3D) return
  await nextTick()
  map?.invalidateSize({ pan: false })
})
watch(() => props.status, applyStatus, { deep: true })
watch(() => props.ownDroneEnabled, applyStatus)
watch(() => props.initialCenter, (center) => {
  if (map && center) map.setView(center, props.initialZoom)
}, { deep: true })
watch(() => props.nearbyDrones, () => {
  applyStatus()
  try {
    if (!import.meta.client) return
    const h = window.location.hash || ''
    if (!h.startsWith('#rx/detections/')) return
    const id = decodeURIComponent(h.split('#rx/detections/')[1] ?? '').trim()
    if (!id || selectedDrone.value) return
    const found = findNearbyById(id)
    if (found) {
      selectedDrone.value = found
      selectedOwn.value = false
    }
  } catch {
    /* malformed hash, ignore */
  }
}, { deep: true })
watch(isDark, () => {
  if (mapReady.value) addTileLayer()
})
watch(zoneAltitude, () => {
  persistUasZonePrefs()
  renderUasZones()
})

const ownSources = computed<Array<string | Record<string, unknown>>>(() => {
  const src = props.status?.sources
  return Array.isArray(src) ? src as Array<string | Record<string, unknown>> : []
})

const toggleNearbyLayer = () => {
  showNearbyLayer.value = !showNearbyLayer.value
  applyStatus()
}

const fitNearby = () => {
  if (!map || !link) return
  const list = sortedFilteredNearby.value
  if (!Array.isArray(list)) return
  const pts: LeafletLatLng[] = []
  const own = getOwnPos()
  if (own) pts.push(link.latLng(own.lat, own.lng))
  const ownDronePosition = props.ownDroneEnabled ? currentPosition() : null
  if (ownDronePosition) pts.push(link.latLng(ownDronePosition.lat, ownDronePosition.lng))
  const launchPosition = props.ownDroneEnabled ? takeoffPosition() : null
  if (launchPosition) pts.push(link.latLng(launchPosition.lat, launchPosition.lng))
  for (const d of list) {
    const lat = Number(d.lat ?? d.latitude)
    const lon = Number(d.lng ?? d.lon ?? d.longitude)
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push(link.latLng(lat, lon))
  }
  if (pts.length === 1) {
    map.setView(pts[0]!, Math.max(map.getZoom(), 15))
  } else if (pts.length > 1) {
    map.fitBounds(link.latLngBounds(pts), { padding: [40, 40], maxZoom: 14 })
  } else {
    recenter()
  }
}

const exportStatusJson = () => {
  try {
    const blob = new Blob([JSON.stringify(props.status, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'my-drone.json'
    a.click()
    URL.revokeObjectURL(url)
  } catch {
    /* downloads may be blocked by the browser */
  }
}

const exportSelectedJson = () => {
  const d = selectedDrone.value
  if (!d) return
  try {
    const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const id = d.uas_id || d.serial_number || d.id || 'detection'
    a.download = `omnirid-detection-${id}.json`
    a.click()
    URL.revokeObjectURL(url)
  } catch {
    /* downloads may be blocked by the browser */
  }
}

const toggleSeen = (d: NearbyDrone | null) => {
  const k = droneKey(d)
  if (!k) return
  if (seenSet.value.has(k)) seenSet.value.delete(k)
  else seenSet.value.add(k)
  saveSeen()
}
</script>

<template>
  <div
    class="relative w-full overflow-hidden bg-elevated"
    :class="[heightClass, $attrs.class, planningMode || weatherPickMode || measureMode ? 'cursor-crosshair' : '']"
    :data-mode="show3DView ? '3d' : '2d'"
    data-drone-map
  >
    <div v-show="!show3DView" ref="mapEl" class="h-full w-full" />
    <div v-if="mapReady" class="pointer-events-none absolute left-2.5 top-2.5 z-[1001] flex flex-col items-center gap-1.5">
      <div class="pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-white/20 bg-[#080a0e]/95 shadow-lg backdrop-blur">
        <button
          type="button"
          class="flex size-[38px] items-center justify-center text-white transition-colors hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
          aria-label="Zoom in"
          title="Zoom in"
          @click="zoomMap(1)"
        >
          <UIcon name="i-lucide-plus" class="size-5" />
        </button>
        <button
          type="button"
          class="flex size-[38px] items-center justify-center border-t border-white/15 text-white transition-colors hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
          aria-label="Zoom out"
          title="Zoom out"
          @click="zoomMap(-1)"
        >
          <UIcon name="i-lucide-minus" class="size-5" />
        </button>
      </div>
      <div class="pointer-events-auto flex overflow-hidden rounded-xl border border-white/20 bg-[#080a0e]/95 text-[11px] font-semibold shadow-lg backdrop-blur">
        <button
          type="button"
          class="h-[38px] px-3 transition-colors focus-visible:bg-white/10 focus-visible:outline-none"
          :class="!show3DView ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'"
          aria-label="Flat 2D map"
          :aria-pressed="!show3DView"
          @click="set3DView(false)"
        >
          2D
        </button>
        <button
          type="button"
          class="h-[38px] px-3 transition-colors focus-visible:bg-white/10 focus-visible:outline-none"
          :class="show3DView ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'"
          aria-label="3D map view"
          :aria-pressed="show3DView"
          @click="set3DView(true)"
        >
          3D
        </button>
      </div>
    </div>
    <Map3DView
      v-if="show3DView"
      ref="map3dRef"
      :key="`${map3dCenter.lat.toFixed(5)},${map3dCenter.lng.toFixed(5)}`"
      class="absolute inset-0 z-[800]"
      :center="map3dCenter"
      :dark="isDark"
      :basemap="basemap"
      :zones="uasZones"
      :show-zones="showUasZones"
      :route="routePoints"
      :route-altitude-agl="routeAltitudeAgl"
      :drone="map3dDrone"
      :takeoff="map3dTakeoff"
      :aircraft="adsbAircraft"
      :show-traffic="adsbEnabled"
      :nearby="map3dNearby"
      :measure-points="measurePoints"
      :weather-point="weatherPoint"
      :osm-features="osmFeatures"
      :osm-enabled="osmEnabled"
      :rain-radar-url="rainRadarUrl"
      @map-click="handleMap3DClick"
      @close="show3DView = false"
    />
    <div
      v-if="!show3DView && loading && !loadFailed"
      class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-muted" />
      <p class="text-sm text-muted">
        Loading map…
      </p>
    </div>
    <div
      v-if="!show3DView && !loading && !loadFailed && mapReady && sortedFilteredNearby.length === 0 && !props.ownDroneEnabled"
      class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center"
    >
      <UIcon name="i-lucide-radar" class="size-6 text-muted" />
      <p class="text-sm font-medium text-muted">
        No Remote ID detections
      </p>
      <p class="text-xs text-muted/80">
        Detections from a supported receiver will appear on the map.
      </p>
    </div>
    <div
      v-if="!show3DView && loadFailed"
      class="absolute inset-0 z-[1002] flex flex-col items-center justify-center gap-3 bg-elevated p-6 text-center"
    >
      <UIcon name="i-lucide-triangle-alert" class="size-6 text-warning" />
      <p class="text-sm text-muted">
        Unable to load the map. Check the connection and try again.
      </p>
    </div>
    <div
      v-if="!show3DView && tileLoadFailed"
      class="pointer-events-none absolute bottom-8 left-1/2 z-[1001] -translate-x-1/2 rounded-lg border border-warning/40 bg-default/95 px-3 py-2 text-center text-xs text-warning shadow-lg"
      role="status"
    >
      Map tiles are unavailable. Check your internet connection.
    </div>
    <div class="pointer-events-none absolute right-3 top-3 z-[1001] flex flex-col items-end gap-2">
      <div class="pointer-events-auto flex flex-col gap-1.5 rounded-lg border border-default bg-default/95 p-1.5 shadow-lg">
        <UButton
          v-if="props.ownDroneEnabled && hasOwnPos"
          color="primary"
          variant="soft"
          size="lg"
          square
          icon="i-lucide-plane"
          aria-label="Show my drone"
          title="My drone"
          @click="selectedOwn = true; map?.setView(currentPosition()!, Math.max(map?.getZoom() ?? 2, 15))"
        />
        <UButton
          v-if="props.ownDroneEnabled"
          color="neutral"
          :variant="isRecordingTrails ? 'soft' : 'ghost'"
          size="lg"
          square
          :icon="isRecordingTrails ? 'i-lucide-square' : 'i-lucide-circle-dot'"
          :aria-label="isRecordingTrails ? 'Stop route recording' : 'Start route recording'"
          :title="isRecordingTrails ? 'Stop route recording' : 'Start route recording'"
          :aria-pressed="isRecordingTrails"
          @click="isRecordingTrails ? isRecordingTrails = false : startTrailRecording()"
        />
        <UButton
          v-if="props.ownDroneEnabled && isRecordingTrails"
          color="primary"
          variant="soft"
          size="lg"
          square
          icon="i-lucide-save"
          aria-label="Save recorded route"
          title="Save recorded route"
          @click="saveRecordedTrails"
        />
        <UButton
          v-if="props.ownDroneEnabled && savedTrails.length"
          color="neutral"
          :variant="showSavedTrails ? 'soft' : 'ghost'"
          size="lg"
          square
          icon="i-lucide-folder-clock"
          :aria-label="showSavedTrails ? 'Hide saved routes' : 'Show saved routes'"
          :title="`${savedTrails.length} saved routes`"
          :aria-pressed="showSavedTrails"
          @click="showSavedTrails = !showSavedTrails"
        />
        <UButton
          v-if="!loadFailed"
          color="neutral"
          variant="ghost"
          size="lg"
          square
          :icon="locating ? 'i-lucide-loader-circle' : 'i-lucide-locate-fixed'"
          :loading="locating"
          aria-label="Locate this receiver"
          title="Locate this receiver"
          @click="recenter"
        />
        <UButton
          v-if="sortedFilteredNearby.length > 0"
          color="neutral"
          variant="ghost"
          size="lg"
          square
          icon="i-lucide-scan"
          aria-label="Fit all detections"
          title="Fit all detections"
          @click="fitNearby"
        />
        <UButton
          v-if="(props.nearbyDrones?.length || 0) > 0"
          color="neutral"
          :variant="showNearbyLayer ? 'soft' : 'ghost'"
          size="lg"
          square
          :icon="showNearbyLayer ? 'i-lucide-radar' : 'i-lucide-eye-off'"
          :aria-label="showNearbyLayer ? 'Hide Remote ID detections' : 'Show Remote ID detections'"
          :title="showNearbyLayer ? 'Hide Remote ID detections' : 'Show Remote ID detections'"
          :aria-pressed="showNearbyLayer"
          @click="toggleNearbyLayer"
        />
        <UButton
          color="neutral"
          :variant="showWeatherPanel ? 'soft' : 'ghost'"
          size="lg"
          square
          icon="i-lucide-cloud-sun"
          aria-label="Weather and advisories"
          title="Weather and advisories"
          :aria-pressed="showWeatherPanel"
          @click="toggleWeatherPanel"
        />
        <UButton
          color="neutral"
          :variant="measureMode ? 'soft' : 'ghost'"
          size="lg"
          square
          icon="i-lucide-ruler"
          aria-label="Measure distance"
          title="Measure distance from zones, obstacles or the take-off point"
          :aria-pressed="measureMode"
          @click="toggleMeasureMode"
        />
        <UButton
          color="neutral"
          :variant="showMissionPanel ? 'soft' : 'ghost'"
          size="lg"
          square
          icon="i-lucide-route"
          aria-label="Mission profile and elevation"
          title="Plan a route and inspect the terrain profile"
          :aria-pressed="showMissionPanel"
          @click="toggleMissionPanel"
        />
        <UButton
          color="neutral"
          :variant="showAirspacePanel ? 'soft' : 'ghost'"
          size="lg"
          square
          icon="i-lucide-box"
          aria-label="3D airspace and authorisations"
          title="3D airspace, overlapping zones and authorisations"
          :aria-pressed="showAirspacePanel"
          @click="toggleAirspacePanel"
        />
        <UButton
          color="neutral"
          :variant="showUasZones ? 'soft' : 'ghost'"
          size="lg"
          square
          :icon="uasZonesLoading ? 'i-lucide-loader-circle' : 'i-lucide-map-pinned'"
          :class="uasZonesLoading && 'animate-spin'"
          :aria-label="showUasZones ? 'Hide UAS geographical zones' : 'Show UAS geographical zones'"
          :title="showUasZones ? 'Hide UAS geographical zones' : 'Show UAS geographical zones (D-Flight/ENAC/NOTAM)'"
          :aria-pressed="showUasZones"
          @click="toggleUasZones"
        />
        <UButton
          color="neutral"
          :variant="showLayersPanel ? 'soft' : 'ghost'"
          size="lg"
          square
          icon="i-lucide-layers"
          aria-label="Open map layers"
          :title="`Map layers${activeOsmCount ? ` (${activeOsmCount} active)` : ''}`"
          :aria-pressed="showLayersPanel"
          @click="toggleLayersPanel"
        />
      </div>
      <DashboardLayersPanel
        v-if="showLayersPanel"
        class="absolute right-0 top-0 z-[1002] sm:right-full sm:mr-2"
        :basemap="basemap"
        :layers="layerControls"
        :attribution="layerAttribution"
        @close="showLayersPanel = false"
        @toggle="toggleMapLayer"
        @refresh="refreshMapLayer"
        @select-basemap="setBasemap"
        @open-weather="openWeatherPanel"
      />
      <DashboardWeatherPanel
        v-if="showWeatherPanel"
        class="absolute right-0 top-0 z-[1002] sm:right-full sm:mr-2"
        :position="weatherPosition"
        :center="mapCenter"
        :altitude-msl="weatherAltitudeMsl"
        :altitude-agl="weatherAltitudeAgl"
        :source="weatherSource"
        @close="showWeatherPanel = false; weatherPickMode = false"
        @pick-point="startWeatherPick"
        @clear-point="clearWeatherPoint"
      />
      <Airspace3DPanel
        v-if="showAirspacePanel"
        class="absolute right-0 top-0 z-[1002] sm:right-full sm:mr-2"
        :position="airspacePosition"
        :center="mapCenter"
        :zones="uasZones"
        :altitude-agl="effectiveZoneAltitude"
        :loading="uasZonesLoading"
        :error="uasZonesError"
        :updated-label="uasZoneUpdatedLabel"
        :zoom-hint="uasZoneZoomHint"
        @close="showAirspacePanel = false"
        @refresh="loadUasZones(true)"
      />
      <MissionPlannerPanel
        v-if="showMissionPanel"
        class="absolute right-0 top-0 z-[1002] sm:right-full sm:mr-2"
        :points="routePoints"
        :altitude-agl="routeAltitudeAgl"
        :planning="planningMode"
        :has-drone-position="hasOwnPos"
        @close="showMissionPanel = false; planningMode = false"
        @update:altitude-agl="setRouteAltitude"
        @undo="routePoints = routePoints.slice(0, -1); renderPlanningRoute()"
        @clear="clearRoute"
        @fit="fitRoute"
        @use-position="addOwnPositionToRoute"
        @remove-point="removeRoutePoint"
        @export-gpx="exportRouteGpx"
      />
      <section
        v-if="measureMode || measurePoints.length"
        class="pointer-events-auto w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-lg border border-default bg-default/95 shadow-xl"
        aria-label="Distance measurement"
      >
        <header class="flex items-center justify-between gap-2 border-b border-default px-3 py-2">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-ruler" class="size-4 text-rose-400" aria-hidden="true" />
            <h2 class="text-sm font-semibold text-highlighted">
              Measure distance
            </h2>
          </div>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-x"
            aria-label="Close distance measurement"
            @click="clearMeasure"
          />
        </header>
        <div class="space-y-2 p-3 text-xs">
          <p class="text-[10px] leading-4 text-muted">
            {{ measureMode ? 'Click the map to add measurement points. Use the total to check VLOS or the distance from a zone boundary.' : 'Measurement finished. Reopen the ruler to start a new one.' }}
          </p>
          <div class="grid grid-cols-2 gap-2 rounded-lg border border-default bg-elevated/20 p-2 text-center">
            <div>
              <p class="text-[9px] uppercase text-muted">
                Total
              </p>
              <p class="font-mono text-sm text-highlighted">
                {{ formatDistance(measureTotalM) }}
              </p>
            </div>
            <div>
              <p class="text-[9px] uppercase text-muted">
                Bearing
              </p>
              <p class="font-mono text-sm text-highlighted">
                {{ measureBearing === null ? '—' : `${Math.round(measureBearing)}°` }}
              </p>
            </div>
          </div>
          <div class="flex flex-wrap gap-1">
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide-undo-2"
              :disabled="!measurePoints.length"
              @click="measurePoints = measurePoints.slice(0, -1); renderMeasure()"
            >
              Undo
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-trash-2"
              :disabled="!measurePoints.length"
              @click="measurePoints = []; renderMeasure()"
            >
              Clear
            </UButton>
            <UButton
              v-if="measureMode"
              size="xs"
              color="primary"
              variant="soft"
              icon="i-lucide-check"
              @click="measureMode = false"
            >
              Done
            </UButton>
          </div>
        </div>
      </section>

      <section
        v-if="weatherPickMode"
        class="pointer-events-auto w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-primary/40 bg-default/95 p-3 shadow-xl"
        aria-live="polite"
      >
        <div class="flex items-start gap-2">
          <UIcon name="i-lucide-crosshair" class="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <p class="text-xs font-semibold text-highlighted">
              Pick a weather point
            </p>
            <p class="mt-0.5 text-[10px] leading-4 text-muted">
              Click the map where you intend to fly. Weather, wind aloft, terrain and Sun data will move to that point.
            </p>
            <UButton
              class="mt-2"
              size="xs"
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="weatherPickMode = false"
            />
          </div>
        </div>
      </section>

      <section
        v-if="props.ownDroneEnabled && isRecordingTrails"
        class="pointer-events-auto w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-default bg-default/95 p-3 shadow-xl"
      >
        <p class="text-xs font-semibold text-primary">
          Recording visible drone routes
        </p>
        <UInput
          v-model="trailName"
          class="mt-2"
          size="sm"
          placeholder="Route name (optional)"
          aria-label="Route name"
        />
        <p v-if="trailSaveError" class="mt-2 text-xs text-warning" role="status">
          {{ trailSaveError }}
        </p>
      </section>
      <section
        v-if="props.ownDroneEnabled && showSavedTrails"
        class="pointer-events-auto w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-lg border border-default bg-default/95 shadow-xl"
      >
        <header class="flex items-center justify-between border-b border-default px-3 py-2">
          <h2 class="text-sm font-semibold text-highlighted">
            Saved routes
          </h2>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-x"
            aria-label="Close saved routes"
            @click="showSavedTrails = false"
          />
        </header>
        <ul class="max-h-56 divide-y divide-default overflow-y-auto">
          <li v-for="trail in savedTrails" :key="trail.id" class="flex items-center justify-between gap-2 px-3 py-2">
            <span class="min-w-0">
              <span class="block truncate text-xs font-medium text-highlighted">{{ trail.name }}</span>
              <span class="block text-[10px] text-muted">{{ new Date(trail.savedAt).toLocaleString('en-GB') }} · {{ trail.tracks.length }} tracks</span>
            </span>
            <div class="flex shrink-0">
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-lucide-download"
                :aria-label="`Export ${trail.name}`"
                @click="exportSavedTrail(trail)"
              />
              <UButton
                color="error"
                variant="ghost"
                size="xs"
                icon="i-lucide-trash-2"
                :aria-label="`Delete ${trail.name}`"
                @click="deleteSavedTrail(trail.id)"
              />
            </div>
          </li>
        </ul>
      </section>
      <p v-if="trailSaveError && !isRecordingTrails" class="pointer-events-auto max-w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-warning/40 bg-default/95 px-3 py-2 text-xs text-warning shadow-xl" role="status">
        {{ trailSaveError }}
      </p>
      <div
        v-if="(props.nearbyDrones?.length || 0) > 0"
        class="pointer-events-auto flex items-center gap-2 rounded-lg border border-default bg-default/90 px-2 py-1 text-[11px] text-muted shadow-md"
      >
        <span>{{ sortedFilteredNearby.length }} detections</span>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="showNearbyPanel ? 'Hide detections list' : 'Show detections list'"
          :icon="showNearbyPanel ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          @click="showNearbyPanel = !showNearbyPanel"
        />
      </div>

      <section
        v-if="showNearbyPanel && (props.nearbyDrones?.length || 0) > 0"
        class="pointer-events-auto w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-lg border border-default bg-default/95 shadow-xl"
      >
        <header class="flex items-center justify-between border-b border-default px-3 py-2">
          <h2 class="text-sm font-semibold text-highlighted">
            Remote ID detections
          </h2>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-x"
            aria-label="Close detections list"
            @click="showNearbyPanel = false"
          />
        </header>
        <div class="grid grid-cols-2 gap-2 border-b border-default p-3">
          <label class="sr-only" for="detection-filter">Filter detections</label>
          <select
            id="detection-filter"
            v-model="nearbyFilter"
            class="min-w-0 rounded-md border border-default bg-elevated px-2 py-1.5 text-xs text-highlighted"
          >
            <option value="all">
              All detections
            </option>
            <option value="live">
              Live only
            </option>
            <option value="unseen">
              Not marked seen
            </option>
          </select>
          <label class="sr-only" for="detection-sort">Sort detections</label>
          <select
            id="detection-sort"
            v-model="nearbySort"
            class="min-w-0 rounded-md border border-default bg-elevated px-2 py-1.5 text-xs text-highlighted"
          >
            <option value="last_seen">
              Latest first
            </option>
            <option value="rssi">
              Signal strength
            </option>
            <option value="distance">
              Distance
            </option>
          </select>
        </div>
        <ul class="max-h-64 divide-y divide-default overflow-y-auto">
          <li v-for="drone in sortedFilteredNearby" :key="nearbyKey(drone)">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-elevated"
              @click="selectDetection(drone)"
            >
              <span class="min-w-0">
                <span class="block truncate text-sm font-medium text-highlighted">
                  {{ drone.detection_detail || drone.aircraft_model_name || drone.aircraft_model || drone.uas_id || drone.serial_number || 'Remote ID detection' }}
                </span>
                <span class="mt-0.5 block truncate font-mono text-[11px] text-muted">
                  {{ drone.uas_id || drone.serial_number || drone.id || drone.last_seen || 'ID unavailable' }}
                </span>
                <span v-if="drone.uas_operator_id || drone.operator_id || drone.operator" class="block truncate text-[11px] text-muted">
                  Operator: {{ drone.uas_operator_id || drone.operator_id || drone.operator }}
                </span>
              </span>
              <span v-if="isLiveDrone(drone)" class="shrink-0 rounded bg-success/10 px-1.5 py-0.5 text-[10px] font-semibold text-success">
                LIVE
              </span>
            </button>
          </li>
          <li v-if="sortedFilteredNearby.length === 0" class="px-3 py-4 text-center text-xs text-muted">
            No detections match this filter.
          </li>
        </ul>
      </section>

      <section
        v-if="showUasZones && !showAirspacePanel && !showLayersPanel && !showWeatherPanel && !showMissionPanel"
        class="pointer-events-auto max-w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-default bg-default/95 p-3 shadow-xl"
        aria-label="UAS geographical zones"
      >
        <div class="flex items-start gap-2">
          <UIcon
            :name="uasZonesLoading ? 'i-lucide-loader-circle' : uasZonesError ? 'i-lucide-triangle-alert' : 'i-lucide-map-pinned'"
            class="mt-0.5 size-4 shrink-0"
            :class="uasZonesLoading ? 'animate-spin text-primary' : uasZonesError ? 'text-warning' : 'text-primary'"
          />
          <div class="min-w-0 flex-1">
            <p class="text-xs font-semibold text-highlighted" aria-live="polite">
              {{ uasZonesLoading ? 'Loading UAS zones…' : 'UAS geographical zones' }}
            </p>
            <div class="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
              <span class="rounded bg-error/10 px-1.5 py-0.5 font-semibold text-error">{{ uasZoneCounts.prohibited }} prohibited</span>
              <span class="rounded bg-warning/10 px-1.5 py-0.5 font-semibold text-warning">{{ uasZoneCounts.restricted }} authorisation</span>
              <span class="rounded bg-primary/10 px-1.5 py-0.5 font-semibold text-primary">{{ uasZoneCounts.info }} advisory</span>
            </div>
            <p v-if="uasZonesError" class="mt-1 break-words text-xs text-warning">
              {{ uasZonesError }}
            </p>
            <p v-else-if="uasZoneZoomHint" class="mt-1 text-xs text-muted">
              {{ uasZoneZoomHint }}
            </p>
            <p v-else-if="!uasZonesLoading && visibleUasZones.length === 0" class="mt-1 text-xs text-muted">
              No UAS zones found in this area at the selected altitude.
            </p>
            <p v-if="uasZonesTruncated" class="mt-1 text-[10px] text-warning">
              Too many zones in this area: zoom in to see the full detail.
            </p>

            <div class="mt-2">
              <p class="text-[10px] font-semibold uppercase tracking-wide text-muted">
                Altitude filter (AGL)
              </p>
              <div class="mt-1 flex flex-wrap gap-1">
                <UButton
                  v-for="band in UAS_ALTITUDE_BANDS"
                  :key="band"
                  :color="zoneAltitude === band ? 'primary' : 'neutral'"
                  :variant="zoneAltitude === band ? 'soft' : 'ghost'"
                  size="xs"
                  :aria-pressed="zoneAltitude === band"
                  @click="zoneAltitude = band"
                >
                  {{ band }} m
                </UButton>
              </div>
            </div>

            <div
              v-if="topZone"
              class="mt-2 rounded-md border px-2 py-1.5"
              :style="{ borderColor: zoneColor(topZone) }"
            >
              <p class="text-[11px] font-semibold" :style="{ color: zoneColor(topZone) }">
                At the current altitude you are in: {{ zoneTitle(topZone) }}
              </p>
              <p class="text-[10px] text-muted">
                {{ zoneSeverityLabel(topZone) }} · {{ formatZoneLimits(topZone) }}
              </p>
              <p v-if="ownZoneMatches.length > 1" class="mt-0.5 text-[10px] text-muted">
                +{{ ownZoneMatches.length - 1 }} more overlapping zones
              </p>
            </div>
            <p v-else-if="hasOwnPos && !uasZonesLoading && !uasZonesError" class="mt-2 text-[10px] text-success">
              No known UAS zone at the current altitude.
            </p>

            <p v-if="uasZoneUpdatedLabel" class="mt-1 text-[10px] text-muted">
              Updated at {{ uasZoneUpdatedLabel }}
            </p>

            <p class="mt-2 text-[10px] leading-4 text-muted">
              Indicative data from D-Flight/ENAC, AIP and NOTAM. It does not replace the official pre-flight check.
            </p>
            <div class="mt-2 flex flex-wrap gap-1">
              <UButton
                :to="DFLIGHT_URL"
                target="_blank"
                rel="noopener noreferrer"
                size="xs"
                color="primary"
                variant="soft"
                icon="i-lucide-external-link"
              >
                Check on D-Flight
              </UButton>
              <UButton
                v-if="hasLinkPosition"
                :to="droneSkyLink"
                target="_blank"
                rel="noopener noreferrer"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-map"
              >
                Open in DroneSkyCheck
              </UButton>
            </div>
          </div>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-x"
            aria-label="Hide UAS geographical zones"
            @click="toggleUasZones"
          />
        </div>
      </section>

      <p
        v-if="locateError"
        class="pointer-events-auto max-w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-warning/40 bg-default/95 px-3 py-2 text-xs text-warning shadow-xl"
        role="status"
      >
        {{ locateError }}
      </p>
    </div>

    <div
      v-if="selectedOwn && hasOwnPos"
      class="pointer-events-auto absolute bottom-0 left-0 right-0 z-[1001] w-full max-h-[65vh] overflow-y-auto rounded-t-xl border border-default bg-default/95 shadow-xl md:bottom-7 md:left-3 md:right-auto md:w-[min(380px,calc(100vw-1.5rem))] md:max-h-[70vh] md:rounded-lg"
    >
      <div class="flex items-center justify-between gap-2 border-b border-default px-3 py-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-plane" class="size-4 text-primary" />
          <p class="text-sm font-semibold text-highlighted">
            My Drone
          </p>
          <UBadge
            size="xs"
            variant="subtle"
            color="neutral"
            :label="String(ownInfo.standard || '--')"
          />
        </div>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-x"
          @click="selectedOwn = false"
        />
      </div>
      <div class="space-y-3 px-3 py-2 text-xs">
        <div>
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Transmitter and main data
          </p>
          <div class="grid grid-cols-2 gap-2">
            <div class="col-span-2">
              <p class="text-muted">
                Detection detail
              </p>
              <p class="font-semibold text-highlighted">
                {{ (status as Record<string, unknown>).detection_detail || `${(status as Record<string, unknown>).aircraft_manufacturer ?? (status as Record<string, unknown>).manufacturer ?? ''} ${(status as Record<string, unknown>).aircraft_model_name ?? (status as Record<string, unknown>).aircraft_model ?? (status as Record<string, unknown>).model ?? ''}`.trim() || '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Aircraft Manufacturer
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).aircraft_manufacturer ?? (status as Record<string, unknown>).manufacturer ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Aircraft Model Name
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).aircraft_model_name ?? (status as Record<string, unknown>).aircraft_model ?? (status as Record<string, unknown>).model ?? '--' }}
              </p>
            </div>
            <div class="col-span-2">
              <p class="text-muted">
                Serial Number (SN)
              </p>
              <p class="break-all font-mono text-highlighted">
                {{ (status as Record<string, unknown>).serial_number ?? (status as Record<string, unknown>).sn ?? (status as Record<string, unknown>).uas_id ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                UAS Operator ID
              </p>
              <p class="break-all font-mono text-highlighted">
                {{ (status as Record<string, unknown>).uas_operator_id ?? (status as Record<string, unknown>).operator_id ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Detected
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).detected_at ?? (status as Record<string, unknown>).detected_time ?? '--' }}
              </p>
            </div>
            <div class="col-span-2">
              <p class="text-muted">
                Label and Display Color
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).label_and_display_color ?? (status as Record<string, unknown>).label ?? (status as Record<string, unknown>).display_color ?? '—' }}
              </p>
            </div>
          </div>
        </div>

        <div class="border-t border-default pt-2">
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Flight statistics
          </p>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <p class="text-muted">
                Duration
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).duration ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Total distance
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).total_distance ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Max. height (ATO)
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).max_height_ato ?? ownInfo.alt }} m
              </p>
            </div>
            <div>
              <p class="text-muted">
                Max. speed
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).max_speed ?? ownInfo.speed }} m/s
              </p>
            </div>
            <div>
              <p class="text-muted">
                Max. UA-Operator distance
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).max_ua_operator_distance ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Max. UA-Sensor distance
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).max_ua_sensor_distance ?? '--' }}
              </p>
            </div>
          </div>
        </div>

        <div class="border-t border-default pt-2">
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Quick actions
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide-download"
              @click="exportStatusJson"
            >
              Export
            </UButton>
          </div>
        </div>

        <div class="border-t border-default pt-2">
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Detailed information
          </p>
          <div class="space-y-2">
            <div>
              <p class="text-muted">
                Serial Number
              </p>
              <p class="break-all font-mono text-highlighted">
                {{ (status as Record<string, unknown>).serial_number ?? (status as Record<string, unknown>).sn ?? (status as Record<string, unknown>).uas_id ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                UAS Operator ID
              </p>
              <p class="break-all font-mono text-highlighted">
                {{ (status as Record<string, unknown>).uas_operator_id ?? (status as Record<string, unknown>).operator_id ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Label and Display Color
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).label_and_display_color ?? (status as Record<string, unknown>).label ?? (status as Record<string, unknown>).display_color ?? '—' }}
              </p>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <p class="text-muted">
                  First Seen
                </p>
                <p class="font-mono text-highlighted">
                  {{ (status as Record<string, unknown>).first_seen ?? '--' }}
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Last Seen
                </p>
                <p class="font-mono text-highlighted">
                  {{ (status as Record<string, unknown>).last_seen ?? '--' }}
                </p>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <p class="text-muted">
                  Aircraft Manufacturer
                </p>
                <p class="font-mono text-highlighted">
                  {{ (status as Record<string, unknown>).aircraft_manufacturer ?? (status as Record<string, unknown>).manufacturer ?? '--' }}
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Aircraft Model Name
                </p>
                <p class="font-mono text-highlighted">
                  {{ (status as Record<string, unknown>).aircraft_model_name ?? (status as Record<string, unknown>).aircraft_model ?? (status as Record<string, unknown>).model ?? '--' }}
                </p>
              </div>
            </div>
            <div>
              <p class="text-muted">
                Information Source / Receivers (timeline)
              </p>
              <div class="space-y-1">
                <template v-if="ownSources.length > 0">
                  <div v-for="(src, idx) in ownSources" :key="idx" class="flex items-center justify-between gap-2 rounded border border-default/60 px-2 py-1">
                    <p class="break-all font-mono text-highlighted">
                      {{ typeof src === 'string' ? src : JSON.stringify(src) }}
                    </p>
                    <div class="flex items-center gap-1">
                      <span v-if="typeof src === 'string' && ((src as string).toLowerCase().includes('ble') || (src as string).toLowerCase().includes('beacon'))" class="text-[9px] px-1 rounded bg-cyan-500/20 text-cyan-300">BLE/Wi-Fi</span>
                      <span v-else-if="typeof src === 'string' && (src as string).toLowerCase().includes('nan')" class="text-[9px] px-1 rounded bg-violet-500/20 text-violet-300">Wi-Fi NAN</span>
                      <span v-else-if="typeof src === 'string' && (src as string).toLowerCase().includes('ads')" class="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300">ADS-B</span>
                      <span v-else class="text-[9px] px-1 rounded bg-slate-500/20 text-slate-300">Unknown</span>
                    </div>
                  </div>
                </template>
                <p v-else class="break-all font-mono text-highlighted">
                  {{ (status as Record<string, unknown>).information_source ?? (status as Record<string, unknown>).source ?? '--' }}
                </p>
              </div>
            </div>
            <div>
              <p class="text-muted">
                Transmission Technology
              </p>
              <p class="font-mono text-highlighted">
                {{ (status as Record<string, unknown>).transmission_technology ?? ownInfo.protocol ?? '--' }}
              </p>
            </div>
            <div class="col-span-2">
              <p class="text-muted">
                Position (lat, lon)
              </p>
              <p class="font-mono text-highlighted">
                {{ ownInfo.lat.toFixed(6) }}, {{ ownInfo.lng.toFixed(6) }}
              </p>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <p class="text-muted">
                  Altitude
                </p>
                <p class="font-mono text-highlighted">
                  {{ ownInfo.alt }} m (MSL: {{ ownInfo.altMsl }})
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Speed
                </p>
                <p class="font-mono text-highlighted">
                  {{ ownInfo.speed }} m/s · V/S {{ ownInfo.vSpeed }}
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Heading / Sats
                </p>
                <p class="font-mono text-highlighted">
                  {{ ownInfo.heading }}° / {{ ownInfo.sats }}
                </p>
              </div>
              <div>
                <p class="text-muted">
                  GPS Fix
                </p>
                <p class="font-mono text-highlighted">
                  {{ ownInfo.fix }} ({{ ownInfo.fixType }})
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Protocol / FW
                </p>
                <p class="truncate font-mono text-highlighted" :title="String(ownInfo.fw)">
                  {{ ownInfo.protocol }} · {{ ownInfo.fw }}
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Uptime / TX
                </p>
                <p class="font-mono text-highlighted">
                  {{ ownInfo.uptime }} · {{ ownInfo.txTotal }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="selectedDrone"
      class="pointer-events-auto absolute bottom-0 left-0 right-0 z-[1001] w-full max-h-[65vh] overflow-y-auto rounded-t-xl border border-default bg-default/95 shadow-xl md:bottom-7 md:left-3 md:right-auto md:w-[min(380px,calc(100vw-1.5rem))] md:max-h-[70vh] md:rounded-lg"
    >
      <div class="flex items-center justify-between gap-2 border-b border-default px-3 py-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-radio" class="size-4 text-warning" />
          <p class="text-sm font-semibold text-highlighted">
            Nearby Drone
          </p>
          <span v-if="isLiveDrone(selectedDrone)" class="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-300">LIVE</span>
          <span v-if="isSeen(selectedDrone)" class="text-[9px] px-1 rounded bg-slate-400/20 text-slate-300">SEEN</span>
        </div>
        <div class="flex items-center gap-1">
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-eye"
            :title="isSeen(selectedDrone) ? 'Mark unseen' : 'Mark seen'"
            @click="toggleSeen(selectedDrone)"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-x"
            @click="selectedDrone = null"
          />
        </div>
      </div>
      <div class="space-y-3 px-3 py-2 text-xs">
        <div>
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Main data
          </p>
          <div class="grid grid-cols-2 gap-2">
            <div class="col-span-2">
              <p class="text-muted">
                Detection detail
              </p>
              <p class="font-semibold text-highlighted">
                {{ selectedDrone.detection_detail || ((selectedDrone.aircraft_manufacturer ?? selectedDrone.manufacturer ?? '') + ' ' + (selectedDrone.aircraft_model_name ?? selectedDrone.aircraft_model ?? selectedDrone.model ?? '')).trim() || '--' }}
              </p>
            </div>
            <div class="col-span-2">
              <p class="text-muted">
                Serial Number
              </p>
              <p class="break-all font-mono text-highlighted">
                {{ selectedDrone.serial_number ?? selectedDrone.sn ?? selectedDrone.uas_id ?? selectedDrone.uav_id ?? selectedDrone.serial ?? selectedDrone.id ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Detected
              </p>
              <p class="font-mono text-highlighted">
                {{ selectedDrone.detected ?? selectedDrone.detected_at ?? selectedDrone.detected_time ?? selectedDrone.first_seen ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                UAS Operator ID
              </p>
              <p class="break-all font-mono text-highlighted">
                {{ selectedDrone.uas_operator_id ?? selectedDrone.operator_id ?? selectedDrone.operator ?? '--' }}
              </p>
            </div>
          </div>
        </div>

        <div class="border-t border-default pt-2">
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Flight statistics
          </p>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <p class="text-muted">
                Duration / Takeoff
              </p>
              <p class="font-mono text-highlighted">
                {{ selectedDrone.duration ?? selectedDrone.flight_duration ?? '--' }}{{ selectedDrone.takeoff_time ? ' · ' + selectedDrone.takeoff_time : (selectedDrone.time_of_day ? ' · ' + selectedDrone.time_of_day : '') }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Total distance
              </p>
              <p class="font-mono text-highlighted">
                {{ selectedDrone.total_distance ?? selectedDrone.distance_total ?? '--' }}{{ typeof (selectedDrone.total_distance ?? selectedDrone.distance_total) === 'number' ? ' m' : '' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Max. height (ATO)
              </p>
              <p class="font-mono text-highlighted">
                {{ selectedDrone.max_height_ato ?? selectedDrone.height_ato ?? selectedDrone.max_height ?? '--' }}{{ typeof (selectedDrone.max_height_ato ?? selectedDrone.height_ato ?? selectedDrone.max_height) === 'number' ? ' m' : '' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Max. speed / Distance
              </p>
              <p class="font-mono text-highlighted">
                {{ selectedDrone.max_speed ?? selectedDrone.speed ?? '--' }}{{ typeof (selectedDrone.max_speed ?? selectedDrone.speed) === 'number' ? ' m/s' : '' }}{{ selectedDrone.total_distance ?? selectedDrone.distance_total ? ' · ' + (selectedDrone.total_distance ?? selectedDrone.distance_total) + (typeof (selectedDrone.total_distance ?? selectedDrone.distance_total) === 'number' ? ' m' : '') : '' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Max. UA-Operator distance
              </p>
              <p class="font-mono text-highlighted">
                {{ selectedDrone.max_ua_operator_dist ?? selectedDrone.max_ua_operator_distance ?? selectedDrone.ua_operator_distance ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                Max. UA-Sensor distance
              </p>
              <p class="font-mono text-highlighted">
                {{ selectedDrone.max_ua_sensor_dist ?? selectedDrone.max_ua_sensor_distance ?? selectedDrone.ua_sensor_distance ?? '--' }}
              </p>
            </div>
          </div>
        </div>

        <div class="border-t border-default pt-2">
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Quick actions
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide-download"
              @click="exportSelectedJson"
            >
              Export detection
            </UButton>
          </div>
        </div>

        <div class="border-t border-default pt-2">
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Detailed information
          </p>
          <div class="space-y-2">
            <div>
              <p class="text-muted">
                Serial Number
              </p>
              <p class="break-all font-mono text-highlighted">
                {{ selectedDrone.serial_number ?? selectedDrone.sn ?? selectedDrone.uas_id ?? selectedDrone.uav_id ?? selectedDrone.serial ?? selectedDrone.id ?? '--' }}
              </p>
            </div>
            <div>
              <p class="text-muted">
                UAS Operator ID
              </p>
              <p class="break-all font-mono text-highlighted">
                {{ selectedDrone.uas_operator_id ?? selectedDrone.operator_id ?? selectedDrone.operator ?? '--' }}
              </p>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div>
                <p class="text-muted">
                  First Seen
                </p>
                <p class="font-mono text-highlighted">
                  {{ selectedDrone.first_seen ?? selectedDrone.detected_at ?? selectedDrone.detected_time ?? '--' }}
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Last Seen
                </p>
                <div class="flex items-center gap-1.5">
                  <UBadge
                    v-if="isLiveDrone(selectedDrone)"
                    color="success"
                    variant="soft"
                    size="xs"
                  >
                    LIVE
                  </UBadge>
                  <p class="font-mono text-highlighted">
                    {{ selectedDrone.last_seen ?? '--' }}
                  </p>
                </div>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <p class="text-muted">
                  Aircraft Manufacturer
                </p>
                <p class="font-mono text-highlighted">
                  {{ selectedDrone.aircraft_manufacturer ?? selectedDrone.manufacturer ?? '--' }}
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Aircraft Model Name
                </p>
                <p class="font-mono text-highlighted">
                  {{ selectedDrone.aircraft_model_name ?? selectedDrone.aircraft_model ?? selectedDrone.model ?? '--' }}
                </p>
              </div>
            </div>
            <div>
              <p class="text-muted">
                Information Source / Receivers (timeline)
              </p>
              <div class="space-y-1">
                <template v-if="Array.isArray(selectedDrone.sources) && selectedDrone.sources.length > 0">
                  <div
                    v-for="(src, idx) in selectedDrone.sources"
                    :key="idx"
                    class="flex items-center justify-between gap-2 rounded border border-default/60 px-2 py-1"
                  >
                    <p class="break-all font-mono text-highlighted">
                      <template v-if="typeof src === 'string'">
                        {{ src }}
                      </template>
                      <template v-else-if="src && typeof src === 'object'">
                        {{ (src as Record<string, unknown>).id ?? (src as Record<string, unknown>).name ?? (src as Record<string, unknown>).source ?? JSON.stringify(src) }}
                      </template>
                      <template v-else>
                        --
                      </template>
                    </p>
                    <div class="flex items-center gap-1">
                      <span v-if="typeof src === 'string' && ((src as string).toLowerCase().includes('ble') || (src as string).toLowerCase().includes('beacon'))" class="text-[9px] px-1 rounded bg-cyan-500/20 text-cyan-300">BLE/Wi-Fi</span>
                      <span v-else-if="typeof src === 'string' && (src as string).toLowerCase().includes('nan')" class="text-[9px] px-1 rounded bg-violet-500/20 text-violet-300">Wi-Fi NAN</span>
                      <span v-else-if="typeof src === 'string' && (src as string).toLowerCase().includes('ads')" class="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300">ADS-B</span>
                      <span v-else class="text-[9px] px-1 rounded bg-slate-500/20 text-slate-300">Unknown</span>
                    </div>
                  </div>
                </template>
                <p v-else-if="typeof selectedDrone.information_source === 'string'" class="break-all font-mono text-highlighted">
                  {{ selectedDrone.information_source }}
                </p>
                <p v-else class="break-all font-mono text-highlighted">
                  {{ selectedDrone.source ?? '--' }}
                </p>
              </div>
            </div>
            <div>
              <p class="text-muted">
                Transmission Technology
              </p>
              <p class="font-mono text-highlighted">
                {{ selectedDrone.transmission_technology ?? selectedDrone.protocol ?? selectedDrone.tech ?? '--' }}
              </p>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <p class="text-muted">
                  Position
                </p>
                <p class="font-mono text-highlighted">
                  {{ Number((selectedDrone.lat as unknown) ?? (selectedDrone as Record<string, unknown>).latitude).toFixed(5) }}, {{ Number((selectedDrone.lng as unknown) ?? (selectedDrone.lon as unknown) ?? (selectedDrone as Record<string, unknown>).longitude).toFixed(5) }}
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Alt / Speed
                </p>
                <p class="font-mono text-highlighted">
                  {{ selectedDrone.altitude ?? selectedDrone.alt ?? '--' }} m / {{ selectedDrone.speed ?? '--' }} m/s
                </p>
              </div>
              <div>
                <p class="text-muted">
                  Heading
                </p>
                <p class="font-mono text-highlighted">
                  {{ selectedDrone.heading ?? '--' }}°
                </p>
              </div>
              <div>
                <p class="text-muted">
                  RSSI / Last seen
                </p>
                <p class="font-mono text-highlighted">
                  {{ selectedDrone.rssi ?? '--' }} / {{ selectedDrone.last_seen ?? '--' }}
                </p>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 pt-1">
              <UButton
                size="xs"
                color="neutral"
                variant="soft"
                icon="i-lucide-download"
                @click="exportSelectedJson"
              >
                Export JSON
              </UButton>
              <UButton
                size="xs"
                :color="isSeen(selectedDrone) ? 'success' : 'neutral'"
                :variant="isSeen(selectedDrone) ? 'soft' : 'ghost'"
                :icon="isSeen(selectedDrone) ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                @click="toggleSeen(selectedDrone)"
              >
                {{ isSeen(selectedDrone) ? 'Mark unseen' : 'Mark seen' }}
              </UButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
[data-drone-map] .leaflet-container {
  width: 100%;
  height: 100%;
  font: inherit;
  background: #06090d;
}

[data-drone-map].cursor-crosshair .leaflet-container {
  cursor: crosshair;
}

/* While a click-to-place mode is active, let clicks fall through vector and
   marker layers so the map handler always receives them. Leaflet re-enables
   pointer-events on interactive paths, so the descendants need !important. */
[data-drone-map].cursor-crosshair .leaflet-overlay-pane,
[data-drone-map].cursor-crosshair .leaflet-overlay-pane svg,
[data-drone-map].cursor-crosshair .leaflet-overlay-pane svg path,
[data-drone-map].cursor-crosshair .leaflet-marker-pane,
[data-drone-map].cursor-crosshair .leaflet-marker-pane > *,
[data-drone-map].cursor-crosshair .leaflet-popup-pane,
[data-drone-map].cursor-crosshair .leaflet-tooltip-pane {
  pointer-events: none !important;
}

.cd-waypoint-icon,
.cd-weather-point-icon {
  border: none;
  background: transparent;
}

.cd-waypoint-icon span {
  display: flex;
  width: 20px;
  height: 20px;
  align-items: center;
  justify-content: center;
  border: 2px solid rgb(255 255 255 / 80%);
  border-radius: 9999px;
  color: #0b1220;
  font-family: ui-monospace, monospace;
  font-size: 10px;
  font-weight: 700;
  box-shadow: 0 1px 5px rgb(0 0 0 / 60%);
}

.cd-map-weather-pin {
  display: block;
  width: 18px;
  height: 18px;
  border: 3px solid #fff;
  border-radius: 50% 50% 50% 0;
  background: #0ea5e9;
  box-shadow: 0 2px 8px rgb(0 0 0 / 65%);
  transform: rotate(-45deg);
}

[data-drone-map] .leaflet-tile-pane {
  filter: none;
}

[data-drone-map] .leaflet-attribution-flag {
  display: none !important;
}

.cd-map-nearby {
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  background: radial-gradient(circle, #f59e0b, #d97706);
  border: 2px solid #fcd34d;
  box-shadow: 0 0 0 3px rgb(245 158 11 / 25%), 0 1px 6px rgb(0 0 0 / 60%);
  cursor: pointer;
}

.cd-map-osm-point {
  display: block;
  width: 10px;
  height: 10px;
  border: 2px solid #fff;
  border-radius: 9999px;
}

.cd-map-adsb {
  display: flex;
  width: 18px;
  height: 18px;
  align-items: center;
  justify-content: center;
  color: #38bdf8;
  filter: drop-shadow(0 1px 2px rgb(0 0 0 / 70%));
  cursor: pointer;
}

.cd-map-adsb span {
  width: 0;
  height: 0;
  border-right: 5px solid transparent;
  border-bottom: 13px solid currentColor;
  border-left: 5px solid transparent;
}

.cd-map-own {
  width: 22px;
  height: 22px;
  border: 3px solid #dbeafe;
  border-radius: 9999px;
  background: #2563eb;
  box-shadow: 0 0 0 5px rgb(37 99 235 / 30%), 0 1px 8px rgb(0 0 0 / 70%);
}

.cd-map-takeoff {
  position: relative;
  width: 24px;
  height: 24px;
  border: 2px solid #fff;
  border-radius: 50% 50% 50% 0;
  background: #16a34a;
  box-shadow: 0 2px 8px rgb(0 0 0 / 60%);
  transform: rotate(-45deg);
}

.cd-map-takeoff::after {
  position: absolute;
  top: 6px;
  left: 6px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #fff;
  content: '';
}

[data-drone-map] .leaflet-popup-content-wrapper {
  border-radius: 0.375rem;
  border: 1px solid #1a242f;
  background: #0d1219;
  color: #e8ecf6;
}

[data-drone-map] .leaflet-popup-tip {
  background: #0d1219;
}

[data-drone-map] .leaflet-popup-content {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
}

[data-drone-map] .leaflet-control-attribution {
  background: rgb(6 9 13 / 75%);
  color: #9aa3b5;
  font-size: 10px;
}

[data-drone-map] .leaflet-control-attribution a {
  color: #7dd3fc;
}

.cd-cardiv {
  background: transparent;
  border: none;
}

.cd-map-drone {
  position: relative;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 30%, #93c5fd 0%, #2563eb 55%, #1e40af 100%);
  border: 2px solid #dbeafe;
  box-shadow: 0 0 0 4px rgb(37 99 235 / 28%), 0 4px 12px rgb(15 23 42 / 70%);
  transition: transform 0.3s ease;
}

.cd-map-drone::before {
  content: '';
  position: absolute;
  left: 50%;
  top: -14px;
  width: 2px;
  height: 10px;
  margin-left: -1px;
  background: linear-gradient(180deg, #bfdbfe 0%, #2563eb 100%);
  border-radius: 2px;
}

.cd-map-drone::after {
  content: '';
  position: absolute;
  left: 50%;
  top: -18px;
  width: 0;
  height: 0;
  margin-left: -5px;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-bottom: 10px solid #bfdbfe;
  filter: drop-shadow(0 -1px 2px rgb(37 99 235 / 40%));
}

.cd-map-home {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 30%, #86efac 0%, #22c55e 55%, #15803d 100%);
  color: #f0fdf4;
  border: 2px solid #dcfce7;
  box-shadow: 0 0 0 4px rgb(34 197 94 / 24%), 0 4px 12px rgb(15 23 42 / 65%);
}

[data-drone-map] .leaflet-control-zoom {
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 18%) !important;
  border-radius: 0.75rem;
  background: rgb(8 10 14 / 94%);
  box-shadow: 0 4px 14px rgb(0 0 0 / 35%);
  display: flex;
  flex-direction: column;
  backdrop-filter: blur(10px);
}

[data-drone-map] .leaflet-container .leaflet-control-zoom.leaflet-bar a {
  box-sizing: border-box;
  display: flex;
  width: 38px;
  height: 38px;
  align-items: center;
  justify-content: center;
  border: 0 !important;
  border-radius: 0;
  background: transparent;
  color: #fff;
  font-size: 20px;
  font-weight: 400;
  line-height: 1;
  box-shadow: none;
  transition: background-color 120ms ease;
}

[data-drone-map] .leaflet-container .leaflet-control-zoom.leaflet-bar .leaflet-control-zoom-in {
  border-bottom: 1px solid rgb(255 255 255 / 14%);
}

[data-drone-map] .leaflet-container .leaflet-control-zoom.leaflet-bar a:hover,
[data-drone-map] .leaflet-container .leaflet-control-zoom.leaflet-bar a:focus-visible {
  background: rgb(255 255 255 / 12%);
  color: #fff;
}

[data-drone-map][data-mode='3d'] .leaflet-control-attribution,
[data-drone-map][data-mode='3d'] .leaflet-control-scale {
  display: none;
}

[data-drone-map] .leaflet-control-scale {
  border: 0;
  background: transparent;
  padding: 0;
  color: #fff;
  font-size: 11px;
}

[data-drone-map] .leaflet-control-scale-line {
  min-width: 70px;
  border: 1px solid rgb(255 255 255 / 75%);
  border-radius: 0.5rem;
  background: rgb(8 10 14 / 94%);
  padding: 4px 7px;
  color: #fff;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
  text-align: center;
  text-shadow: none;
  box-shadow: 0 4px 14px rgb(0 0 0 / 35%);
  backdrop-filter: blur(10px);
}

[data-drone-map] .leaflet-container .leaflet-control-attribution {
  border: 1px solid rgb(255 255 255 / 14%);
  border-radius: 0.5rem 0 0 0;
  background: rgb(8 10 14 / 85%);
  padding: 2px 7px;
  color: rgb(255 255 255 / 70%);
  text-shadow: none;
  backdrop-filter: blur(8px);
}

[data-drone-map] .leaflet-container .leaflet-control-attribution a {
  color: rgb(255 255 255 / 85%);
}
</style>
