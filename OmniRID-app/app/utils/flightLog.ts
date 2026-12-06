/**
 * Mission Planner / ArduPilot flight log parser.
 *
 * Supported formats:
 *  - `.tlog`  MAVLink telemetry log (8-byte timestamp + MAVLink v1/v2 frame)
 *  - `.bin`   ArduPilot DataFlash binary log (FMT self-describing messages)
 *  - `.log`   ArduPilot DataFlash text log
 *
 * Everything runs locally in the browser: the files are never uploaded.
 * Only the telemetry needed for flight statistics is extracted, so unknown
 * messages are counted but ignored.
 */

export type FlightLogFormat = 'tlog' | 'dataflash-binary' | 'dataflash-text'

export interface FlightLogPoint {
  lat: number
  lng: number
  alt?: number
  t: number
}

export interface FlightLogSample {
  t: number
  lat?: number
  lng?: number
  alt?: number
  relAlt?: number
  speed?: number
  climb?: number
  voltage?: number
  current?: number
  sats?: number
  fix?: number
  armed?: boolean
  mode?: string
}

export type FlightEventKind = 'arm' | 'disarm' | 'takeoff' | 'landing' | 'mode' | 'gps' | 'text' | 'info'

export interface FlightLogEvent {
  t: number
  kind: FlightEventKind
  label: string
  detail?: string
  severity?: 'info' | 'success' | 'warning' | 'error'
}

export interface FlightChartPoint {
  x: number
  y: number
}

export interface FlightChartSeries {
  id: string
  label: string
  color: string
  dashed?: boolean
  points: FlightChartPoint[]
}

export interface FlightChart {
  id: string
  title: string
  subtitle?: string
  unit: string
  series: FlightChartSeries[]
  yMin?: number
}

export interface FlightLogStats {
  durationSec: number
  distanceM: number
  maxAltitudeM: number | null
  maxRelAltitudeM: number | null
  maxSpeedMs: number | null
  avgSpeedMs: number | null
  maxClimbMs: number | null
  maxDescentMs: number | null
  maxSats: number | null
  minSats: number | null
  maxFix: number | null
  batteryStartV: number | null
  batteryEndV: number | null
  batteryMinV: number | null
  maxCurrentA: number | null
  consumedMah: number | null
  armedTimeSec: number
  recordCount: number
  gpsPointCount: number
  startEpoch: number | null
  home: { lat: number, lng: number } | null
}

export interface FlightLogData {
  id: string
  fileName: string
  sizeBytes: number
  format: FlightLogFormat
  stats: FlightLogStats
  events: FlightLogEvent[]
  track: FlightLogPoint[]
  charts: FlightChart[]
  timeline: FlightLogSample[]
  notes: string[]
}

export const flightLogFormatLabel: Record<FlightLogFormat, string> = {
  'tlog': 'MAVLink telemetry (.tlog)',
  'dataflash-binary': 'DataFlash binary (.bin)',
  'dataflash-text': 'DataFlash text (.log)'
}

// --- Small helpers ----------------------------------------------------------

const EARTH_RADIUS_M = 6371000
const GPS_EPOCH_SEC = Date.UTC(1980, 0, 6) / 1000
const GPS_LEAP_SECONDS = 18

const toRad = (value: number) => value * Math.PI / 180

const haversine = (a: { lat: number, lng: number }, b: { lat: number, lng: number }) => {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const validLatLng = (lat: unknown, lng: unknown): boolean =>
  isFiniteNumber(lat) && isFiniteNumber(lng)
  && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  && !(Math.abs(lat) < 1e-7 && Math.abs(lng) < 1e-7)

const ascii = (bytes: Uint8Array): string => {
  let out = ''
  for (const byte of bytes) {
    if (byte === 0) break
    out += String.fromCharCode(byte)
  }
  return out
}

const decodeText = (bytes: Uint8Array): string => {
  let end = bytes.indexOf(0)
  if (end < 0) end = bytes.length
  try {
    return new TextDecoder().decode(bytes.subarray(0, end)).trim()
  } catch {
    return ascii(bytes.subarray(0, end))
  }
}

const csvSplit = (line: string): string[] => {
  const out: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        quoted = !quoted
      }
    } else if (char === ',' && !quoted) {
      out.push(current)
      current = ''
    } else {
      current += char
    }
  }
  out.push(current)
  return out
}

const numeric = (value: unknown): number | undefined => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string' || !value.trim()) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

// --- Raw accumulator -------------------------------------------------------

interface RawGps {
  t: number
  lat: number
  lng: number
  alt?: number
  relAlt?: number
  speed?: number
  climb?: number
  fix?: number
  sats?: number
  week?: number
  towMs?: number
}

interface RawBattery {
  t: number
  voltage?: number
  current?: number
  consumedMah?: number
}

interface RawMode {
  t: number
  mode: string
}

interface RawArmed {
  t: number
  armed: boolean
}

interface RawText {
  t: number
  text: string
  severity: number
}

class FlightAccumulator {
  firstTime = Number.POSITIVE_INFINITY
  lastTime = Number.NEGATIVE_INFINITY
  startEpoch: number | null = null
  recordCount = 0
  autopilot: number | null = null
  vehicleType: number | null = null
  gps: RawGps[] = []
  battery: RawBattery[] = []
  modes: RawMode[] = []
  armed: RawArmed[] = []
  texts: RawText[] = []
  home: { lat: number, lng: number } | null = null
  gpsEpoch: number | null = null
  gpsEpochAt: number | null = null
  private lastMode: string | null = null
  private lastArmed: boolean | null = null

  touch(t: number) {
    if (!Number.isFinite(t)) return
    this.recordCount++
    if (t < this.firstTime) this.firstTime = t
    if (t > this.lastTime) this.lastTime = t
    if (this.startEpoch === null && t > 1_000_000_000) this.startEpoch = t
    if (this.startEpoch !== null && t > 1_000_000_000 && t < this.startEpoch) this.startEpoch = t
  }

  addGps(t: number, sample: Omit<RawGps, 't'>) {
    if (!Number.isFinite(t)) return
    const hasPosition = validLatLng(sample.lat, sample.lng)
    const hasTelemetry = sample.alt !== undefined
      || sample.relAlt !== undefined
      || sample.speed !== undefined
      || sample.climb !== undefined
    if (!hasPosition && !hasTelemetry) return
    this.touch(t)
    if (sample.week && sample.week > 1000 && sample.towMs !== undefined) {
      const epoch = GPS_EPOCH_SEC + sample.week * 604800 + sample.towMs / 1000 - GPS_LEAP_SECONDS
      if (this.gpsEpoch === null && epoch > 1_000_000_000) {
        this.gpsEpoch = epoch
        this.gpsEpochAt = t
      }
    }
    this.gps.push({ t, ...sample })
    if (hasPosition && !this.home) this.home = { lat: sample.lat, lng: sample.lng }
  }

