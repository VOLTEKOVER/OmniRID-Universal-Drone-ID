/**
 * Dashboard map overlay definitions: base maps, OpenStreetMap layer metadata
 * and the combined Overpass queries used by the "Map layers" panel.
 */

export type BasemapId = 'street' | 'satellite' | 'topo'

export interface BasemapOption {
  id: BasemapId
  label: string
  icon: string
}

export interface BasemapTileSource {
  url: string
  attribution: string
  credit: string
  maxZoom: number
}

export const BASEMAPS: BasemapOption[] = [
  { id: 'street', label: 'Street', icon: 'i-lucide-map' },
  { id: 'satellite', label: 'Satellite', icon: 'i-lucide-satellite' },
  { id: 'topo', label: 'Topographic', icon: 'i-lucide-mountain' }
]

export const basemapTileSource = (id: BasemapId, dark: boolean): BasemapTileSource => {
  if (id === 'satellite') {
    return {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics',
      credit: 'Tiles © Esri, Maxar, Earthstar Geographics',
      maxZoom: 19
    }
  }
  if (id === 'topo') {
    return {
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      attribution: 'Map data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM &mdash; Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
      credit: 'Map data © OpenStreetMap, SRTM · Style © OpenTopoMap (CC-BY-SA)',
      maxZoom: 17
    }
  }
  return {
    url: `https://server.arcgisonline.com/ArcGIS/rest/services/${dark ? 'Canvas/World_Dark_Gray_Base' : 'World_Street_Map'}/MapServer/tile/{z}/{y}/{x}`,
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, USGS, NOAA',
    credit: 'Tiles © Esri, USGS, NOAA',
    maxZoom: 19
  }
}

export type OsmLayerId = 'airspace' | 'airports' | 'obstacles' | 'sensitive' | 'transport' | 'protected' | 'residential'

export type MapLayerGroupId = 'airspace' | 'traffic' | 'risk' | 'weather'

export interface OsmLayerMeta {
  id: OsmLayerId
  group: 'airspace' | 'risk'
  label: string
  description: string
  icon: string
  color: string
  minZoom: number
}

export const OSM_LAYER_IDS: OsmLayerId[] = [
  'airspace',
  'airports',
  'obstacles',
  'sensitive',
  'transport',
  'protected',
  'residential'
]

export const OSM_LAYER_META: Record<OsmLayerId, OsmLayerMeta> = {
  airspace: {
    id: 'airspace',
    group: 'airspace',
    label: 'ICAO airspace',
    description: 'Prohibited (P), restricted (R), danger (D), CTR and ATZ areas mapped in OpenStreetMap.',
    icon: 'i-lucide-shield-alert',
    color: '#ef4444',
    minZoom: 8
  },
  airports: {
    id: 'airports',
    group: 'airspace',
    label: 'Airports & aerodromes',
    description: 'Airports, heliports, aviosurfaces and water aerodromes from OpenStreetMap.',
    icon: 'i-lucide-plane-landing',
    color: '#0ea5e9',
    minZoom: 8
  },
  obstacles: {
    id: 'obstacles',
    group: 'risk',
    label: 'Critical obstacles',
    description: 'Power lines, masts, antennas, wind turbines, cranes and buildings taller than 50 m.',
    icon: 'i-lucide-zap',
    color: '#f97316',
    minZoom: 13
  },
  sensitive: {
    id: 'sensitive',
    group: 'risk',
    label: 'Sensitive sites',
    description: 'Military areas, prisons, power plants, hospitals and stadiums.',
    icon: 'i-lucide-building-2',
    color: '#a855f7',
    minZoom: 12
  },
  transport: {
    id: 'transport',
    group: 'risk',
    label: 'Transport corridors',
    description: 'Railways and motorway/trunk roads for ground-risk assessment.',
    icon: 'i-lucide-train-front',
    color: '#64748b',
    minZoom: 11
  },
  protected: {
    id: 'protected',
    group: 'risk',
    label: 'Protected areas',
    description: 'National parks, nature reserves and protected areas from OpenStreetMap.',
    icon: 'i-lucide-trees',
    color: '#22c55e',
    minZoom: 9
  },
  residential: {
    id: 'residential',
    group: 'risk',
    label: 'Residential areas',
    description: 'Built-up residential land use as a proxy for population density and ground risk.',
    icon: 'i-lucide-house',
    color: '#eab308',
    minZoom: 13
  }
}

