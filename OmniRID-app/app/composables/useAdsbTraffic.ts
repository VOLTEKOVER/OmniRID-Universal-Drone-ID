/**
 * Live ADS-B / MLAT traffic from the AvioADSB community API.
 *
 * The endpoint is CORS-enabled and does not require a key. The anonymous tier
 * allows 100 requests per day, so automatic refreshes are throttled to one
 * request every 15 minutes and only run while the layer is enabled.
 */
export interface AdsbAircraft {
  hex: string
  flight?: string
  r?: string
  t?: string
  desc?: string
  ownOp?: string
  alt_baro?: number | string
  alt_geom?: number | string
  gs?: number
  track?: number
  squawk?: string
  category?: string
  lat: number
  lon: number
  dst?: number
  seen_pos?: number
}

interface AdsbResponse {
  ac?: AdsbAircraft[]
  now?: number
  msg?: string
}

const ENDPOINT = 'https://avioadsb.org/v1'
const REQUEST_TIMEOUT_MS = 20_000
const MIN_INTERVAL_MS = 15 * 60_000
const SERVER_COOLDOWN_MS = 10_000
const PREF_KEY = 'omnirid:dashboard-adsb'
const MAX_AIRCRAFT = 150

export const ADSB_ATTRIBUTION = 'Data: AvioADSB (CC BY-NC 4.0)'

export const useAdsbTraffic = () => {
  const enabled = ref(false)
  const loading = ref(false)
  const error = ref('')
  const aircraft = ref<AdsbAircraft[]>([])
  const updatedAt = ref<number | null>(null)

  let controller: AbortController | null = null
  let lastFetchAt = 0

  const restorePrefs = () => {
    if (!import.meta.client) return
    try {
      enabled.value = localStorage.getItem(PREF_KEY) === '1'
    } catch {
      // storage unavailable
    }
  }

  const persistPrefs = () => {
    if (!import.meta.client) return
    try {
      localStorage.setItem(PREF_KEY, enabled.value ? '1' : '0')
    } catch {
      // storage unavailable
    }
  }

  const clear = () => {
    controller?.abort()
    controller = null
    loading.value = false
    error.value = ''
    aircraft.value = []
    updatedAt.value = null
  }

  const fetchTraffic = async (center: { lat: number, lng: number }, radiusNm = 100, force = false): Promise<void> => {
    if (!import.meta.client) return
    if (!Number.isFinite(center.lat) || !Number.isFinite(center.lng)) return

    const now = Date.now()
    if (!force && now - lastFetchAt < MIN_INTERVAL_MS) return
    if (now - lastFetchAt < SERVER_COOLDOWN_MS) return
    lastFetchAt = now

    controller?.abort()
    const abort = new AbortController()
    controller = abort
    loading.value = true
    error.value = ''

    const timeout = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS)

    try {
      const radius = Math.min(250, Math.max(10, Math.round(radiusNm)))
      const url = `${ENDPOINT}/point/${center.lat.toFixed(4)}/${center.lng.toFixed(4)}/${radius}`
      const response = await fetch(url, { signal: abort.signal, headers: { accept: 'application/json' } })
      if (!response.ok) {
        if (response.status === 429) throw new Error('ADS-B rate limit reached. Wait a few seconds and retry.')
        throw new Error(`ADS-B service returned HTTP ${response.status}.`)
      }
      const payload = await response.json() as AdsbResponse
      if (payload.msg && !/no\s*error/i.test(payload.msg) && /error|fail|denied|limit/i.test(payload.msg)) {
        throw new Error(payload.msg)
      }
      const list = (payload.ac ?? [])
        .filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lon))
        .sort((a, b) => (a.dst ?? Infinity) - (b.dst ?? Infinity))
        .slice(0, MAX_AIRCRAFT)
      aircraft.value = list
      updatedAt.value = Date.now()
    } catch (caught) {
      if (controller !== abort) return
      if (abort.signal.aborted) {
        error.value = 'ADS-B request timed out. Retry in a moment.'
        return
      }
      error.value = caught instanceof Error ? caught.message : 'Unable to load ADS-B traffic.'
    } finally {
      clearTimeout(timeout)
      if (controller === abort) {
        controller = null
        loading.value = false
      }
    }
  }

  return {
    enabled,
    loading,
    error,
    aircraft,
    updatedAt,
    restorePrefs,
    persistPrefs,
    fetchTraffic,
    clear
  }
}