  addBattery(t: number, sample: Omit<RawBattery, 't'>) {
    if (!Number.isFinite(t)) return
    if (sample.voltage === undefined && sample.current === undefined && sample.consumedMah === undefined) return
    this.touch(t)
    this.battery.push({ t, ...sample })
  }

  addMode(t: number, numericMode: number | undefined, textMode?: string) {
    if (!Number.isFinite(t)) return
    const mode = (textMode?.trim() || this.modeName(numericMode) || '').trim()
    if (!mode || mode === this.lastMode) return
    this.lastMode = mode
    this.touch(t)
    this.modes.push({ t, mode })
  }

  addArmed(t: number, armed: boolean) {
    if (!Number.isFinite(t) || armed === this.lastArmed) return
    this.lastArmed = armed
    this.touch(t)
    this.armed.push({ t, armed })
  }

  addText(t: number, text: string, severity = 6) {
    const clean = text.trim()
    if (!clean || !Number.isFinite(t) || this.texts.length > 400) return
    this.texts.push({ t, text: clean, severity })
  }

  modeName(value: number | undefined): string | undefined {
    if (value === undefined) return undefined
    const table = this.autopilot === 12
      ? PX4_MODES
      : this.vehicleType === 1
        ? PLANE_MODES
        : this.vehicleType === 10
          ? ROVER_MODES
          : COPTER_MODES
    return table[value] ?? `Mode ${value}`
  }
}

// --- ArduPilot / PX4 mode tables ------------------------------------------

const COPTER_MODES: Record<number, string> = {
  0: 'STABILIZE',
  1: 'ACRO',
  2: 'ALT_HOLD',
  3: 'AUTO',
  4: 'GUIDED',
  5: 'LOITER',
  6: 'RTL',
  7: 'CIRCLE',
  8: 'POSITION',
  9: 'LAND',
  10: 'OF_LOITER',
  11: 'DRIFT',
  13: 'SPORT',
  14: 'FLIP',
  15: 'AUTOTUNE',
  16: 'POSHOLD',
  17: 'BRAKE',
  18: 'THROW',
  19: 'AVOID_ADSB',
  20: 'GUIDED_NOGPS',
  21: 'SMART_RTL',
  22: 'FLOWHOLD',
  23: 'FOLLOW',
  24: 'ZIGZAG',
  25: 'SYSTEMID',
  26: 'AUTOROTATE',
  27: 'AUTO_RTL',
  28: 'TURTLE'
}

const PLANE_MODES: Record<number, string> = {
  0: 'MANUAL',
  1: 'CIRCLE',
  2: 'STABILIZE',
  3: 'TRAINING',
  4: 'ACRO',
  5: 'FBWA',
  6: 'FBWB',
  7: 'CRUISE',
  8: 'AUTOTUNE',
  10: 'AUTO',
  11: 'RTL',
  12: 'LOITER',
  13: 'TAKEOFF',
  14: 'AVOID_ADSB',
  15: 'GUIDED',
  17: 'QSTABILIZE',
  18: 'QHOVER',
  19: 'QLOITER',
  20: 'QLAND',
  21: 'QRTL',
  22: 'QAUTOTUNE',
  23: 'QACRO',
  24: 'THERMAL',
  25: 'LOITER_ALT_QLAND'
}

const ROVER_MODES: Record<number, string> = {
  0: 'MANUAL',
  1: 'ACRO',
  3: 'STEERING',
  4: 'HOLD',
  5: 'LOITER',
  6: 'FOLLOW',
  7: 'SIMPLE',
  10: 'AUTO',
  11: 'RTL',
  12: 'SMART_RTL',
  15: 'GUIDED',
  16: 'INITIALISING'
}

const PX4_MODES: Record<number, string> = {
  0: 'MANUAL',
  1: 'ALTCTL',
  2: 'POSCTL',
  3: 'AUTO_MISSION',
  4: 'AUTO_LOITER',
  5: 'AUTO_RTL',
  6: 'AUTO_LAND',
  7: 'AUTO_TAKEOFF',
  8: 'AUTO_FOLLOW_TARGET',
  9: 'AUTO_PRECLAND',
  10: 'ORBIT',
  11: 'AUTO_VTOL_TAKEOFF',
  12: 'EXTERNAL1',
  13: 'EXTERNAL2',
  14: 'EXTERNAL3',
  15: 'EXTERNAL4',
  16: 'EXTERNAL5',
  17: 'EXTERNAL6',
  18: 'EXTERNAL7'
}

// --- MAVLink (.tlog) parsing ----------------------------------------------

const MAVLINK_V1_MAGIC = 0xFE
const MAVLINK_V2_MAGIC = 0xFD

interface MavFrame {
  msgId: number
  payload: Uint8Array
  end: number
}

const readMavFrame = (bytes: Uint8Array, start: number): MavFrame | null => {
  const magic = bytes[start]
  if (magic === MAVLINK_V1_MAGIC) {
    if (start + 8 > bytes.length) return null
    const payloadLength = bytes[start + 1] ?? 0
    const end = start + payloadLength + 8
    if (end > bytes.length) return null
    return {
      msgId: bytes[start + 5] ?? 0,
      payload: bytes.subarray(start + 6, start + 6 + payloadLength),
      end
    }
  }
  if (magic === MAVLINK_V2_MAGIC) {
    if (start + 12 > bytes.length) return null
    const payloadLength = bytes[start + 1] ?? 0
    const incompatFlags = bytes[start + 2] ?? 0
    const signature = (incompatFlags & 0x01) ? 13 : 0
    const end = start + payloadLength + 12 + signature
    if (end > bytes.length) return null
    const msgId = (bytes[start + 7] ?? 0) | ((bytes[start + 8] ?? 0) << 8) | ((bytes[start + 9] ?? 0) << 16)
    return {
      msgId,
      payload: bytes.subarray(start + 10, start + 10 + payloadLength),
      end
    }
  }
  return null
}

const mavView = (payload: Uint8Array): DataView =>
  new DataView(payload.buffer, payload.byteOffset, payload.byteLength)

const has = (payload: Uint8Array, size: number) => payload.length >= size

