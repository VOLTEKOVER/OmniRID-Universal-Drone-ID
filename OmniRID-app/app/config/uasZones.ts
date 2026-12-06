/**
 * UAS geographical zones (Italy) — shared helpers.
 *
 * Data is fetched from the public DroneSkyCheck zone service, which normalises
 * D-Flight/ENAC, AIP/ENAV and NOTAM sources into a small GeoJSON-like payload.
 * It is advisory only: always verify on D-Flight before a flight.
 */

export const UAS_ZONE_ENDPOINT = 'https://zones-32dg4v266a-uc.a.run.app/'
export const UAS_ZONE_API_KEY = 'dsc_internal'
export const DRONE_SKY_CHECK_URL = 'https://mappa.droneskycheck.it/'
export const DFLIGHT_URL = 'https://www.d-flight.it/web-app/'

/** Altitude bands (metres AGL) used by the D-Flight/DroneSkyCheck map. */
export const UAS_ALTITUDE_BANDS = [0, 25, 45, 60, 120] as const
export type UasAltitudeBand = typeof UAS_ALTITUDE_BANDS[number]

export type UasZoneGeometry
  = | { type: 'Polygon', coordinates: number[][][] }
    | { type: 'MultiPolygon', coordinates: number[][][][] }
    | { type: string, coordinates?: unknown }

export interface UasZoneProperties {
  id?: string
  name?: string
  type?: string
  restriction?: string
  lowerLimit?: number
  upperLimit?: number
  [key: string]: unknown
}

export interface UasZoneFeature {
  type: 'Feature'
  properties: UasZoneProperties
  geometry: UasZoneGeometry | null
}

export interface UasZoneCollection {
  type: 'FeatureCollection'
  count?: number
  truncated?: boolean
  features: UasZoneFeature[]
}

export type ZoneSeverity = 'prohibited' | 'restricted' | 'info'

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const restrictionOf = (zone: UasZoneFeature): string =>
  String(zone.properties.restriction ?? '').toUpperCase()

const typeOf = (zone: UasZoneFeature): string =>
  String(zone.properties.type ?? '').toUpperCase()

export const zoneSeverity = (zone: UasZoneFeature): ZoneSeverity => {
  const restriction = restrictionOf(zone)
  const type = typeOf(zone)
  if (restriction === 'PROHIBITED' || type === 'P_NOTAM') return 'prohibited'
  if (restriction.includes('AUTHORISATION') || restriction.includes('REQ') || type === 'ATM09_PRISON') {
    return 'restricted'
  }
  if (restriction) return 'restricted'
  return 'info'
}

export const zoneColor = (zone: UasZoneFeature): string => {
  switch (zoneSeverity(zone)) {
    case 'prohibited': return '#ef4444'
    case 'restricted': return '#f59e0b'
    default: return '#3b82f6'
  }
}

export const zoneSeverityLabel = (zone: UasZoneFeature): string => {
  switch (zoneSeverity(zone)) {
    case 'prohibited': return 'Prohibited'
    case 'restricted': return 'Authorisation required'
    default: return 'Advisory'
  }
}

export const zoneTitle = (zone: UasZoneFeature): string =>
  String(zone.properties.name ?? zone.properties.id ?? 'UAS zone')

export const formatZoneLimits = (zone: UasZoneFeature): string => {
  const lower = isFiniteNumber(zone.properties.lowerLimit) ? zone.properties.lowerLimit : null
  const upper = isFiniteNumber(zone.properties.upperLimit) ? zone.properties.upperLimit : null
  if (lower === null && upper === null) return 'Altitude not specified'
  if (lower !== null && upper !== null) return `${lower}–${upper} m`
  if (lower !== null) return `from ${lower} m`
  return `up to ${upper} m`
}

/** Ray casting on a single [lon, lat] ring. */
const pointInRing = (lat: number, lng: number, ring: number[][]): boolean => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = Number(ring[i]?.[0])
    const yi = Number(ring[i]?.[1])
    const xj = Number(ring[j]?.[0])
    const yj = Number(ring[j]?.[1])
    if (!Number.isFinite(xi) || !Number.isFinite(yi) || !Number.isFinite(xj) || !Number.isFinite(yj)) continue
    const intersects = ((yi > lat) !== (yj > lat))
      && (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)
    if (intersects) inside = !inside
  }
  return inside
}

/** First ring is the outer boundary, remaining rings are holes. */
const pointInPolygon = (lat: number, lng: number, polygon: number[][][]): boolean => {
  const [outer, ...holes] = polygon
  if (!outer || !pointInRing(lat, lng, outer)) return false
  return !holes.some(hole => pointInRing(lat, lng, hole))
}

export const geometryContains = (lat: number, lng: number, geometry: UasZoneGeometry | null): boolean => {
  if (!geometry) return false
  if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates)) {
    return pointInPolygon(lat, lng, geometry.coordinates as number[][][])
  }
  if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates)) {
    return (geometry.coordinates as number[][][][]).some(polygon => pointInPolygon(lat, lng, polygon))
  }
  return false
}

/** True when the point is inside the horizontal footprint (and, if given, the vertical band). */
export const zoneContains = (
  zone: UasZoneFeature,
  lat: number,
  lng: number,
  altitude?: number | null
): boolean => {
  if (!geometryContains(lat, lng, zone.geometry)) return false
  if (!isFiniteNumber(altitude)) return true
  const lower = isFiniteNumber(zone.properties.lowerLimit) ? zone.properties.lowerLimit : 0
  const upper = isFiniteNumber(zone.properties.upperLimit) ? zone.properties.upperLimit : Number.POSITIVE_INFINITY
  return altitude >= lower && altitude <= upper
}

/** Zones whose vertical band includes the requested altitude. */
export const filterZonesByAltitude = (
  zones: UasZoneFeature[],
  altitude: number
): UasZoneFeature[] => zones.filter((zone) => {
  const lower = isFiniteNumber(zone.properties.lowerLimit) ? zone.properties.lowerLimit : 0
  const upper = isFiniteNumber(zone.properties.upperLimit) ? zone.properties.upperLimit : Number.POSITIVE_INFINITY
  return altitude >= lower && altitude <= upper
})

const severityRank: Record<ZoneSeverity, number> = { prohibited: 0, restricted: 1, info: 2 }

/** Zones containing a point, most restrictive first. */
export const zonesAtPoint = (
  zones: UasZoneFeature[],
  lat: number,
  lng: number,
  altitude?: number | null
): UasZoneFeature[] => zones
  .filter(zone => zoneContains(zone, lat, lng, altitude))
  .sort((a, b) => severityRank[zoneSeverity(a)] - severityRank[zoneSeverity(b)])

export const zoneSummary = (zones: UasZoneFeature[]): { prohibited: number, restricted: number, info: number } => {
  const summary = { prohibited: 0, restricted: 0, info: 0 }
  for (const zone of zones) summary[zoneSeverity(zone)] += 1
  return summary
}

export const droneSkyCheckLink = (lat: number, lng: number): string => {
  const url = new URL(DRONE_SKY_CHECK_URL)
  url.searchParams.set('lat', lat.toFixed(6))
  url.searchParams.set('lng', lng.toFixed(6))
  return url.toString()
}
