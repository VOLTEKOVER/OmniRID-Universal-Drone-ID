/**
 * Route sampling and terrain elevation lookups for the mission profile.
 *
 * Elevation comes from the Open-Meteo DEM (Copernicus GLO-90). It is a bare
 * ground model: buildings, trees, masts and power lines are not included.
 */

export interface RoutePoint {
  lat: number
  lng: number
}

export interface TerrainSample extends RoutePoint {
  distanceM: number
  elevationM: number
}

const EARTH_RADIUS_M = 6_371_000

const toRadians = (degrees: number): number => degrees * Math.PI / 180

export const distanceBetween = (a: RoutePoint, b: RoutePoint): number => {
  const dLat = toRadians(b.lat - a.lat)
  const dLng = toRadians(b.lng - a.lng)
  const lat1 = toRadians(a.lat)
  const lat2 = toRadians(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

export const routeDistance = (points: RoutePoint[]): number => {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += distanceBetween(points[i - 1]!, points[i]!)
  }
  return total
}

/** Evenly spaced points along the route, including both endpoints. */
export const sampleRoute = (points: RoutePoint[], maximum = 48): RoutePoint[] => {
  if (points.length === 0) return []
  if (points.length === 1) return [{ ...points[0]! }]

  const total = routeDistance(points)
  if (total <= 0) return [{ ...points[0]! }]

  const count = Math.max(2, Math.min(maximum, Math.ceil(total / 60)))
  const samples: RoutePoint[] = []
  let segment = 1
  let segmentStart = 0
  let segmentLength = distanceBetween(points[0]!, points[1]!)

  for (let i = 0; i < count; i++) {
    const target = total * (i / (count - 1))
    while (segment < points.length - 1 && target > segmentStart + segmentLength) {
      segmentStart += segmentLength
      segment++
      segmentLength = distanceBetween(points[segment - 1]!, points[segment]!)
    }
    const start = points[segment - 1]!
    const end = points[segment]!
    const fraction = segmentLength > 0 ? (target - segmentStart) / segmentLength : 0
    samples.push({
      lat: start.lat + (end.lat - start.lat) * fraction,
      lng: start.lng + (end.lng - start.lng) * fraction
    })
  }

  return samples
}

interface ElevationResponse {
  elevation?: number[]
}

export const fetchTerrainProfile = async (
  points: RoutePoint[],
  signal: AbortSignal
): Promise<TerrainSample[]> => {
  const samples = sampleRoute(points, 48)
  if (samples.length === 0) return []

  const url = new URL('https://api.open-meteo.com/v1/elevation')
  url.searchParams.set('latitude', samples.map(point => point.lat.toFixed(5)).join(','))
  url.searchParams.set('longitude', samples.map(point => point.lng.toFixed(5)).join(','))
  const response = await fetch(url, { signal, headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`Elevation service returned HTTP ${response.status}.`)
  const payload = await response.json() as ElevationResponse
  const elevations = payload.elevation
  if (!Array.isArray(elevations) || elevations.length !== samples.length) {
    throw new Error('The elevation service returned an incomplete profile.')
  }

  let distance = 0
  return samples.map((point, index) => {
    if (index > 0) distance += distanceBetween(samples[index - 1]!, point)
    return {
      ...point,
      distanceM: distance,
      elevationM: Number(elevations[index])
    }
  })
}

export const formatDistance = (metres: number): string => {
  if (!Number.isFinite(metres) || metres < 0) return '—'
  if (metres < 1000) return `${Math.round(metres)} m`
  return `${(metres / 1000).toFixed(2)} km`
}

export interface TerrainGrid {
  center: RoutePoint
  spanM: number
  segments: number
  minM: number
  maxM: number
  /** Row-major elevations, row 0 = north edge, column 0 = west edge. */
  elevations: number[][]
}

const METERS_PER_DEG_LAT = 111_132
const metresPerDegLng = (lat: number): number =>
  Math.max(1, 111_320 * Math.cos(lat * Math.PI / 180))

/**
 * Sample a square DEM grid for the dashboard 3D view.
 *
 * 81 points (9×9) stay well inside the Open-Meteo request limit while giving
 * enough relief for a small-area terrain model.
 */
export const fetchElevationGrid = async (
  center: RoutePoint,
  spanM: number,
  segments: number,
  signal: AbortSignal
): Promise<TerrainGrid> => {
  const safeSegments = Math.max(2, Math.min(12, Math.round(segments)))
  const half = spanM / 2
  const step = spanM / safeSegments
  const lngScale = metresPerDegLng(center.lat)
  const lats: number[] = []
  const lngs: number[] = []

  for (let row = 0; row <= safeSegments; row++) {
    const z = -half + row * step
    const lat = center.lat - z / METERS_PER_DEG_LAT
    for (let col = 0; col <= safeSegments; col++) {
      const x = -half + col * step
      lats.push(lat)
      lngs.push(center.lng + x / lngScale)
    }
  }

  const url = new URL('https://api.open-meteo.com/v1/elevation')
  url.searchParams.set('latitude', lats.map(value => value.toFixed(5)).join(','))
  url.searchParams.set('longitude', lngs.map(value => value.toFixed(5)).join(','))
  const response = await fetch(url, { signal, headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`Elevation service returned HTTP ${response.status}.`)
  const payload = await response.json() as { elevation?: number[] }
  if (!Array.isArray(payload.elevation) || payload.elevation.length !== lats.length) {
    throw new Error('The elevation service returned an incomplete terrain grid.')
  }

  let minM = Infinity
  let maxM = -Infinity
  const elevations: number[][] = []
  for (let row = 0; row <= safeSegments; row++) {
    const line: number[] = []
    for (let col = 0; col <= safeSegments; col++) {
      const value = Number(payload.elevation[row * (safeSegments + 1) + col])
      if (!Number.isFinite(value)) throw new Error('The elevation service returned invalid terrain heights.')
      line.push(value)
      minM = Math.min(minM, value)
      maxM = Math.max(maxM, value)
    }
    elevations.push(line)
  }

  return { center, spanM, segments: safeSegments, minM, maxM, elevations }
}

/** Bilinear terrain height in metres above the lowest grid point. */
export const gridElevation = (grid: TerrainGrid, lat: number, lng: number): number => {
  const half = grid.spanM / 2
  const lngScale = metresPerDegLng(grid.center.lat)
  const x = (lng - grid.center.lng) * lngScale
  const z = (grid.center.lat - lat) * METERS_PER_DEG_LAT
  const u = (x + half) / grid.spanM * grid.segments
  const v = (z + half) / grid.spanM * grid.segments
  const clamp = (value: number) => Math.max(0, Math.min(grid.segments, value))
  const col0 = Math.floor(clamp(u))
  const row0 = Math.floor(clamp(v))
  const col1 = Math.min(grid.segments, col0 + 1)
  const row1 = Math.min(grid.segments, row0 + 1)
  const tx = clamp(u) - col0
  const ty = clamp(v) - row0
  const topLeft = grid.elevations[row0]?.[col0] ?? grid.minM
  const topRight = grid.elevations[row0]?.[col1] ?? topLeft
  const bottomLeft = grid.elevations[row1]?.[col0] ?? topLeft
  const bottomRight = grid.elevations[row1]?.[col1] ?? bottomLeft
  const top = topLeft + (topRight - topLeft) * tx
  const bottom = bottomLeft + (bottomRight - bottomLeft) * tx
  return top + (bottom - top) * ty - grid.minM
}