const handleMavlink = (acc: FlightAccumulator, msgId: number, payload: Uint8Array, timeHint: number, lastTime: number) => {
  const view = mavView(payload)
  const hintValid = Number.isFinite(timeHint) && timeHint > 0
  let t = hintValid ? timeHint : lastTime

  // Raw MAVLink streams without tlog timestamps still expose a boot clock.
  if (!hintValid) {
    if (msgId === 33 && has(payload, 4)) {
      const bootMs = view.getUint32(0, true)
      if (bootMs > 0) t = bootMs / 1000
    } else if (msgId === 24 && has(payload, 8)) {
      const timeUs = Number(view.getBigUint64(0, true))
      if (timeUs > 0) t = timeUs / 1e6
    }
  }

  switch (msgId) {
    case 0: { // HEARTBEAT
      if (!has(payload, 9)) return
      const baseMode = payload[6] ?? 0
      acc.autopilot = payload[5] ?? acc.autopilot
      acc.vehicleType = payload[4] ?? acc.vehicleType
      acc.touch(t)
      acc.addArmed(t, (baseMode & 0x80) !== 0)
      acc.addMode(t, view.getUint32(0, true))
      break
    }
    case 1: { // SYS_STATUS
      if (!has(payload, 18)) return
      const voltage = view.getUint16(14, true)
      const current = view.getInt16(16, true)
      acc.addBattery(t, {
        voltage: voltage > 0 ? voltage / 1000 : undefined,
        current: current >= 0 ? current / 100 : undefined
      })
      break
    }
    case 2: { // SYSTEM_TIME
      acc.touch(t)
      break
    }
    case 24: { // GPS_RAW_INT
      if (!has(payload, 30)) return
      acc.addGps(t, {
        lat: view.getInt32(9, true) / 1e7,
        lng: view.getInt32(13, true) / 1e7,
        alt: view.getInt32(17, true) / 1000,
        speed: view.getUint16(25, true) / 100,
        fix: payload[8],
        sats: payload[29]
      })
      break
    }
    case 30: { // ATTITUDE
      acc.touch(t)
      break
    }
    case 33: { // GLOBAL_POSITION_INT
      if (!has(payload, 28)) return
      const vx = view.getInt16(20, true) / 100
      const vy = view.getInt16(22, true) / 100
      const vz = view.getInt16(24, true) / 100
      acc.addGps(t, {
        lat: view.getInt32(4, true) / 1e7,
        lng: view.getInt32(8, true) / 1e7,
        alt: view.getInt32(12, true) / 1000,
        relAlt: view.getInt32(16, true) / 1000,
        speed: Math.hypot(vx, vy),
        climb: -vz
      })
      break
    }
    case 42: { // MISSION_CURRENT
      acc.touch(t)
      break
    }
    case 74: { // VFR_HUD
      if (!has(payload, 20)) return
      const speed = view.getFloat32(4, true)
      const climb = view.getFloat32(16, true)
      acc.touch(t)
      acc.addGps(t, {
        lat: Number.NaN,
        lng: Number.NaN,
        speed: isFiniteNumber(speed) ? speed : undefined,
        climb: isFiniteNumber(climb) ? climb : undefined
      })
      break
    }
    case 147: { // BATTERY_STATUS
      if (!has(payload, 36)) return
      let voltage = 0
      for (let i = 0; i < 10; i++) {
        const cell = view.getUint16(5 + i * 2, true)
        if (cell > 0) voltage += cell
      }
      const current = view.getInt16(25, true)
      const consumed = view.getInt32(27, true)
      acc.addBattery(t, {
        voltage: voltage > 0 ? voltage / 1000 : undefined,
        current: current >= 0 ? current / 100 : undefined,
        consumedMah: consumed >= 0 ? consumed : undefined
      })
      break
    }
    case 242: { // HOME_POSITION
      if (!has(payload, 12)) return
      const lat = view.getInt32(0, true) / 1e7
      const lng = view.getInt32(4, true) / 1e7
      if (validLatLng(lat, lng)) acc.home = { lat, lng }
      acc.touch(t)
      break
    }
    case 253: { // STATUSTEXT
      if (!has(payload, 2)) return
      const severity = payload[0] ?? 6
      acc.addText(t, decodeText(payload.subarray(1, Math.min(payload.length, 51))), severity)
      break
    }
    default:
      break
  }
}

const parseTlog = (bytes: Uint8Array, acc: FlightAccumulator) => {
  // Mission Planner tlog: 8-byte big-endian timestamp in microseconds before
  // each MAVLink frame. Some tools save raw frames without the prefix.
  let offset = 0
  const hasTimestampPrefix = bytes.length > 9
    && bytes[0] !== MAVLINK_V1_MAGIC
    && bytes[0] !== MAVLINK_V2_MAGIC

  while (offset + (hasTimestampPrefix ? 8 : 0) < bytes.length) {
    let timestampUs = 0
    let frameStart = offset
    if (hasTimestampPrefix) {
      const high = (bytes[offset] ?? 0) * 0x1000000 + ((bytes[offset + 1] ?? 0) << 16) + ((bytes[offset + 2] ?? 0) << 8) + (bytes[offset + 3] ?? 0)
      const low = (bytes[offset + 4] ?? 0) * 0x1000000 + ((bytes[offset + 5] ?? 0) << 16) + ((bytes[offset + 6] ?? 0) << 8) + (bytes[offset + 7] ?? 0)
      timestampUs = high * 0x100000000 + low
      frameStart = offset + 8
    }

    const frame = readMavFrame(bytes, frameStart)
    if (!frame) {
      offset++
      continue
    }

    const timeHint = hasTimestampPrefix
      ? timestampUs / 1e6
      : acc.lastTime
    handleMavlink(acc, frame.msgId, frame.payload, timeHint, acc.lastTime)
    offset = frame.end
  }
}

// --- DataFlash (.bin / .log) parsing --------------------------------------

interface DfFormat {
  type: number
  length: number
  name: string
  format: string
  columns: string[]
}

const DF_HEAD_1 = 0xA3
const DF_HEAD_2 = 0x95
const DF_FMT_TYPE = 0x80

const DF_FIELD_SIZE: Record<string, number> = {
  b: 1,
  B: 1,
  h: 2,
  H: 2,
  i: 4,
  I: 4,
  f: 4,
  d: 8,
  n: 4,
  N: 16,
  Z: 64,
  c: 2,
  C: 2,
  e: 4,
  E: 4,
  L: 4,
  M: 1,
  q: 8,
  Q: 8,
  a: 64
}

const dfFieldSize = (format: string): number =>
  [...format].reduce((total, char) => total + (DF_FIELD_SIZE[char] ?? 0), 0)