const QUERY_CLAUSES: Record<OsmLayerId, (bbox: string) => string[]> = {
  airspace: bbox => [
    `nwr["boundary"="airspace"](${bbox});`,
    `nwr["airspace"](${bbox});`,
    `nwr["military"~"danger_area|restricted_area|range|training_area"](${bbox});`,
    `nwr["aeroway"~"no_fly_zone|restricted"](${bbox});`
  ],
  airports: bbox => [
    `nwr["aeroway"~"^(aerodrome|heliport|helipad)$"](${bbox});`,
    `nwr["aerodrome:type"](${bbox});`,
    `nwr["water_aerodrome"="yes"](${bbox});`
  ],
  obstacles: bbox => [
    `nwr["power"~"^(line|minor_line|tower)$"](${bbox});`,
    `nwr["man_made"~"^(mast|communications_tower|antenna|tower|water_tower|chimney|crane)$"](${bbox});`,
    `nwr["generator:source"="wind"](${bbox});`,
    `nwr["building"]["height"~"^ *(5[0-9]|[6-9][0-9]|[1-9][0-9]{2,})"](${bbox});`
  ],
  sensitive: bbox => [
    `nwr["landuse"="military"](${bbox});`,
    `nwr["amenity"="prison"](${bbox});`,
    `nwr["power"="plant"](${bbox});`,
    `nwr["amenity"="hospital"](${bbox});`,
    `nwr["leisure"="stadium"](${bbox});`,
    `nwr["building"="stadium"](${bbox});`
  ],
  transport: bbox => [
    `nwr["railway"="rail"](${bbox});`,
    `nwr["highway"~"^(motorway|trunk)$"](${bbox});`
  ],
  protected: bbox => [
    `nwr["boundary"~"^(protected_area|national_park)$"](${bbox});`,
    `nwr["leisure"="nature_reserve"](${bbox});`,
    `nwr["protect_class"](${bbox});`
  ],
  residential: bbox => [
    `nwr["landuse"="residential"](${bbox});`
  ]
}

export const buildOverpassQuery = (ids: OsmLayerId[], bbox: string): string => {
  const clauses = ids.flatMap(id => QUERY_CLAUSES[id](bbox))
  return `[out:json][timeout:25];(${clauses.join('')});out geom 2000;`
}

const heightInMetres = (tags: Record<string, string>): number | null => {
  const raw = tags.height
  if (!raw || raw.includes('\'') || raw.includes('ft')) return null
  const match = raw.replace(',', '.').match(/\d+(?:\.\d+)?/)
  if (!match) return null
  const value = Number.parseFloat(match[0])
  return Number.isFinite(value) ? value : null
}

/** Return every overlay layer that should display an element with these tags. */
export const classifyOsmTags = (tags: Record<string, string>): OsmLayerId[] => {
  const ids = new Set<OsmLayerId>()

  if (
    tags.boundary === 'airspace'
    || tags.airspace
    || /danger_area|restricted_area|range|training_area/.test(tags.military ?? '')
    || /no_fly_zone|restricted/.test(tags.aeroway ?? '')
  ) {
    ids.add('airspace')
  }

  if (
    /^(aerodrome|heliport|helipad)$/.test(tags.aeroway ?? '')
    || tags['aerodrome:type']
    || tags.water_aerodrome === 'yes'
  ) {
    ids.add('airports')
  }

  const height = heightInMetres(tags)
  if (
    /^(line|minor_line|tower)$/.test(tags.power ?? '')
    || /^(mast|communications_tower|antenna|tower|water_tower|chimney|crane)$/.test(tags.man_made ?? '')
    || tags['generator:source'] === 'wind'
    || (tags.building && height !== null && height >= 50)
  ) {
    ids.add('obstacles')
  }

  if (
    tags.landuse === 'military'
    || tags.amenity === 'prison'
    || tags.power === 'plant'
    || tags.amenity === 'hospital'
    || tags.leisure === 'stadium'
    || tags.building === 'stadium'
  ) {
    ids.add('sensitive')
  }

  if (tags.railway === 'rail' || /^(motorway|trunk)$/.test(tags.highway ?? '')) {
    ids.add('transport')
  }

  if (
    tags.boundary === 'protected_area'
    || tags.boundary === 'national_park'
    || tags.leisure === 'nature_reserve'
    || tags.protect_class
  ) {
    ids.add('protected')
  }

  if (tags.landuse === 'residential') {
    ids.add('residential')
  }

  return [...ids]
}

export type AirspaceSeverity = 'prohibited' | 'controlled' | 'advisory'

export const airspaceSeverity = (tags: Record<string, string>): AirspaceSeverity => {
  const classification = `${tags.airspace ?? ''} ${tags.military ?? ''} ${tags.restriction ?? ''} ${tags.boundary ?? ''}`.toUpperCase()
  if (/PROHIBIT|RESTRICT|DANGER|NO.?FLY|(^|[^A-Z])[PRD]([^A-Z]|$)/.test(classification)) return 'prohibited'
  if (/CTR|ATZ|TMA|CONTROL|AERODROME/.test(classification)) return 'controlled'
  return 'advisory'
}

export const airspaceColor = (tags: Record<string, string>): string => {
  switch (airspaceSeverity(tags)) {
    case 'prohibited': return '#ef4444'
    case 'controlled': return '#3b82f6'
    default: return '#f59e0b'
  }
}

export const OSM_LAYER_PREF_KEY = 'omnirid:dashboard-osm-layers'

export interface MapLayerControl {
  id: string
  group: MapLayerGroupId
  label: string
  description: string
  icon: string
  enabled: boolean
  loading?: boolean
  error?: string
  count?: number | null
  countLabel?: string
  detail?: string
  refreshable?: boolean
}
