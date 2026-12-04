<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type * as T from 'three'
import { assetUrl } from '~/config/app'

const container = ref<HTMLElement | null>(null)
let cleanup: (() => void) | undefined
let disposed = false

// ─── Config ─────────────────────────────────────────────────────────────────
const BOARD = 3.5 // 35 mm → 3.5 unit (1 unit = 10 mm)
const TOP = 0.1 // quota della faccia superiore del PCB
const PCB_Y = -0.15
const BASE_TILT = 0.35

const COLORS = { beacon: 0x38bdf8, nan: 0x2dd4bf, bt: 0xa78bfa }
const BEACON_PERIOD = 2.4
const BT_PERIOD = 3.4

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
const modes = [
  { label: 'Wi-Fi Beacon', color: hex(COLORS.beacon) },
  { label: 'Wi-Fi NAN', color: hex(COLORS.nan) },
  { label: 'Bluetooth', color: hex(COLORS.bt) }
]

type Part = [x: number, z: number, rot: number]
type Pt = [number, number]

onMounted(async () => {
  const el = container.value
  if (!el) return

  const [THREE, { RoomEnvironment }, { RoundedBoxGeometry }] = await Promise.all([
    import('three'),
    import('three/examples/jsm/environments/RoomEnvironment.js'),
    import('three/examples/jsm/geometries/RoundedBoxGeometry.js')
  ])
  if (disposed) return

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // ─── Scene / camera / renderer ────────────────────────────────────────────
  const scene = new THREE.Scene()
  const width = el.clientWidth || 600
  const height = el.clientHeight || 360

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100)
  const camBase = new THREE.Vector3(0, 4.8, 8.2)
  const lookTarget = new THREE.Vector3(0, 0.4, 0)
  const fitCamera = (w: number, h: number) => {
    const aspect = w / h
    const fit = Math.max(1, 0.9 / aspect) // allontana la camera su contenitori stretti
    camera.position.copy(camBase).multiplyScalar(fit)
    camera.aspect = aspect
    camera.lookAt(lookTarget)
    camera.updateProjectionMatrix()
  }
  fitCamera(width, height)

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(width, height)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.domElement.style.display = 'block'
  el.appendChild(renderer.domElement)
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  // ─── 1. Environment map procedurale (riflessi) ────────────────────────────
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const envRT = pmrem.fromScene(room, 0.04)
  scene.environment = envRT.texture
  Object.assign(scene, { environmentIntensity: 0.65 }) // three >= r163
  room.dispose()
  pmrem.dispose()

  // ─── Luci + ombre ─────────────────────────────────────────────────────────
  scene.add(new THREE.AmbientLight(0xffffff, 0.25))
  const key = new THREE.DirectionalLight(0xffffff, 1.5)
  key.position.set(4, 8, 6)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 22 })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  key.shadow.radius = 3
  scene.add(key)
  const fill = new THREE.DirectionalLight(0x8fd3ff, 0.3)
  fill.position.set(-5, 2, -4)
  scene.add(fill)

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.28 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -1.7
  ground.receiveShadow = true
  scene.add(ground)

  // ─── Materiali condivisi ──────────────────────────────────────────────────
  const maskMat = new THREE.MeshPhysicalMaterial({
    color: 0x121212, roughness: 0.55, metalness: 0.15, clearcoat: 0.25, clearcoatRoughness: 0.4
  })
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 1, roughness: 0.22, side: THREE.DoubleSide })
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0xc8a63a, metalness: 1, roughness: 0.3, side: THREE.DoubleSide })
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 1, roughness: 0.32 })
  const tinMat = new THREE.MeshStandardMaterial({ color: 0xbfc3c9, metalness: 1, roughness: 0.35 })
  const plasticMat = new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.55, metalness: 0.05 })
  const modMaskMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.6, metalness: 0.1 })
  const resMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.05 })
  const capMat = new THREE.MeshStandardMaterial({ color: 0xa98a5a, roughness: 0.7, metalness: 0.05 })
  const tantMat = new THREE.MeshStandardMaterial({ color: 0xc8861f, roughness: 0.55, metalness: 0.05 })
  const tantStripeMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 })
  const pwrLedMat = new THREE.MeshStandardMaterial({
    color: 0x14532d, emissive: 0x22ff88, emissiveIntensity: 1.3, roughness: 0.3
  })
  const txLedMat = new THREE.MeshStandardMaterial({
    color: 0x0c3a5c, emissive: COLORS.beacon, emissiveIntensity: 0.3, roughness: 0.3
  })

  // ─── Helpers ──────────────────────────────────────────────────────────────
  const pcb = new THREE.Group()

  const add = (
    geo: T.BufferGeometry, material: T.Material,
    x: number, y: number, z: number, parent: T.Object3D = pcb
  ) => {
    const m = new THREE.Mesh(geo, material)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
    return m
  }
  const box = (w: number, h: number, d: number, material: T.Material, x: number, z: number, lift = 0) =>
    add(new THREE.BoxGeometry(w, h, d), material, x, TOP + lift + h / 2, z)

  const makeCanvas = (w: number, h: number) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }
  const canvasTex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = maxAniso
    return t
  }
  const decal = (material: T.Material, w: number, d: number, x: number, y: number, z: number, order: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material)
    m.rotation.x = -Math.PI / 2
    m.position.set(x, y, z)
    m.renderOrder = order
    pcb.add(m)
    return m
  }

  // ─── PCB (come prima) ─────────────────────────────────────────────────────
  const w = BOARD, h = BOARD, r = 0.28
  const shape = new THREE.Shape()
  shape.moveTo(-w / 2 + r, -h / 2)
  shape.lineTo(w / 2 - r, -h / 2)
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r)
  shape.lineTo(w / 2, h / 2 - r)
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2)
  shape.lineTo(-w / 2 + r, h / 2)
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r)
  shape.lineTo(-w / 2, -h / 2 + r)
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2)

  const viaPositions: Pt[] = [
    [-w / 2 + 0.32, -h / 2 + 0.32], [w / 2 - 0.32, -h / 2 + 0.32],
    [w / 2 - 0.32, h / 2 - 0.32], [-w / 2 + 0.32, h / 2 - 0.32]
  ]
  for (const [x, z] of viaPositions) {
    const holePath = new THREE.Path()
    holePath.absellipse(x, z, 0.085, 0.085, 0, Math.PI * 2, true)
    shape.holes.push(holePath)
  }

  const bodyGeom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3, curveSegments: 24
  })
  bodyGeom.center()
  const body = new THREE.Mesh(bodyGeom, maskMat)
  body.rotation.x = -Math.PI / 2
  body.castShadow = true
  body.receiveShadow = true
  pcb.add(body)

  for (const [x, z] of viaPositions) {
    for (const s of [1, -1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 16, 32), goldMat)
      ring.rotation.x = Math.PI / 2
      ring.position.set(x, s * 0.095, z)
      pcb.add(ring)
    }
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.2, 24, 1, true), barrelMat)
    barrel.position.set(x, 0, z)
    pcb.add(barrel)
  }

  // ─── Inventario componenti (coordinate mondo: x destra, z verso il viewer) ─
  const HALF_PI = Math.PI / 2
  const resistors: Part[] = [
    [-0.25, 1.12, HALF_PI], [-0.25, 1.30, HALF_PI], // CC1 / CC2 USB-C
    [-0.55, 0.12, HALF_PI], [-0.38, 0.12, HALF_PI], // serie LED
    [-0.12, -0.30, HALF_PI], [-0.12, -0.10, HALF_PI], [-0.12, 0.10, HALF_PI], [-0.12, 0.30, HALF_PI], // pull-up
    [-0.2, -1.30, HALF_PI], [-1.2, -1.52, HALF_PI] // rete di adattamento RF
  ]
  const ceramicCaps: Part[] = [
    [-1.45, 0.55, HALF_PI], [-1.45, 0.75, HALF_PI], [-1.0, 0.45, 0], [-0.88, 0.45, 0]
  ]
  const tants: Part[] = [[-1.2, 0.72, 0], [-0.22, 0.72, 0]]
  const ldo = { x: -0.7, z: 0.72 }
  const leds = [
    { x: -0.55, z: 0.3, mat: pwrLedMat },
    { x: -0.38, z: 0.3, mat: txLedMat }
  ]
  const usbc = { x: -0.8, z: 1.47 }
  const header = { x0: 0, z: 1.45, pitch: 0.254, n: 5 }
  const mod = { x: 0.82, z: -0.15, w: 1.5, d: 2.0 }
  const sma = [
    { x: -1.2, length: 1.3, tilt: 0.16, band: COLORS.beacon },
    { x: -0.2, length: 1.0, tilt: -0.1, band: COLORS.bt }
  ]

  // ─── Rame (piste / pad / via) ─────────────────────────────────────────────
  const S = 1536
  const K = S / BOARD
  const cx = (x: number) => (x + BOARD / 2) * K
  const cz = (z: number) => (z + BOARD / 2) * K
  const COPPER = '#c9a43a'

  const copperCanvas = makeCanvas(S, S)
  const g = copperCanvas.getContext('2d')
  if (g) {
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.strokeStyle = COPPER
    g.fillStyle = COPPER

    const trace = (wd: number, pts: Pt[]) => {
      g.lineWidth = wd * K
      g.beginPath()
      pts.forEach(([x, z], i) => (i ? g.lineTo(cx(x), cz(z)) : g.moveTo(cx(x), cz(z))))
      g.stroke()
    }
    const pad = (x: number, z: number, pw: number, ph: number) =>
      g.fillRect(cx(x - pw / 2), cz(z - ph / 2), pw * K, ph * K)
    const via = (x: number, z: number, rad = 0.035, hole = 0.014) => {
      g.beginPath()
      g.arc(cx(x), cz(z), rad * K, 0, Math.PI * 2)
      g.fill()
      g.save()
      g.globalCompositeOperation = 'destination-out'
      g.beginPath()
      g.arc(cx(x), cz(z), hole * K, 0, Math.PI * 2)
      g.fill()
      g.restore()
    }
    const padPair = (x: number, z: number, rot: number, off = 0.07, len = 0.075, wid = 0.1) => {
      for (const s of [-1, 1]) {
        if (rot === 0) pad(x + s * off, z, len, wid)
        else pad(x, z + s * off, wid, len)
      }
    }

    // Piste
    trace(0.07, [[-0.5, 1.11], [-0.5, 1.07], [-1.2, 1.07], [-1.2, 0.72]]) // VBUS
    trace(0.07, [[-0.47, 1.07], [-0.47, 0.95]])
    trace(0.07, [[-0.7, 0.5], [-0.7, 0.47], [-0.22, 0.47], [-0.22, 0.95], [0.2, 0.95], [0.2, 0.88]]) // 3V3
    for (let i = 0; i < header.n; i++) {
      const xp = 0.32 + 0.12 * i
      const xpin = header.x0 + header.pitch * i
      const zmid = 1.05 + 0.05 * i
      trace(0.045, [[xp, 0.88], [xp, zmid], [xpin, zmid], [xpin, header.z]])
    }
    // RF 50 Ω verso i due connettori SMA
    trace(0.09, [[0.07, -0.57], [-0.2, -0.57], [-0.2, -1.65]]) // ANT2 · Bluetooth
    trace(0.09, [[0.07, -0.45], [-0.33, -0.45], [-0.33, -1.42], [-1.2, -1.42], [-1.2, -1.65]]) // ANT1 · Wi-Fi
    // pull-up → pad del modulo
    for (const [zr, zp] of [[-0.3, -0.33], [-0.1, -0.09], [0.1, 0.15], [0.3, 0.27]] as const) {
      trace(0.04, [[0.0, zp], [-0.12, zp], [-0.12, zr]])
    }
    trace(0.04, [[-0.55, 0.3], [-0.55, 0.12]])
    trace(0.04, [[-0.38, 0.3], [-0.38, 0.12]])

    // Pad castellati del modulo (sinistra, destra, sotto)
    for (let j = 0; j < 11; j++) {
      const z = -0.45 + 0.12 * j
      pad(mod.x - mod.w / 2 + 0.0, z, 0.14, 0.07)
      pad(mod.x + mod.w / 2, z, 0.14, 0.07)
    }
    for (let k = 0; k < 10; k++) pad(0.2 + 0.12 * k, mod.z + mod.d / 2, 0.07, 0.14)

    // Pad dei componenti
    for (const [x, z, rot] of [...resistors, ...ceramicCaps]) padPair(x, z, rot)
    for (const [x, z, rot] of tants) padPair(x, z, rot, 0.11, 0.09, 0.16)
    for (const l of leds) padPair(l.x, l.z, HALF_PI)
    for (const dx of [-0.23, 0, 0.23]) pad(ldo.x + dx, ldo.z + 0.2, 0.09, 0.16)
    pad(ldo.x, ldo.z - 0.225, 0.38, 0.16)
    for (let i = 0; i < header.n; i++) via(header.x0 + header.pitch * i, header.z, 0.075, 0.032)

    // Via di stitching GND lungo le linee RF
    for (const z of [-1.45, -1.25, -1.05, -0.85, -0.65]) via(-0.08, z)
    for (const x of [-1.0, -0.75, -0.5]) via(x, -1.57)
  }
  const copperTex = canvasTex(copperCanvas)
  const copperMat = new THREE.MeshStandardMaterial({
    map: copperTex, transparent: true, metalness: 0.9, roughness: 0.35,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  })
  const copperPlane = decal(copperMat, BOARD, BOARD, 0, TOP + 0.002, 0, 1)
  copperPlane.receiveShadow = true

  // ─── Serigrafia (logo, scritte) ───────────────────────────────────────────
  const silkCanvas = makeCanvas(S, S)
  const sg = silkCanvas.getContext('2d')
  if (sg) {
    sg.fillStyle = '#ffffff'
    sg.textBaseline = 'middle'
    const label = (
      s: string, x: number, z: number, size: number,
      o: { align?: CanvasTextAlign, weight?: number, alpha?: number } = {}
    ) => {
      sg.globalAlpha = o.alpha ?? 0.92
      sg.textAlign = o.align ?? 'center'
      sg.font = `${o.weight ?? 600} ${size * K}px Inter, system-ui, sans-serif`
      sg.fillText(s, cx(x), cz(z))
      sg.globalAlpha = 1
    }
    Object.assign(sg, { letterSpacing: '6px' })
    label('OMNIRID', -0.9, -0.22, 0.26, { weight: 800 })
    Object.assign(sg, { letterSpacing: '1px' })
    label('ASTM F3411 Remote ID', -0.9, -0.02, 0.062, { alpha: 0.8 })
    label('ANT1 Wi-Fi', -1.12, -1.62, 0.055, { align: 'left' })
    label('ANT2 BT', -0.12, -1.62, 0.055, { align: 'left' })
    label('PWR', -0.65, 0.3, 0.05, { align: 'right' })
    label('TX', -0.3, 0.3, 0.05, { align: 'left' })
    ;['GND', 'TX', 'RX', 'IO0', '3V3'].forEach((s, i) =>
      label(s, header.x0 + header.pitch * i, header.z + 0.19, 0.05)
    )
    label('REV 1.0', 1.28, 1.66, 0.05, { alpha: 0.8 })
  }
  const silkTex = canvasTex(silkCanvas)
  const silkMat = new THREE.MeshBasicMaterial({
    map: silkTex, transparent: true, opacity: 0.92, toneMapped: false,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
  })
  decal(silkMat, BOARD, BOARD, 0, TOP + 0.004, 0, 2)

  // Logo bianco (caricato in modo asincrono, disegnato sulla serigrafia)
  const logoImg = new Image()
  logoImg.onload = () => {
    if (disposed || !sg) return
    const tmp = makeCanvas(512, 512)
    const t = tmp.getContext('2d')
    if (!t) return
    t.drawImage(logoImg, 0, 0, 512, 512)
    t.globalCompositeOperation = 'source-in'
    t.fillStyle = '#ffffff'
    t.fillRect(0, 0, 512, 512)
    const L = 0.95 * K
    sg.drawImage(tmp, cx(-0.9) - L / 2, cz(-0.8) - L / 2, L, L)
    silkTex.needsUpdate = true
  }
  logoImg.src = assetUrl('images/logo.svg')

  // ─── Modulo ESP32 ─────────────────────────────────────────────────────────
  const modPcbTop = TOP + 0.012 + 0.08
  add(new THREE.BoxGeometry(mod.w, 0.08, mod.d), modMaskMat, mod.x, TOP + 0.012 + 0.04, mod.z)

  // Schermo metallico (RF can)
  const canW = 1.46, canH = 0.22, canD = 1.44, canZ = 0.1
  const canMat = new THREE.MeshStandardMaterial({ color: 0xd5d8dc, metalness: 1, roughness: 0.32 })
  add(new RoundedBoxGeometry(canW, canH, canD, 3, 0.02), canMat, mod.x, modPcbTop + canH / 2, canZ)

  // Marcatura laser sullo schermo
  const canTxtC = makeCanvas(1100, 700)
  const ct = canTxtC.getContext('2d')
  if (ct) {
    ct.fillStyle = '#3a3f46'
    ct.textAlign = 'center'
    ct.textBaseline = 'middle'
    ct.font = '800 200px Inter, system-ui, sans-serif'
    ct.fillText('ESP32', 550, 250)
    ct.font = '500 80px Inter, system-ui, sans-serif'
    ct.fillText('Wi-Fi + BT', 550, 430)
    ct.font = '500 52px Inter, system-ui, sans-serif'
    ct.fillText('2.4 GHz', 550, 540)
  }
  const canTxtMat = new THREE.MeshBasicMaterial({
    map: canvasTex(canTxtC), transparent: true, opacity: 0.55,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
  })
  decal(canTxtMat, 1.1, 0.7, mod.x, modPcbTop + canH + 0.002, canZ, 2)

  // Antenna a meandro sul PCB del modulo
  const antC = makeCanvas(750, 250)
  const a = antC.getContext('2d')
  if (a) {
    a.strokeStyle = '#d4af37'
    a.lineWidth = 11
    a.lineJoin = 'round'
    a.lineCap = 'round'
    a.beginPath()
    let x = 70
    let top = true
    a.moveTo(x, 250)
    a.lineTo(x, 50)
    for (let i = 0; i < 8; i++) {
      x += 80
      a.lineTo(x, top ? 50 : 190)
      top = !top
      a.lineTo(x, top ? 50 : 190)
    }
    a.stroke()
  }
  const meanderMat = new THREE.MeshStandardMaterial({
    map: canvasTex(antC), transparent: true, metalness: 0.9, roughness: 0.3,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
  })
  decal(meanderMat, 1.5, 0.5, mod.x, modPcbTop + 0.002, mod.z - mod.d / 2 + 0.25, 2)

  // ─── USB-C ────────────────────────────────────────────────────────────────
  const stadium = (sw: number, sh: number) => {
    const s = new THREE.Shape()
    const rad = sh / 2
    s.moveTo(-sw / 2 + rad, -sh / 2)
    s.lineTo(sw / 2 - rad, -sh / 2)
    s.absarc(sw / 2 - rad, 0, rad, -Math.PI / 2, Math.PI / 2, false)
    s.lineTo(-sw / 2 + rad, sh / 2)
    s.absarc(-sw / 2 + rad, 0, rad, Math.PI / 2, Math.PI * 1.5, false)
    return s
  }
  const uW = 0.894, uH = 0.326, uD = 0.73
  const uY = TOP + 0.016 + uH / 2
  const uFront = usbc.z + uD / 2
  add(
    new THREE.ExtrudeGeometry(stadium(uW, uH), { depth: uD, bevelEnabled: false, curveSegments: 16 }),
    steelMat, usbc.x, uY, usbc.z - uD / 2
  )
  add(
    new THREE.ExtrudeGeometry(stadium(uW - 0.12, uH - 0.12), { depth: 0.05, bevelEnabled: false, curveSegments: 16 }),
    new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 }),
    usbc.x, uY, uFront - 0.049
  )
  add(
    new THREE.BoxGeometry(0.62, 0.04, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5, metalness: 0.4 }),
    usbc.x, uY, uFront - 0.06
  )

  // ─── Regolatore 3.3 V (SOT-223) ───────────────────────────────────────────
  box(0.65, 0.16, 0.35, plasticMat, ldo.x, ldo.z, 0.03)
  for (const dx of [-0.23, 0, 0.23]) box(0.06, 0.03, 0.12, tinMat, ldo.x + dx, ldo.z + 0.23, 0.0)
  box(0.3, 0.03, 0.13, tinMat, ldo.x, ldo.z - 0.225, 0.04)

  // ─── Condensatori al tantalio ─────────────────────────────────────────────
  for (const [x, z] of tants) {
    box(0.24, 0.14, 0.14, tantMat, x, z, 0.012)
    box(0.03, 0.142, 0.142, tantStripeMat, x - 0.105, z, 0.012)
  }

  // ─── LED ──────────────────────────────────────────────────────────────────
  for (const l of leds) {
    box(0.08, 0.045, 0.1, l.mat, l.x, l.z, 0.012)
    for (const s of [-1, 1]) box(0.082, 0.047, 0.03, tinMat, l.x, l.z + s * 0.065, 0.012)
  }

  // ─── SMD instanziati (R e C) ──────────────────────────────────────────────
  const SMD = { l: 0.16, h: 0.05, d: 0.08 }
  const smdSet = (parts: Part[], bodyMat: T.Material) => {
    const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(SMD.l - 0.08, SMD.h, SMD.d), bodyMat, parts.length)
    const ends = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.04, SMD.h + 0.004, SMD.d + 0.004), tinMat, parts.length * 2
    )
    const dummy = new THREE.Object3D()
    const m = new THREE.Matrix4()
    const off = new THREE.Matrix4()
    parts.forEach(([x, z, rot], i) => {
      dummy.position.set(x, TOP + 0.012 + SMD.h / 2, z)
      dummy.rotation.set(0, rot, 0)
      dummy.updateMatrix()
      bodies.setMatrixAt(i, dummy.matrix)
      ;[-1, 1].forEach((s, j) => {
        m.copy(dummy.matrix).multiply(off.makeTranslation(s * (SMD.l / 2 - 0.02), 0, 0))
        ends.setMatrixAt(i * 2 + j, m)
      })
    })
    for (const im of [bodies, ends]) {
      im.instanceMatrix.needsUpdate = true
      im.castShadow = true
      im.receiveShadow = true
      pcb.add(im)
    }
  }
  smdSet(resistors, resMat)
  smdSet(ceramicCaps, capMat)

  // ─── Header 1×5 (2.54 mm) ─────────────────────────────────────────────────
  box(header.pitch * header.n, 0.25, 0.254, plasticMat, header.x0 + (header.pitch * (header.n - 1)) / 2, header.z)
  const pins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.6, 0.06), goldMat, header.n)
  const pinDummy = new THREE.Object3D()
  for (let i = 0; i < header.n; i++) {
    pinDummy.position.set(header.x0 + header.pitch * i, TOP + 0.28, header.z)
    pinDummy.updateMatrix()
    pins.setMatrixAt(i, pinDummy.matrix)
  }
  pins.instanceMatrix.needsUpdate = true
  pins.castShadow = true
  pcb.add(pins)

  // ─── Uscite antenna: connettori SMA edge-launch + antenne swivel ──────────
  const ringGeo = new THREE.RingGeometry(0.94, 1, 96)
  const waveUpdaters: Array<(t: number) => void> = []

  const makeWaves = (parent: T.Object3D, y: number, colors: number[], period: number, spread: number) => {
    const rings = colors.map((c) => {
      const mesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: c, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false
        })
      )
      mesh.rotation.x = -Math.PI / 2 // onde perpendicolari all'asse dell'antenna
      mesh.position.y = y
      mesh.renderOrder = 3
      parent.add(mesh)
      return mesh
    })
    const update = (t: number) => {
      rings.forEach((mesh, i) => {
        const ph = reduceMotion ? ((i + 0.5) / rings.length) * 0.8 : (t / period + i / rings.length) % 1
        const s = 0.15 + ph * spread
        mesh.scale.set(s, s, 1)
        ;(mesh.material as T.MeshBasicMaterial).opacity = Math.pow(1 - ph, 1.8) * 0.7
      })
    }
    update(0)
    waveUpdaters.push(update)
  }

  const y0 = TOP + 0.1
  sma.forEach((cfg, idx) => {
    add(new THREE.BoxGeometry(0.5, 0.46, 0.16), steelMat, cfg.x, y0, -1.78) // flangia edge-launch
    add(new THREE.CylinderGeometry(0.15, 0.15, 0.16, 6), goldMat, cfg.x, y0, -1.94).rotation.x = HALF_PI // dado
    add(new THREE.CylinderGeometry(0.095, 0.095, 0.34, 24), goldMat, cfg.x, y0, -2.11).rotation.x = HALF_PI // corpo
    add(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 24), plasticMat, cfg.x, y0, -2.22).rotation.x = HALF_PI // snodo

    const ant = new THREE.Group()
    ant.position.set(cfg.x, y0, -2.34)
    ant.rotation.z = cfg.tilt
    pcb.add(ant)
    add(new THREE.SphereGeometry(0.14, 24, 16), plasticMat, 0, 0, 0, ant)
    add(new THREE.CylinderGeometry(0.058, 0.075, cfg.length, 24), plasticMat, 0, cfg.length / 2, 0, ant)
    add(new THREE.SphereGeometry(0.058, 24, 12), plasticMat, 0, cfg.length, 0, ant)
    add(
      new THREE.CylinderGeometry(0.073, 0.074, 0.07, 24),
      new THREE.MeshStandardMaterial({ color: cfg.band, roughness: 0.4, emissive: cfg.band, emissiveIntensity: 0.25 }),
      0, 0.34, 0, ant
    )

    if (idx === 0) {
      // Wi-Fi: Beacon e NAN si alternano sulla stessa antenna
      makeWaves(ant, cfg.length * 0.88, [COLORS.beacon, COLORS.nan, COLORS.beacon, COLORS.nan], BEACON_PERIOD, 1.5)
    } else {
      makeWaves(ant, cfg.length * 0.88, [COLORS.bt, COLORS.bt, COLORS.bt], BT_PERIOD, 1.3)
    }
  })

  pcb.position.y = PCB_Y
  pcb.rotation.x = BASE_TILT
  scene.add(pcb)

  // ─── Interazione (hover tilt) ─────────────────────────────────────────────
  const target = { x: BASE_TILT, y: 0 }
  const current = { x: BASE_TILT, y: 0 }
  let hovering = false

  const onPointerMove = (e: PointerEvent) => {
    const rect = el.getBoundingClientRect()
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2
    target.y = nx * 1.0
    target.x = BASE_TILT + ny * 0.5
    hovering = true
  }
  const onPointerLeave = () => {
    hovering = false
    target.x = BASE_TILT
    target.y = 0
  }
  el.addEventListener('pointermove', onPointerMove)
  el.addEventListener('pointerleave', onPointerLeave)
  el.style.cursor = 'grab'

  // ─── Loop con pausa (tab nascosta / fuori viewport) ───────────────────────
  let frame = 0
  let running = false
  let visible = true
  let tabVisible = !document.hidden
  let time = 0
  let last = 0

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick)
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    time += dt

    current.x += (target.x - current.x) * 0.08
    current.y += (target.y - current.y) * 0.08
    const sway = reduceMotion || hovering ? 0 : Math.sin(time * 0.35) * 0.18
    pcb.rotation.x = current.x
    pcb.rotation.y = current.y + sway
    pcb.position.y = PCB_Y + (reduceMotion ? 0 : Math.sin(time * 0.8) * 0.05)

    for (const fn of waveUpdaters) fn(time)

    // LED TX: lampeggia in sincrono con il beacon Wi-Fi
    const ph = (time / BEACON_PERIOD) % 1
    const flash = reduceMotion ? 0.5 : ph < 0.12 ? 1 - ph / 0.12 : 0
    txLedMat.emissiveIntensity = 0.2 + flash * 2.2

    renderer.render(scene, camera)
  }
  const syncLoop = () => {
    const shouldRun = visible && tabVisible && !disposed
    if (shouldRun && !running) {
      running = true
      last = performance.now()
      frame = requestAnimationFrame(tick)
    } else if (!shouldRun && running) {
      running = false
      cancelAnimationFrame(frame)
    }
  }
  const io = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true
    syncLoop()
  })
  io.observe(el)
  const onVisibility = () => {
    tabVisible = !document.hidden
    syncLoop()
  }
  document.addEventListener('visibilitychange', onVisibility)
  syncLoop()

  const ro = new ResizeObserver(() => {
    const cw = el.clientWidth, ch = el.clientHeight
    if (!cw || !ch) return
    fitCamera(cw, ch)
    renderer.setSize(cw, ch)
  })
  ro.observe(el)

  // ─── Cleanup completo ─────────────────────────────────────────────────────
  const disposeMaterial = (mat: T.Material) => {
    for (const v of Object.values(mat) as unknown[]) {
      if (v instanceof THREE.Texture) v.dispose()
    }
    mat.dispose()
  }

  cleanup = () => {
    running = false
    cancelAnimationFrame(frame)
    io.disconnect()
    ro.disconnect()
    document.removeEventListener('visibilitychange', onVisibility)
    el.removeEventListener('pointermove', onPointerMove)
    el.removeEventListener('pointerleave', onPointerLeave)
    logoImg.onload = null

    scene.traverse((obj) => {
      const m = obj as T.Mesh
      m.geometry?.dispose()
      if (m.material) {
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) disposeMaterial(mat)
      }
      if ((obj as T.InstancedMesh).isInstancedMesh) (obj as T.InstancedMesh).dispose()
    })
    key.shadow.dispose()
    scene.environment = null
    envRT.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement)
  }
})

onBeforeUnmount(() => {
  disposed = true
  cleanup?.()
  cleanup = undefined
})
</script>

<template>
  <div class="relative w-full">
    <div
      ref="container"
      class="h-[320px] w-full sm:h-[380px] lg:h-[420px]"
      role="img"
      aria-label="Modello 3D della scheda OmniRID, trasmettitore Remote ID basato su ESP32, con due uscite antenna"
    />
    <ul
      class="pointer-events-none absolute bottom-2 left-2 m-0 flex list-none flex-wrap gap-1.5 p-0"
      aria-label="Modalità di trasmissione ASTM Remote ID"
    >
      <li
        v-for="m in modes"
        :key="m.label"
        class="flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] leading-none text-white/90 backdrop-blur"
      >
        <span class="h-2 w-2 rounded-full" :style="{ background: m.color }" />
        {{ m.label }}
      </li>
    </ul>
  </div>
</template>