const readDfValue = (char: string, view: DataView, offset: number): number | string => {
  switch (char) {
    case 'b': return view.getInt8(offset)
    case 'B': return view.getUint8(offset)
    case 'h': return view.getInt16(offset, true)
    case 'H': return view.getUint16(offset, true)
    case 'i': return view.getInt32(offset, true)
    case 'I': return view.getUint32(offset, true)
    case 'f': return view.getFloat32(offset, true)
    case 'd': return view.getFloat64(offset, true)
    case 'n': return decodeText(new Uint8Array(view.buffer, view.byteOffset + offset, 4))
    case 'N': return decodeText(new Uint8Array(view.buffer, view.byteOffset + offset, 16))
    case 'Z': return decodeText(new Uint8Array(view.buffer, view.byteOffset + offset, 64))
    case 'a': return decodeText(new Uint8Array(view.buffer, view.byteOffset + offset, 64))
    case 'M': return view.getUint8(offset)
    case 'q': return Number(view.getBigInt64(offset, true))
    case 'Q': return Number(view.getBigUint64(offset, true))
    case 'c': return view.getInt16(offset, true) / 100
    case 'C': return view.getUint16(offset, true) / 100
    case 'e': return view.getInt32(offset, true) / 100
    case 'E': return view.getUint32(offset, true) / 100
    case 'L': return view.getInt32(offset, true) / 1e7
    default: return 0
  }
}

const readDfFields = (format: string, columns: string[], view: DataView, available: number): Record<string, number | string> => {
  const record: Record<string, number | string> = {}
  let offset = 0
  for (let i = 0; i < format.length; i++) {
    const char = format[i] ?? ''
    const size = DF_FIELD_SIZE[char] ?? 0
    if (!size || offset + size > available) break
    const key = (columns[i] ?? `field${i}`).trim()
    record[key] = readDfValue(char, view, offset)
    offset += size
  }
  return record
}

const dfTimeSeconds = (record: Record<string, number | string>): number | undefined => {
  // DataFlash always stores TimeUS in microseconds and TimeMS in milliseconds,
  // including the very first samples near zero: no magnitude guessing here.
  const timeUs = numeric(record.TimeUS)
  if (timeUs !== undefined) return timeUs / 1e6
  const timeMs = numeric(record.TimeMS)
  if (timeMs !== undefined) return timeMs / 1e3
  return undefined
}

const asString = (value: number | string | undefined): string | undefined => {
  if (typeof value === 'string') return value
  return undefined
}

const handleDataflashMessage = (acc: FlightAccumulator, fmt: DfFormat, record: Record<string, number | string>, fallbackTime: number) => {
  const time = dfTimeSeconds(record) ?? fallbackTime
  const num = (key: string) => numeric(record[key])

  switch (fmt.name) {
    case 'GPS':
    case 'GPS2': {
      acc.addGps(time, {
        lat: num('Lat') ?? Number.NaN,
        lng: num('Lng') ?? Number.NaN,
        alt: num('Alt'),
        speed: num('Spd'),
        climb: num('VZ'),
        fix: num('Status'),
        sats: num('NSats'),
        week: num('GWk') ?? num('Week'),
        towMs: num('GMS') ?? num('TimeMS')
      })
      break
    }
    case 'POS': {
      acc.addGps(time, {
        lat: num('Lat') ?? Number.NaN,
        lng: num('Lng') ?? Number.NaN,
        alt: num('Alt'),
        relAlt: num('RelHomeAlt')
      })
      break
    }
    case 'CTUN': {
      acc.addGps(time, {
        lat: Number.NaN,
        lng: Number.NaN,
        relAlt: num('Alt'),
        climb: num('CRt')
      })
      break
    }
    case 'BARO': {
      acc.addGps(time, { lat: Number.NaN, lng: Number.NaN, alt: num('Alt') })
      break
    }
    case 'BAT': {
      acc.addBattery(time, {
        voltage: num('Vol') ?? num('Volt'),
        current: num('Curr'),
        consumedMah: num('CurrTot')
      })
      break
    }
    case 'MODE': {
      acc.addMode(time, num('ModeNum') ?? num('Mode'), asString(record.Mode))
      break
    }
    case 'ARM': {
      const state = num('ArmState')
      if (state !== undefined) acc.addArmed(time, state !== 0)
      break
    }
    case 'EV': {
      const id = num('Id')
      if (id === 10) acc.addArmed(time, true)
      else if (id === 11) acc.addArmed(time, false)
      break
    }
    case 'ORGN': {
      const lat = num('Lat')
      const lng = num('Lng')
      if (lat !== undefined && lng !== undefined && validLatLng(lat, lng)) acc.home = { lat, lng }
      acc.touch(time)
      break
    }
    case 'MSG': {
      const text = asString(record.Message) ?? ''
      acc.addText(time, text, 4)
      break
    }
    default:
      acc.touch(time)
      break
  }
}

const parseDataflashBinary = (bytes: Uint8Array, acc: FlightAccumulator) => {
  const formats = new Map<number, DfFormat>()
  formats.set(DF_FMT_TYPE, {
    type: DF_FMT_TYPE,
    length: 89,
    name: 'FMT',
    format: 'BBnNZ',
    columns: ['Type', 'Length', 'Name', 'Format', 'Columns']
  })

  let offset = 0
  let lastTime = 0
  while (offset + 3 <= bytes.length) {
    if (bytes[offset] !== DF_HEAD_1 || bytes[offset + 1] !== DF_HEAD_2) {
      offset++
      continue
    }
    const type = bytes[offset + 2] ?? -1
    const fmt = formats.get(type)
    if (!fmt || fmt.length < 4 || offset + fmt.length > bytes.length) {
      offset++
      continue
    }

    const payload = bytes.subarray(offset + 3, offset + fmt.length)
    if (type === DF_FMT_TYPE) {
      const definedType = payload[0] ?? 0
      const definedLength = payload[1] ?? 0
      const name = ascii(payload.subarray(2, 6)).trim()
      const format = ascii(payload.subarray(6, 22)).trim()
      const columns = ascii(payload.subarray(22, 86)).split(',').map(column => column.trim()).filter(Boolean)
      if (name && format) {
        formats.set(definedType, {
          type: definedType,
          length: definedLength > 3 ? definedLength : dfFieldSize(format) + 3,
          name,
          format,
          columns
        })
      }
    } else {
      const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
      const record = readDfFields(fmt.format, fmt.columns, view, payload.length)
      handleDataflashMessage(acc, fmt, record, lastTime)
      lastTime = dfTimeSeconds(record) ?? lastTime
    }

    offset += fmt.length
  }
}

