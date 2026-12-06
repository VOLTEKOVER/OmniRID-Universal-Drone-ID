/**
 * OpenStreetMap / Overpass helpers shared by the dashboard overlay layers.
 *
 * Elements are converted to GeoJSON with only the tags needed by popups, so
 * the map never keeps the full Overpass response in memory.
 */

export interface OsmGeometryPoint {
  lat: number
  lon: number
}

export interface OsmMember {
  type?: string
  role?: string
  geometry?: OsmGeometryPoint[]
}

export interface OsmElement {
  type?: string
  id?: number
  tags?: Record<string, string>
  lat?: number
  lon?: number
  center?: OsmGeometryPoint
  geometry?: OsmGeometryPoint[]
  members?: OsmMember[]
}

export interface OsmResponse {
  elements?: OsmElement[]
  remark?: string
}

export interface GeoJsonFeature {
  type: 'Feature'
  properties: Record<string, unknown>
  geometry: { type: string, coordinates: unknown }
}

type Coordinate = [number, number]

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
]

const OVERPASS_ATTEMPT_TIMEOUT_MS = 14_000

const sameCoordinate = (a: Coordinate, b: Coordinate) => a[0] === b[0] && a[1] === b[1]

const toCoordinates = (points: OsmGeometryPoint[] | undefined): Coordinate[] =>
  (points ?? []).map(point => [point.lon, point.lat])

const isAreaTags = (tags: Record<string, string>): boolean => {
  if (tags.area === 'yes') return true
  if (/^(line|minor_line|pole|tower)$/.test(tags.power ?? '')) return false
  if (/^(rail|tram|subway|light_rail)$/.test(tags.railway ?? '')) return false
  if (/^(motorway|trunk|primary|secondary|tertiary|residential|service|track|path|footway|cycleway)$/.test(tags.highway ?? '')) return false
  if (tags.waterway) return false
  if (tags.barrier && !tags.landuse) return false
  return Boolean(
    tags.landuse
    || tags.natural
    || tags.boundary
    || tags.leisure
    || tags.amenity
    || tags.building
    || tags.military
    || tags.aeroway
    || tags.power === 'plant'
    || tags.power === 'substation'
    || tags['protect_class']
  )
}

const joinRings = (segments: Coordinate[][]): Coordinate[][] => {
  const remaining = segments.filter(segment => segment.length > 1).map(segment => [...segment])
  const rings: Coordinate[][] = []

  while (remaining.length) {
    const ring = remaining.shift()!
    let joined = true
    while (!sameCoordinate(ring[0]!, ring[ring.length - 1]!) && joined) {
      joined = false
      for (let i = 0; i < remaining.length; i++) {
        const segment = remaining[i]!
        const first = ring[0]!
        const last = ring[ring.length - 1]!
        const segmentFirst = segment[0]!
        const segmentLast = segment[segment.length - 1]!
        if (sameCoordinate(last, segmentFirst)) {
          ring.push(...segment.slice(1))
        } else if (sameCoordinate(last, segmentLast)) {
          ring.push(...segment.slice(0, -1).reverse())
        } else if (sameCoordinate(first, segmentLast)) {
          ring.unshift(...segment.slice(0, -1))
        } else if (sameCoordinate(first, segmentFirst)) {
          ring.unshift(...segment.slice(1).reverse())
        } else {
          continue
        }
        remaining.splice(i, 1)
        joined = true
        break
      }
    }
    if (ring.length > 3 && sameCoordinate(ring[0]!, ring[ring.length - 1]!)) rings.push(ring)
  }

  return rings
}

const averageCoordinate = (coordinates: Coordinate[]): Coordinate | null => {
  if (!coordinates.length) return null
  let lat = 0
  let lon = 0
  for (const [x, y] of coordinates) {
    lon += x
    lat += y
  }
  return [lon / coordinates.length, lat / coordinates.length]
}

const featureProperties = (element: OsmElement): Record<string, unknown> => ({
  ...(element.tags ?? {}),
  osm_type: element.type ?? '',
  osm_id: element.id ?? 0
})

export const osmElementCenter = (element: OsmElement): Coordinate | null => {
  if (Number.isFinite(element.lat) && Number.isFinite(element.lon)) {
    return [element.lon!, element.lat!]
  }
  if (element.center) return [element.center.lon, element.center.lat]

  const points: Coordinate[] = []
  if (element.geometry) points.push(...toCoordinates(element.geometry))
  for (const member of element.members ?? []) {
    points.push(...toCoordinates(member.geometry))
  }
  return averageCoordinate(points)
}

/**
 * Convert one Overpass element to a GeoJSON feature. `forcePoint` is used for
 * airport boundaries so they render as a single, clickable marker.
 */
export const osmElementFeature = (element: OsmElement, forcePoint = false): GeoJsonFeature | null => {
  const properties = featureProperties(element)

  if (forcePoint) {
    const center = osmElementCenter(element)
    if (!center) return null
    return {
      type: 'Feature',
      properties,
      geometry: { type: 'Point', coordinates: center }
    }
  }

  if (element.type === 'node') {
    const center = osmElementCenter(element)
    if (!center) return null
    return {
      type: 'Feature',
      properties,
      geometry: { type: 'Point', coordinates: center }
    }
  }

  if (element.type === 'way') {
    const coordinates = toCoordinates(element.geometry)
    if (coordinates.length < 2) return null
    const first = coordinates[0]!
    const last = coordinates[coordinates.length - 1]!
    if (coordinates.length > 3 && sameCoordinate(first, last) && isAreaTags(element.tags ?? {})) {
      return {
        type: 'Feature',
        properties,
        geometry: { type: 'Polygon', coordinates: [coordinates] }
      }
    }
    return {
      type: 'Feature',
      properties,
      geometry: { type: 'LineString', coordinates }
    }
  }

  if (element.type === 'relation') {
    const outerSegments = (element.members ?? [])
      .filter(member => member.type === 'way' && (member.role === 'outer' || !member.role))
      .map(member => toCoordinates(member.geometry))
    const rings = joinRings(outerSegments)
    if (rings.length) {
      return {
        type: 'Feature',
        properties,
        geometry: { type: 'MultiPolygon', coordinates: rings.map(ring => [ring]) }
      }
    }
  }

  return null
}

export const fetchOverpass = async (query: string, signal: AbortSignal): Promise<OsmElement[]> => {
  let lastError: Error | null = null

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const attempt = new AbortController()
    const forwardAbort = () => attempt.abort()
    signal.addEventListener('abort', forwardAbort, { once: true })
    const timeout = setTimeout(() => attempt.abort(), OVERPASS_ATTEMPT_TIMEOUT_MS)

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'accept': 'application/json', 'Content-Type': 'text/plain;charset=UTF-8' },
        body: query,
        signal: attempt.signal
      })
      if (!response.ok) throw new Error(`Overpass returned HTTP ${response.status}`)
      const text = await response.text()
      let payload: OsmResponse
      try {
        payload = JSON.parse(text) as OsmResponse
      } catch {
        throw new Error('Overpass returned an unreadable response.')
      }
      if (payload.remark && /error|timeout|out of memory/i.test(payload.remark)) {
        throw new Error(`Overpass: ${payload.remark}`)
      }
      return Array.isArray(payload.elements) ? payload.elements : []
    } catch (caught) {
      if (signal.aborted) throw caught
      lastError = caught instanceof Error ? caught : new Error('Unable to load map data.')
      if (attempt.signal.aborted) {
        lastError = new Error('Overpass request timed out.')
      }
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', forwardAbort)
    }
  }

  throw lastError ?? new Error('Overpass services are unavailable.')
}
