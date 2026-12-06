/**
 * Reactive loader for Italian UAS geographical zones.
 *
 * The upstream service is bbox based and caps the response, so callers should
 * only request a reasonably small viewport (the map enforces a minimum zoom).
 */
import {
  UAS_ALTITUDE_BANDS,
  UAS_ZONE_API_KEY,
  UAS_ZONE_ENDPOINT,
  filterZonesByAltitude,
  type UasAltitudeBand,
  type UasZoneCollection,
  type UasZoneFeature
} from '~/config/uasZones'

export interface UasZoneBounds {
  minLat: number
  minLon: number
  maxLat: number
  maxLon: number
}

const PREF_ENABLED = 'omnirid:uas-zones-enabled'
const PREF_ALTITUDE = 'omnirid:uas-zones-altitude'
const CACHE_TTL_MS = 60_000
const MAX_ZONES = 200

export const useUasZones = () => {
  const enabled = ref(false)
  const altitudeBand = ref<UasAltitudeBand>(120)
  const zones = ref<UasZoneFeature[]>([])
  const loading = ref(false)
  const error = ref('')
  const truncated = ref(false)
  const updatedAt = ref<number | null>(null)

  let controller: AbortController | null = null
  let cacheKey = ''
  let cacheAt = 0

  const visibleZones = computed(() => filterZonesByAltitude(zones.value, altitudeBand.value))

  const restorePrefs = () => {
    if (!import.meta.client) return
    try {
      enabled.value = localStorage.getItem(PREF_ENABLED) === '1'
      const raw = Number(localStorage.getItem(PREF_ALTITUDE))
      if (UAS_ALTITUDE_BANDS.includes(raw as UasAltitudeBand)) altitudeBand.value = raw as UasAltitudeBand
    } catch {
      /* storage unavailable, keep defaults */
    }
  }

  const persistPrefs = () => {
    if (!import.meta.client) return
    try {
      localStorage.setItem(PREF_ENABLED, enabled.value ? '1' : '0')
      localStorage.setItem(PREF_ALTITUDE, String(altitudeBand.value))
    } catch {
      /* storage unavailable, preferences are best-effort */
    }
  }

  const fetchZones = async (bounds: UasZoneBounds, force = false): Promise<void> => {
    if (!import.meta.client) return
    const key = [bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon]
      .map(value => value.toFixed(3))
      .join(',')
    const now = Date.now()
    if (!force && key === cacheKey && now - cacheAt < CACHE_TTL_MS) return

    controller?.abort()
    const abort = new AbortController()
    controller = abort
    loading.value = true
    error.value = ''
    const timeout = setTimeout(() => abort.abort(), 15_000)

    const url = new URL(UAS_ZONE_ENDPOINT)
    url.searchParams.set('bbox', [bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon].join(','))

    try {
      const response = await fetch(url, {
        headers: { 'x-api-key': UAS_ZONE_API_KEY },
        signal: abort.signal
      })
      if (!response.ok) throw new Error(`UAS zone service: HTTP ${response.status}`)
      const payload = await response.json() as UasZoneCollection
      if (!Array.isArray(payload?.features)) throw new Error('Invalid UAS zone response.')
      zones.value = payload.features.filter(feature => feature?.geometry?.type === 'Polygon' || feature?.geometry?.type === 'MultiPolygon')
      truncated.value = payload.truncated === true || payload.features.length >= MAX_ZONES
      updatedAt.value = Date.now()
      cacheKey = key
      cacheAt = now
    } catch (caught) {
      if (abort.signal.aborted) {
        if (loading.value && controller === abort) error.value = 'UAS zone request timed out. Retry or zoom in.'
        return
      }
      error.value = caught instanceof Error ? caught.message : 'Could not load UAS zones.'
      zones.value = []
      truncated.value = false
    } finally {
      clearTimeout(timeout)
      if (controller === abort) {
        controller = null
        loading.value = false
      }
    }
  }

  const clear = () => {
    controller?.abort()
    controller = null
    loading.value = false
    error.value = ''
    truncated.value = false
    zones.value = []
    cacheKey = ''
    cacheAt = 0
  }

  return {
    enabled,
    altitudeBand,
    zones,
    visibleZones,
    loading,
    error,
    truncated,
    updatedAt,
    restorePrefs,
    persistPrefs,
    fetchZones,
    clear
  }
}