const parseDataflashText = (text: string, acc: FlightAccumulator) => {
  const formats = new Map<string, DfFormat>()
  formats.set('FMT', {
    type: DF_FMT_TYPE,
    length: 89,
    name: 'FMT',
    format: 'BBnNZ',
    columns: ['Type', 'Length', 'Name', 'Format', 'Columns']
  })

  let lastTime = 0
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/\0+$/, '')
    if (!line) continue
    const fields = csvSplit(line)
    const name = (fields[0] ?? '').trim()
    if (!name) continue

    if (name === 'FMT') {
      const type = numeric(fields[1])
      const length = numeric(fields[2])
      const fmtName = (fields[3] ?? '').trim()
      const format = (fields[4] ?? '').trim()
      const columns = fields.slice(5).map(column => column.trim()).filter(Boolean)
      if (type === undefined || !fmtName || !format) continue
      formats.set(fmtName, {
        type,
        length: length && length > 3 ? length : dfFieldSize(format) + 3,
        name: fmtName,
        format,
        columns
      })
      continue
    }

    const fmt = formats.get(name)
    if (!fmt) continue

    const record: Record<string, number | string> = {}
    fmt.columns.forEach((column, index) => {
      const value = fields[index + 1] ?? ''
      const parsed = Number(value)
      record[column] = value.trim() !== '' && Number.isFinite(parsed) ? parsed : value.replace(/^"|"$/g, '')
    })

    handleDataflashMessage(acc, fmt, record, lastTime)
    lastTime = dfTimeSeconds(record) ?? lastTime
  }
}

// --- Finalization ---------------------------------------------------------

interface Bucket {
  start: number
  end: number
  altitude: number
  altitudeCount: number
  altitudeMax: number
  altitudeMin: number
  relAltitude: number
  relAltitudeCount: number
  relAltitudeMax: number
  speed: number
  speedCount: number
  speedMax: number
  voltage: number
  voltageCount: number
  voltageMin: number
  current: number
  currentCount: number
  currentMax: number
  sats: number
  satsCount: number
  satsMax: number
  fix: number
  fixCount: number
  climb: number
  climbCount: number
  mode?: string
  armed?: boolean
}

const emptyBucket = (start: number, end: number): Bucket => ({
  start,
  end,
  altitude: 0,
  altitudeCount: 0,
  altitudeMax: Number.NEGATIVE_INFINITY,
  altitudeMin: Number.POSITIVE_INFINITY,
  relAltitude: 0,
  relAltitudeCount: 0,
  relAltitudeMax: Number.NEGATIVE_INFINITY,
  speed: 0,
  speedCount: 0,
  speedMax: Number.NEGATIVE_INFINITY,
  voltage: 0,
  voltageCount: 0,
  voltageMin: Number.POSITIVE_INFINITY,
  current: 0,
  currentCount: 0,
  currentMax: Number.NEGATIVE_INFINITY,
  sats: 0,
  satsCount: 0,
  satsMax: Number.NEGATIVE_INFINITY,
  fix: 0,
  fixCount: 0,
  climb: 0,
  climbCount: 0
})

const bucketSizeFor = (duration: number): number => {
  if (!Number.isFinite(duration) || duration <= 0) return 1
  const raw = duration / 700
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
  return steps.find(step => step >= raw) ?? 600
}

