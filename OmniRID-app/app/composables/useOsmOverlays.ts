/**
 * Reactive loader for the OpenStreetMap dashboard overlays.
 *
 * All enabled layers share one Overpass request per viewport to stay within
 * public endpoint limits. Results are cached briefly and capped per layer.
 */
import {
  OSM_LAYER_IDS,
  OSM_LAYER_META,
  OSM_LAYER_PREF_KEY,
  buildOverpassQuery,
  classifyOsmTags,
  type OsmLayerId
} from '~/config/mapLayers'
import { fetchOverpass, osmElementFeature, type GeoJsonFeature, type OsmElement } from '~/utils/osm'

export interface OverlayBounds {
  minLat: number
  minLon: number
  maxLat: number
  maxLon: number
}

interface OverlayState {
  loading: boolean
  error: string
  count: number
  truncated: boolean
  updatedAt: number | null
}

const CACHE_TTL_MS = 5 * 60_000
const REQUEST_TIMEOUT_MS = 35_000
const MAX_FEATURES_PER_LAYER = 600

const emptyEnabled = (): Record<OsmLayerId, boolean> => ({
  airspace: false,
  airports: false,
  obstacles: false,
  sensitive: false,
  transport: false,
  protected: false,
  residential: false
})

const emptyState = (): Record<OsmLayerId, OverlayState> => ({
  airspace: { loading: false, error: '', count: 0, truncated: false, updatedAt: null },
  airports: { loading: false, error: '', count: 0, truncated: false, updatedAt: null },
  obstacles: { loading: false, error: '', count: 0, truncated: false, updatedAt: null },
  sensitive: { loading: false, error: '', count: 0, truncated: false, updatedAt: null },
  transport: { loading: false, error: '', count: 0, truncated: false, updatedAt: null },
  protected: { loading: false, error: '', count: 0, truncated: false, updatedAt: null },
  residential: { loading: false, error: '', count: 0, truncated: false, updatedAt: null }
})

const emptyFeatures = (): Record<OsmLayerId, GeoJsonFeature[]> => ({
  airspace: [],
  airports: [],
  obstacles: [],
  sensitive: [],
  transport: [],
  protected: [],
  residential: []
})

const boundsKey = (bounds: OverlayBounds): string => [
  bounds.minLat,
  bounds.minLon,
  bounds.maxLat,
  bounds.maxLon
].map(value => value.toFixed(3)).join(',')

export const useOsmOverlays = () => {
  const enabled = reactive<Record<OsmLayerId, boolean>>(emptyEnabled())
  const state = reactive<Record<OsmLayerId, OverlayState>>(emptyState())
  const features = ref<Record<OsmLayerId, GeoJsonFeature[]>>(emptyFeatures())

  let controller: AbortController | null = null
  let cacheKey = ''
  let cacheAt = 0

  const activeIds = computed(() => OSM_LAYER_IDS.filter(id => enabled[id]))
  const activeCount = computed(() => activeIds.value.length)

  const restorePrefs = () => {
    if (!import.meta.client) return
    try {
      const raw = localStorage.getItem(OSM_LAYER_PREF_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<Record<OsmLayerId, unknown>>
      for (const id of OSM_LAYER_IDS) {
        enabled[id] = parsed[id] === true
      }
    } catch {
      // ignore broken preferences
    }
  }

  const persistPrefs = () => {
    if (!import.meta.client) return
    try {
      const payload: Partial<Record<OsmLayerId, boolean>> = {}
      for (const id of OSM_LAYER_IDS) payload[id] = enabled[id]
      localStorage.setItem(OSM_LAYER_PREF_KEY, JSON.stringify(payload))
    } catch {
      // storage unavailable, preferences are best-effort
    }
  }

  const resetLayer = (id: OsmLayerId) => {
    state[id].loading = false
    state[id].error = ''
    state[id].count = 0
    state[id].truncated = false
    state[id].updatedAt = null
    features.value = { ...features.value, [id]: [] }
  }

  const clear = (id: OsmLayerId) => {
    resetLayer(id)
  }

  const clearAll = () => {
    controller?.abort()
    controller = null
    cacheKey = ''
    cacheAt = 0
    for (const id of OSM_LAYER_IDS) resetLayer(id)
  }

  const load = async (bounds: OverlayBounds, zoom: number, force = false): Promise<void> => {
    if (!import.meta.client) return

    const active = activeIds.value
    const eligible: OsmLayerId[] = []

    for (const id of active) {
      const meta = OSM_LAYER_META[id]
      if (zoom < meta.minZoom) {
        state[id].loading = false
        state[id].error = `Zoom in to level ${meta.minZoom} or closer to load ${meta.label.toLowerCase()}.`
        state[id].count = 0
        state[id].truncated = false
        state[id].updatedAt = null
        features.value = { ...features.value, [id]: [] }
      } else {
        state[id].error = ''
        eligible.push(id)
      }
    }

    if (!eligible.length) {
      controller?.abort()
      controller = null
      return
    }

    const key = `${eligible.slice().sort().join(',')}|${boundsKey(bounds)}`
    const now = Date.now()
    if (!force && key === cacheKey && now - cacheAt < CACHE_TTL_MS) return

    controller?.abort()
    const abort = new AbortController()
    controller = abort
    let timedOut = false
    const timeout = setTimeout(() => {
      timedOut = true
      abort.abort()
    }, REQUEST_TIMEOUT_MS)

    for (const id of eligible) {
      state[id].loading = true
      state[id].error = ''
    }

    try {
      const bbox = [bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon].join(',')
      const elements = await fetchOverpass(buildOverpassQuery(eligible, bbox), abort.signal)
      if (abort.signal.aborted) return

      const grouped = emptyFeatures()
      for (const element of elements) {
        const tags = element.tags ?? {}
        const matched = classifyOsmTags(tags).filter(id => eligible.includes(id))
        if (!matched.length) continue

        for (const id of matched) {
          if (grouped[id].length >= MAX_FEATURES_PER_LAYER) continue
          const feature = osmElementFeature(element as OsmElement, id === 'airports')
          if (feature) grouped[id].push(feature)
        }
      }

      const globallyTruncated = elements.length >= 2000
      for (const id of eligible) {
        const list = grouped[id]
        features.value = { ...features.value, [id]: list }
        state[id].count = list.length
        state[id].truncated = globallyTruncated || list.length >= MAX_FEATURES_PER_LAYER
        state[id].updatedAt = Date.now()
        state[id].error = ''
      }
      cacheKey = key
      cacheAt = now
    } catch (caught) {
      if (controller !== abort) return
      if (abort.signal.aborted && !timedOut) return
      const message = timedOut
        ? 'Map data request timed out. Zoom in and retry.'
        : caught instanceof Error ? caught.message : 'Unable to load map data.'
      for (const id of eligible) {
        state[id].error = message
        state[id].count = 0
        state[id].truncated = false
        features.value = { ...features.value, [id]: [] }
      }
    } finally {
      clearTimeout(timeout)
      if (controller === abort) {
        controller = null
        for (const id of eligible) state[id].loading = false
      }
    }
  }

  return {
    enabled,
    state,
    features,
    activeIds,
    activeCount,
    restorePrefs,
    persistPrefs,
    load,
    clear,
    clearAll
  }
}