const finalizeLog = (
  acc: FlightAccumulator,
  meta: { id: string, fileName: string, sizeBytes: number, format: FlightLogFormat }
): FlightLogData => {
  const notes: string[] = []
  const start = Number.isFinite(acc.firstTime) ? acc.firstTime : 0
  const end = Number.isFinite(acc.lastTime) ? acc.lastTime : start
  const durationSec = Math.max(0, end - start)

  const gps = [...acc.gps].sort((a, b) => a.t - b.t)
  const battery = [...acc.battery].sort((a, b) => a.t - b.t)
  const modes = [...acc.modes].sort((a, b) => a.t - b.t)
  const armedEvents = [...acc.armed].sort((a, b) => a.t - b.t)

  if (acc.recordCount === 0) notes.push('No supported telemetry messages were found in this file.')
  if (!gps.length) notes.push('No GPS position was found, so distance, track and altitude are unavailable.')
  if (!battery.length) notes.push('No battery telemetry was found in this log.')

  // Distance with a basic glitch/teleport filter.
  let distanceM = 0
  let previous: RawGps | null = null
  let maxReportedSpeed = 0
  let maxDerivedSpeed = 0
  let hasReportedSpeed = false
  for (const point of gps) {
    if (point.speed !== undefined && point.speed >= 0 && point.speed < 300) {
      hasReportedSpeed = true
      maxReportedSpeed = Math.max(maxReportedSpeed, point.speed)
    }
    if (!validLatLng(point.lat, point.lng)) continue
    if (!previous) {
      previous = point
      continue
    }
    const dt = point.t - previous.t
    if (dt <= 0) continue
    const segment = haversine(previous, point)
    if (segment >= 0.2) {
      const implied = segment / dt
      if (implied <= 130 || dt > 5) {
        distanceM += segment
        maxDerivedSpeed = Math.max(maxDerivedSpeed, implied)
      }
    }
    // Always advance: a rejected teleport must not pair with a later sample.
    previous = point
  }

  // Altitude / climb
  let maxAltitude: number | null = null
  let maxRelAltitude: number | null = null
  let maxClimb: number | null = null
  let maxDescent: number | null = null
  let lastAltPoint: { relAlt?: number, t: number } | null = null
  let maxSats: number | null = null
  let minSats: number | null = null
  let maxFix: number | null = null
  // Prefer the vertical speed reported by the autopilot/GPS. Deriving it from
  // successive positions is only a fallback, and is prone to GPS jumps.
  const hasClimbTelemetry = gps.some(point => point.climb !== undefined && Number.isFinite(point.climb))

  for (const point of gps) {
    if (point.alt !== undefined && Number.isFinite(point.alt)) {
      maxAltitude = maxAltitude === null ? point.alt : Math.max(maxAltitude, point.alt)
    }
    if (point.relAlt !== undefined && Number.isFinite(point.relAlt)) {
      maxRelAltitude = maxRelAltitude === null ? point.relAlt : Math.max(maxRelAltitude, point.relAlt)
      if (!hasClimbTelemetry && lastAltPoint?.relAlt !== undefined) {
        const dt = point.t - lastAltPoint.t
        if (dt > 0.1 && dt < 8) {
          const rate = (point.relAlt - lastAltPoint.relAlt) / dt
          maxClimb = maxClimb === null ? rate : Math.max(maxClimb, rate)
          maxDescent = maxDescent === null ? rate : Math.min(maxDescent, rate)
        }
      }
      lastAltPoint = point
    }
    if (point.climb !== undefined && Number.isFinite(point.climb)) {
      maxClimb = maxClimb === null ? point.climb : Math.max(maxClimb, point.climb)
      maxDescent = maxDescent === null ? point.climb : Math.min(maxDescent, point.climb)
    }
    if (point.sats !== undefined && Number.isFinite(point.sats)) {
      maxSats = maxSats === null ? point.sats : Math.max(maxSats, point.sats)
      minSats = minSats === null ? point.sats : Math.min(minSats, point.sats)
    }
    if (point.fix !== undefined && Number.isFinite(point.fix)) {
      maxFix = maxFix === null ? point.fix : Math.max(maxFix, point.fix)
    }
  }

  // Battery
  const voltages = battery.map(entry => entry.voltage).filter((value): value is number => value !== undefined && value > 2 && value < 80)
  const currents = battery.map(entry => entry.current).filter((value): value is number => value !== undefined && value >= 0 && value < 1000)
  const consumptions = battery.map(entry => entry.consumedMah).filter((value): value is number => value !== undefined && value >= 0)
  const batteryMinV = voltages.length ? Math.min(...voltages) : null
  const batteryStartV = voltages.length ? voltages[0]! : null
  const batteryEndV = voltages.length ? voltages[voltages.length - 1]! : null
  const maxCurrentA = currents.length ? Math.max(...currents) : null
  const consumedMah = consumptions.length ? Math.max(...consumptions) - Math.min(...consumptions) : null

  // Armed time
  let armedTimeSec = 0
  let armedSince: number | null = null
  for (const event of armedEvents) {
    if (event.armed && armedSince === null) armedSince = Math.max(event.t, start)
    else if (!event.armed && armedSince !== null) {
      armedTimeSec += Math.max(0, event.t - armedSince)
      armedSince = null
    }
  }
  if (armedSince !== null) armedTimeSec += Math.max(0, end - armedSince)

  // Events
  const events: FlightLogEvent[] = []
  for (const event of armedEvents) {
    events.push({
      t: event.t - start,
      kind: event.armed ? 'arm' : 'disarm',
      label: event.armed ? 'Armed' : 'Disarmed',
      severity: event.armed ? 'success' : 'info'
    })
  }

  let takeoffAt: number | null = null
  let landingAt: number | null = null
  let previousFix: number | null = null
  for (const point of gps) {
    const rel = point.relAlt
    if (takeoffAt === null && rel !== undefined && rel >= 5) {
      takeoffAt = point.t
      events.push({ t: point.t - start, kind: 'takeoff', label: 'Takeoff', detail: `${rel.toFixed(1)} m above home`, severity: 'success' })
    } else if (takeoffAt !== null && landingAt === null && rel !== undefined && rel <= 2) {
      landingAt = point.t
      events.push({ t: point.t - start, kind: 'landing', label: 'Landing', detail: `${rel.toFixed(1)} m above home`, severity: 'info' })
    }
    if (point.fix !== undefined) {
      if (previousFix !== null && previousFix < 3 && point.fix >= 3) {
        events.push({ t: point.t - start, kind: 'gps', label: 'GPS 3D fix acquired', severity: 'success' })
      } else if (previousFix !== null && previousFix >= 3 && point.fix < 3) {
        events.push({ t: point.t - start, kind: 'gps', label: 'GPS fix lost', severity: 'warning' })
      }
      previousFix = point.fix
    }
  }
  if (takeoffAt !== null && landingAt === null) {
    notes.push('The log ends while the aircraft is still airborne.')
  }

  for (const change of modes) {
    events.push({
      t: change.t - start,
      kind: 'mode',
      label: `Mode: ${change.mode}`,
      severity: 'info'
    })
  }

  for (const text of acc.texts) {
    if (text.severity > 5) continue
    events.push({
      t: text.t - start,
      kind: 'text',
      label: text.text,
      severity: text.severity <= 2 ? 'error' : text.severity <= 4 ? 'warning' : 'info'
    })
  }

  events.sort((a, b) => a.t - b.t)
  const dedupedEvents: FlightLogEvent[] = []
  for (const event of events) {
    const previous = dedupedEvents[dedupedEvents.length - 1]
    if (previous && Math.abs(previous.t - event.t) < 0.05 && previous.label === event.label) continue
    dedupedEvents.push(event)
    if (dedupedEvents.length >= 100) break
  }

  // Track (downsampled to keep the SVG light)
  const trackPoints = gps.filter(point => validLatLng(point.lat, point.lng))
  const track: FlightLogPoint[] = []
  if (trackPoints.length) {
    const step = Math.max(1, Math.floor(trackPoints.length / 1200))
    for (let i = 0; i < trackPoints.length; i += step) {
      const point = trackPoints[i]!
      track.push({ lat: point.lat, lng: point.lng, alt: point.alt, t: point.t - start })
    }
    const lastPoint = trackPoints[trackPoints.length - 1]!
    if (track[track.length - 1]?.t !== lastPoint.t - start) {
      track.push({ lat: lastPoint.lat, lng: lastPoint.lng, alt: lastPoint.alt, t: lastPoint.t - start })
    }
  }

  // Bucketed timeline + charts
  const bucketSize = bucketSizeFor(durationSec)
  const bucketCount = Math.max(1, Math.ceil(Math.max(durationSec, 0.001) / bucketSize))
  const buckets: Bucket[] = Array.from({ length: bucketCount }, (_, index) =>
    emptyBucket(index * bucketSize, (index + 1) * bucketSize)
  )

  const bucketFor = (t: number): Bucket => {
    const index = Math.min(bucketCount - 1, Math.max(0, Math.floor((t - start) / bucketSize)))
    return buckets[index]!
  }

  for (const point of gps) {
    const bucket = bucketFor(point.t)
    if (point.alt !== undefined && Number.isFinite(point.alt)) {
      bucket.altitude += point.alt
      bucket.altitudeCount++
      bucket.altitudeMax = Math.max(bucket.altitudeMax, point.alt)
      bucket.altitudeMin = Math.min(bucket.altitudeMin, point.alt)
    }
    if (point.relAlt !== undefined && Number.isFinite(point.relAlt)) {
      bucket.relAltitude += point.relAlt
      bucket.relAltitudeCount++
      bucket.relAltitudeMax = Math.max(bucket.relAltitudeMax, point.relAlt)
    }
    if (point.speed !== undefined && Number.isFinite(point.speed) && point.speed < 300) {
      bucket.speed += point.speed
      bucket.speedCount++
      bucket.speedMax = Math.max(bucket.speedMax, point.speed)
    }
    if (point.sats !== undefined && Number.isFinite(point.sats)) {
      bucket.sats += point.sats
      bucket.satsCount++
      bucket.satsMax = Math.max(bucket.satsMax, point.sats)
    }
    if (point.fix !== undefined && Number.isFinite(point.fix)) {
      bucket.fix += point.fix
      bucket.fixCount++
    }
    if (point.climb !== undefined && Number.isFinite(point.climb)) {
      bucket.climb += point.climb
      bucket.climbCount++
    }
  }
  for (const entry of battery) {
    const bucket = bucketFor(entry.t)
    if (entry.voltage !== undefined && entry.voltage > 2 && entry.voltage < 80) {
      bucket.voltage += entry.voltage
      bucket.voltageCount++
      bucket.voltageMin = Math.min(bucket.voltageMin, entry.voltage)
    }
    if (entry.current !== undefined && entry.current >= 0) {
      bucket.current += entry.current
      bucket.currentCount++
      bucket.currentMax = Math.max(bucket.currentMax, entry.current)
    }
  }
  for (const change of modes) {
    bucketFor(change.t).mode = change.mode
  }
  for (const event of armedEvents) {
    bucketFor(event.t).armed = event.armed
  }

  const seriesPoint = (bucket: Bucket, value: number): FlightChartPoint => ({
    x: bucket.start + bucketSize / 2,
    y: value
  })

  const altitudeSeries: FlightChartSeries[] = []
  const hasRel = buckets.some(bucket => bucket.relAltitudeCount > 0)
  const altitudePoints = buckets
    .filter(bucket => (hasRel ? bucket.relAltitudeCount > 0 : bucket.altitudeCount > 0))
    .map(bucket => seriesPoint(bucket, hasRel ? bucket.relAltitude / bucket.relAltitudeCount : bucket.altitude / bucket.altitudeCount))
  if (altitudePoints.length) {
    altitudeSeries.push({ id: 'altitude', label: hasRel ? 'Above home' : 'AMSL', color: '#3b82f6', points: altitudePoints })
  }
  const altitudeMaxPoints = buckets
    .filter(bucket => (hasRel ? bucket.relAltitudeCount > 0 : bucket.altitudeCount > 0))
    .map(bucket => seriesPoint(bucket, hasRel ? bucket.relAltitudeMax : bucket.altitudeMax))
  if (altitudeMaxPoints.length) {
    altitudeSeries.push({ id: 'altitude-max', label: 'Peak', color: '#93c5fd', dashed: true, points: altitudeMaxPoints })
  }

  const speedPoints = buckets
    .filter(bucket => bucket.speedCount > 0)
    .map(bucket => seriesPoint(bucket, bucket.speed / bucket.speedCount))
  const speedMaxPoints = buckets
    .filter(bucket => bucket.speedCount > 0)
    .map(bucket => seriesPoint(bucket, bucket.speedMax))
  const speedSeries: FlightChartSeries[] = []
  if (speedPoints.length) speedSeries.push({ id: 'speed', label: 'Ground speed', color: '#10b981', points: speedPoints })
  if (speedMaxPoints.length) speedSeries.push({ id: 'speed-max', label: 'Peak', color: '#6ee7b7', dashed: true, points: speedMaxPoints })

  const voltagePoints = buckets
    .filter(bucket => bucket.voltageCount > 0)
    .map(bucket => seriesPoint(bucket, bucket.voltage / bucket.voltageCount))
  const voltageMinPoints = buckets
    .filter(bucket => bucket.voltageCount > 0)
    .map(bucket => seriesPoint(bucket, bucket.voltageMin))
  const currentPoints = buckets
    .filter(bucket => bucket.currentCount > 0)
    .map(bucket => seriesPoint(bucket, bucket.current / bucket.currentCount))
  const currentMaxPoints = buckets
    .filter(bucket => bucket.currentCount > 0)
    .map(bucket => seriesPoint(bucket, bucket.currentMax))
  const voltageSeries: FlightChartSeries[] = []
  if (voltagePoints.length) voltageSeries.push({ id: 'voltage', label: 'Voltage', color: '#f59e0b', points: voltagePoints })
  if (voltageMinPoints.length) voltageSeries.push({ id: 'voltage-min', label: 'Lowest', color: '#fcd34d', dashed: true, points: voltageMinPoints })
  const currentSeries: FlightChartSeries[] = []
  if (currentPoints.length) currentSeries.push({ id: 'current', label: 'Current', color: '#ef4444', points: currentPoints })
  if (currentMaxPoints.length) currentSeries.push({ id: 'current-max', label: 'Peak', color: '#fca5a5', dashed: true, points: currentMaxPoints })

  const satsPoints = buckets
    .filter(bucket => bucket.satsCount > 0)
    .map(bucket => seriesPoint(bucket, bucket.satsMax))
  const satsSeries: FlightChartSeries[] = satsPoints.length
    ? [{ id: 'sats', label: 'Satellites', color: '#8b5cf6', points: satsPoints }]
    : []

  const charts: FlightChart[] = []
  if (altitudeSeries.length) {
    charts.push({
      id: 'altitude',
      title: hasRel ? 'Altitude above home' : 'Altitude',
      subtitle: hasRel ? 'Average and peak height above the home point' : 'Average and peak altitude above mean sea level',
      unit: 'm',
      series: altitudeSeries,
      yMin: 0
    })
  }
  if (speedSeries.length) {
    charts.push({
      id: 'speed',
      title: 'Ground speed',
      subtitle: 'Average and peak horizontal speed',
      unit: 'm/s',
      series: speedSeries,
      yMin: 0
    })
  }
  if (voltageSeries.length) {
    charts.push({
      id: 'voltage',
      title: 'Battery voltage',
      subtitle: 'Average and lowest voltage per time bucket',
      unit: 'V',
      series: voltageSeries
    })
  }
  if (currentSeries.length) {
    charts.push({
      id: 'current',
      title: 'Battery current',
      subtitle: 'Average and peak current draw',
      unit: 'A',
      series: currentSeries,
      yMin: 0
    })
  }
  if (satsSeries.length) {
    charts.push({
      id: 'satellites',
      title: 'Satellites',
      subtitle: 'Visible satellites per time bucket',
      unit: 'sats',
      series: satsSeries,
      yMin: 0
    })
  }

  const timeline: FlightLogSample[] = buckets.map(bucket => ({
    t: bucket.start,
    alt: bucket.altitudeCount ? bucket.altitude / bucket.altitudeCount : undefined,
    relAlt: bucket.relAltitudeCount ? bucket.relAltitude / bucket.relAltitudeCount : undefined,
    speed: bucket.speedCount ? bucket.speed / bucket.speedCount : undefined,
    climb: bucket.climbCount ? bucket.climb / bucket.climbCount : undefined,
    voltage: bucket.voltageCount ? bucket.voltage / bucket.voltageCount : undefined,
    current: bucket.currentCount ? bucket.current / bucket.currentCount : undefined,
    sats: bucket.satsCount ? bucket.sats / bucket.satsCount : undefined,
    fix: bucket.fixCount ? bucket.fix / bucket.fixCount : undefined,
    mode: bucket.mode,
    armed: bucket.armed
  }))

  const startEpoch = acc.startEpoch ?? (acc.gpsEpoch !== null ? acc.gpsEpoch - (acc.gpsEpochAt ?? start) : null)

  return {
    ...meta,
    stats: {
      durationSec,
      distanceM,
      maxAltitudeM: maxAltitude,
      maxRelAltitudeM: maxRelAltitude,
      maxSpeedMs: hasReportedSpeed ? maxReportedSpeed : (maxDerivedSpeed || null),
      avgSpeedMs: durationSec > 0 ? distanceM / durationSec : null,
      maxClimbMs: maxClimb,
      maxDescentMs: maxDescent,
      maxSats,
      minSats,
      maxFix,
      batteryStartV,
      batteryEndV,
      batteryMinV,
      maxCurrentA,
      consumedMah,
      armedTimeSec,
      recordCount: acc.recordCount,
      gpsPointCount: gps.length,
      startEpoch,
      home: acc.home
    },
    events: dedupedEvents,
    track,
    charts,
    timeline,
    notes
  }
}

// --- File entry point ------------------------------------------------------

let logCounter = 0

const newId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  logCounter++
  return `log-${Date.now()}-${logCounter}`
}

export const detectFlightLogFormat = (fileName: string, bytes: Uint8Array): FlightLogFormat => {
  const lower = fileName.toLowerCase()
  if (bytes.length > 2 && bytes[0] === DF_HEAD_1 && bytes[1] === DF_HEAD_2) return 'dataflash-binary'
  if (bytes.length > 9 && (bytes[8] === MAVLINK_V1_MAGIC || bytes[8] === MAVLINK_V2_MAGIC)) return 'tlog'
  const head = ascii(bytes.subarray(0, Math.min(bytes.length, 8192)))
  if (head.includes('FMT, ') || head.includes('FMT,')) return 'dataflash-text'
  if (lower.endsWith('.tlog')) return 'tlog'
  if (lower.endsWith('.bin')) return 'dataflash-binary'
  return 'dataflash-text'
}

export const parseFlightLogFile = async (file: File): Promise<FlightLogData> => {
  if (file.size === 0) throw new Error('The selected file is empty.')
  if (file.size > 250 * 1024 * 1024) {
    throw new Error('This log is larger than 250 MB. Open a shorter flight or split the log first.')
  }

  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const format = detectFlightLogFormat(file.name, bytes)
  const acc = new FlightAccumulator()

  if (format === 'tlog') {
    parseTlog(bytes, acc)
  } else if (format === 'dataflash-binary') {
    parseDataflashBinary(bytes, acc)
  } else {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    parseDataflashText(text, acc)
  }

  return finalizeLog(acc, {
    id: newId(),
    fileName: file.name,
    sizeBytes: file.size,
    format
  })
}

// --- Demo flight ----------------------------------------------------------

const padTime = (value: number): string => value.toFixed(6)

export const createSampleFlightLog = async (): Promise<FlightLogData> => {
  const lines: string[] = [
    'FMT, 128, 89, FMT, BBnNZ, Type,Length,Name,Format,Columns',
    'FMT, 1, 46, GPS, QBIHBcLLefffB, TimeUS,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd,GCrs,VZ,U',
    'FMT, 2, 24, BAT, Qfffb, TimeUS,Inst,Vol,Curr,CurrTot',
    'FMT, 3, 32, MODE, QMBf, TimeUS,Mode,ModeNum,Rsn',
    'FMT, 4, 10, EV, QB, TimeUS,Id',
    'FMT, 5, 27, POS, QLLff, TimeUS,Lat,Lng,Alt,RelHomeAlt'
  ]

  const centerLat = 41.9028
  const centerLng = 12.4964
  let currentMode = 'STABILIZE'
  let lastModeTime = -1
  const setMode = (t: number, mode: number) => {
    if (t === lastModeTime) return
    const name = COPTER_MODES[mode] ?? `Mode ${mode}`
    if (name === currentMode) return
    currentMode = name
    lastModeTime = t
    lines.push(`MODE, ${padTime(t * 1e6)}, ${mode}, ${mode}, 1`)
  }

  for (let step = 0; step <= 480; step++) {
    const t = step * 0.5
    let altitude = 0
    let lat = centerLat
    let lng = centerLng
    let speed = 0
    let climbRate = 0
    let armed = false

    if (t >= 10) armed = true
    if (t >= 20) {
      const climb = Math.min(1, (t - 20) / 40)
      altitude = 60 * climb
      if (t < 60) climbRate = 1.5
    }
    if (t > 60 && t < 180) {
      // Circle of ~245 m radius that starts exactly above the home point.
      const angle = (t - 60) * 0.035
      const radius = 0.0022
      lat = centerLat + Math.sin(angle) * radius
      lng = centerLng + (Math.cos(angle) - 1) * radius / Math.cos(toRad(centerLat))
      altitude = 60 + Math.sin((t - 60) * 0.08) * 6
      speed = 13.5
      climbRate = Math.cos((t - 60) * 0.08) * 0.48
    } else if (t >= 180) {
      // Descent on the spot where the survey loop ended.
      const radius = 0.0022
      lat = centerLat + Math.sin(4.2) * radius
      lng = centerLng + (Math.cos(4.2) - 1) * radius / Math.cos(toRad(centerLat))
      if (t < 210) {
        altitude = 60 * Math.max(0, 1 - (t - 180) / 30)
        speed = 4.5
        climbRate = -2
      } else {
        altitude = 0
      }
    }

    if (t === 20) lines.push(`EV, ${padTime(t * 1e6)}, 10`)
    if (t === 220) lines.push(`EV, ${padTime(t * 1e6)}, 11`)
    if (t === 20) setMode(t, 3)
    if (t === 180) setMode(t, 6)
    if (t === 206) setMode(t, 9)

    const altitudeAmsl = 95 + altitude
    // GPS week 2395 / TOW 539218000 ms = 2025-12-06 05:46:58 UTC.
    lines.push(`GPS, ${padTime(t * 1e6)}, 3, 539218000, 2395, 14, 0.8, ${lat.toFixed(7)}, ${lng.toFixed(7)}, ${altitudeAmsl.toFixed(2)}, ${speed.toFixed(2)}, ${((t * 12) % 360).toFixed(1)}, ${climbRate.toFixed(2)}, 1`)
    lines.push(`POS, ${padTime(t * 1e6)}, ${lat.toFixed(7)}, ${lng.toFixed(7)}, ${altitudeAmsl.toFixed(2)}, ${altitude.toFixed(2)}`)

    if (step % 4 === 0) {
      const voltage = 12.6 - t * 0.0058
      const current = armed ? 14 + (speed > 5 ? 8 : 2) : 0.6
      const consumed = t * 9.5
      lines.push(`BAT, ${padTime(t * 1e6)}, 0, ${voltage.toFixed(2)}, ${current.toFixed(2)}, ${consumed.toFixed(0)}`)
    }
  }

  const file = new File([lines.join('\n')], 'sample-flight.log', { type: 'text/plain' })
  return parseFlightLogFile(file)
}
