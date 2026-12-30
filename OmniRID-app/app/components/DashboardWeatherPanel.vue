<script setup lang="ts">
import { fetchOverpass, type OsmElement } from '~/utils/osm'
import {
  compassPoint,
  formatClock,
  lightQuality,
  shadowInfo,
  solarPosition,
  sunTimes
} from '~/utils/solar'

const props = defineProps<{
  position: { lat: number, lng: number } | null
  center: { lat: number, lng: number }
  altitudeMsl: number | null
  altitudeAgl: number | null
  source: 'drone' | 'map' | 'picked'
}>()

const emit = defineEmits<{ close: [], pickPoint: [], clearPoint: [] }>()

interface WeatherPayload {
  elevation?: number
  current?: Record<string, unknown>
}

interface KpRow {
  time_tag: string
  Kp: number
}

interface KpEntry {
  time: string
  value: number
}

const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast'
const KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'
const MET_URL = 'https://api.met.no/weatherapi/tafmetar/1.0/'
const WEATHER_TTL_MS = 5 * 60_000
const KP_TTL_MS = 15 * 60_000
const STATION_TTL_MS = 10 * 60_000
const WEATHER_FIELDS = [
  'temperature_2m',
  'precipitation',
  'cloud_cover',
  'visibility',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'weather_code',
  'wind_speed_850hPa',
  'wind_direction_850hPa',
  'wind_speed_700hPa',
  'wind_direction_700hPa',
  'wind_speed_500hPa',
  'wind_direction_500hPa'
]

const ALOFT_LEVELS = [
  { hpa: 850, altitude: '~1,500 m' },
  { hpa: 700, altitude: '~3,000 m' },
  { hpa: 500, altitude: '~5,500 m' }
]

const reference = computed(() => props.position ?? props.center)
const hasReference = computed(() => {
  const point = reference.value
  return Number.isFinite(point.lat)
    && Number.isFinite(point.lng)
    && (Math.abs(point.lat) > 0.0001 || Math.abs(point.lng) > 0.0001)
})
const refKey = computed(() => {
  const point = reference.value
  return `${point.lat.toFixed(2)},${point.lng.toFixed(2)}`
})
const pointLabel = computed(() => {
  if (props.source === 'picked') return 'selected map point'
  if (props.source === 'drone') return 'drone position'
  return 'map center'
})

const weather = ref<WeatherPayload | null>(null)
const weatherLoading = ref(false)
const weatherError = ref('')
const weatherUpdatedAt = ref<number | null>(null)
let weatherKey = ''
let weatherCacheAt = 0
let weatherController: AbortController | null = null

const kpHistory = ref<KpEntry[]>([])
const kpLoading = ref(false)
const kpError = ref('')
const kpUpdatedAt = ref<number | null>(null)
let kpCacheAt = 0
let kpController: AbortController | null = null

const stationIcao = ref('')
const manualIcao = ref('')
const icaoInput = ref('')
const stationLoading = ref(false)
const stationError = ref('')
const metar = ref('')
const taf = ref('')
const metarError = ref('')
const tafError = ref('')
let stationKey = ''
let stationCacheAt = 0
let stationController: AbortController | null = null
let reportsController: AbortController | null = null

const { externalDataEnabled } = useExternalData()

const online = ref(true)
const connection = ref<{ effectiveType?: string, downlink?: number, rtt?: number, saveData?: boolean }>({})
const connectionSupported = ref(false)
let weatherTimer: ReturnType<typeof setInterval> | null = null
const now = ref(new Date())
let clockTimer: ReturnType<typeof setInterval> | null = null

const num = (value: unknown): number | null => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const current = (key: string): number | null => num(weather.value?.current?.[key])

const formatTime = (value: number | null): string => {
  if (!value) return ''
  return new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

const formatKpTime = (value: string): string => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const msToKt = (value: number | null): string =>
  value === null ? '—' : `${(value * 1.94384).toFixed(0)} kt`

const windSpeed = computed(() => current('wind_speed_10m'))
const windGust = computed(() => current('wind_gusts_10m'))
const windDirection = computed(() => current('wind_direction_10m'))
const temperature = computed(() => current('temperature_2m'))
const precipitation = computed(() => current('precipitation'))
const cloudCover = computed(() => current('cloud_cover'))
const visibility = computed(() => current('visibility'))
const weatherCode = computed(() => current('weather_code'))

const compass = (direction: number | null): string => {
  if (direction === null) return '—'
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return points[Math.round(((direction % 360) / 45)) % 8] ?? '—'
}

const describeWeather = (code: number | null): { label: string, icon: string } => {
  if (code === null) return { label: 'Unavailable', icon: 'i-lucide-cloud-off' }
  if (code === 0) return { label: 'Clear sky', icon: 'i-lucide-sun' }
  if (code <= 2) return { label: 'Partly cloudy', icon: 'i-lucide-cloud-sun' }
  if (code === 3) return { label: 'Overcast', icon: 'i-lucide-cloud' }
  if (code === 45 || code === 48) return { label: 'Fog', icon: 'i-lucide-cloud-fog' }
  if (code >= 51 && code <= 57) return { label: 'Drizzle', icon: 'i-lucide-cloud-drizzle' }
  if (code >= 61 && code <= 67) return { label: 'Rain', icon: 'i-lucide-cloud-rain' }
  if (code >= 71 && code <= 77) return { label: 'Snow', icon: 'i-lucide-cloud-snow' }
  if (code >= 80 && code <= 82) return { label: 'Rain showers', icon: 'i-lucide-cloud-rain-wind' }
  if (code >= 85 && code <= 86) return { label: 'Snow showers', icon: 'i-lucide-cloud-snow' }
  if (code >= 95) return { label: 'Thunderstorm', icon: 'i-lucide-cloud-lightning' }
  return { label: 'Variable', icon: 'i-lucide-cloud' }
}

const weatherDescription = computed(() => describeWeather(weatherCode.value))

const terrainElevation = computed(() => num(weather.value?.elevation))
const estimatedAgl = computed(() => {
  if (props.altitudeMsl !== null && terrainElevation.value !== null) {
    return props.altitudeMsl - terrainElevation.value
  }
  if (props.altitudeAgl !== null) return props.altitudeAgl
  return null
})
const estimatedMsl = computed(() => {
  if (props.altitudeMsl !== null) return props.altitudeMsl
  if (props.altitudeAgl !== null && terrainElevation.value !== null) {
    return props.altitudeAgl + terrainElevation.value
  }
  return null
})

const sunPosition = computed(() => hasReference.value
  ? solarPosition(now.value, reference.value.lat, reference.value.lng)
  : null)
const sunTime = computed(() => hasReference.value
  ? sunTimes(now.value, reference.value.lat, reference.value.lng)
  : null)
const shadow = computed(() => sunPosition.value ? shadowInfo(sunPosition.value) : null)
const light = computed(() => sunPosition.value ? lightQuality(sunPosition.value.elevation) : null)
const sunAzimuthLabel = computed(() => sunPosition.value
  ? `${Math.round(sunPosition.value.azimuth)}° ${compassPoint(sunPosition.value.azimuth)}`
  : '—')
const sunElevationLabel = computed(() => sunPosition.value ? `${sunPosition.value.elevation.toFixed(1)}°` : '—')
const shadowLengthLabel = computed(() => {
  if (!shadow.value?.lengthRatio) return '—'
  const ratio = shadow.value.lengthRatio
  return ratio >= 10 ? `${ratio.toFixed(0)}× height` : `${ratio.toFixed(1)}× height`
})
const shadowDirectionLabel = computed(() => shadow.value?.direction === null || shadow.value?.direction === undefined
  ? '—'
  : `${Math.round(shadow.value.direction)}° ${compassPoint(shadow.value.direction)}`)
const daylightLabel = computed(() => {
  if (!sunTime.value?.daylightMinutes) return 'Polar day/night'
  const minutes = Math.round(sunTime.value.daylightMinutes)
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
})

const latestKp = computed<KpEntry | null>(() => kpHistory.value.at(-1) ?? null)
const kpStatus = computed(() => {
  const value = latestKp.value?.value
  if (value === undefined) return { label: 'Unavailable', color: 'text-muted', bar: 'bg-muted' }
  if (value >= 5) return { label: 'Geomagnetic storm', color: 'text-error', bar: 'bg-error' }
  if (value >= 4) return { label: 'Active', color: 'text-warning', bar: 'bg-warning' }
  return { label: 'Quiet', color: 'text-success', bar: 'bg-success' }
})
const kpBarHeight = (value: number): string => `${Math.max(8, Math.round(Math.min(9, value) / 9 * 100))}%`
const kpBarColor = (value: number): string => value >= 5 ? 'bg-error' : value >= 4 ? 'bg-warning' : 'bg-success'

const connectionLabel = computed(() => {
  if (!online.value) return 'Offline'
  if (!connectionSupported.value) return 'Online'
  return connection.value.effectiveType ? `Online · ${connection.value.effectiveType.toUpperCase()}` : 'Online'
})

const radioStatus = computed(() => {
  if (!online.value) {
    return {
      label: 'No internet from this device',
      detail: 'Network Remote ID relay, live map updates and cloud telemetry are unavailable until the link returns.',
      tone: 'text-error',
      icon: 'i-lucide-wifi-off'
    }
  }
  const quality = (connection.value.effectiveType ?? '').toLowerCase()
  if (quality === 'slow-2g' || quality === '2g') {
    return {
      label: 'Weak mobile data',
      detail: 'Expect delayed updates and dropped Network Remote ID or telemetry sessions. Keep a direct radio link as the primary control path.',
      tone: 'text-warning',
      icon: 'i-lucide-signal-low'
    }
  }
  if (quality === '3g') {
    return {
      label: 'Limited mobile data',
      detail: 'Suitable for low-rate telemetry but video, map tiles and live tracking may stutter.',
      tone: 'text-warning',
      icon: 'i-lucide-signal-medium'
    }
  }
  if (quality === '4g' || quality === '5g') {
    return {
      label: 'Mobile data suitable for Network RID',
      detail: 'The current device connection looks adequate for Network Remote ID relay and cloud telemetry. Coverage at altitude can differ from the ground.',
      tone: 'text-success',
      icon: 'i-lucide-signal-high'
    }
  }
  return {
    label: connectionSupported.value ? 'Connection details available' : 'Coverage details unavailable',
    detail: 'The browser does not estimate coverage at the selected point. Verify the operator map for the flight area and altitude.',
    tone: 'text-muted',
    icon: 'i-lucide-radio'
  }
})

const refreshNetwork = () => {
  if (!import.meta.client) return
  online.value = navigator.onLine
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string, downlink?: number, rtt?: number, saveData?: boolean }
  }
  connectionSupported.value = Boolean(nav.connection)
  if (nav.connection) {
    connection.value = {
      effectiveType: nav.connection.effectiveType,
      downlink: nav.connection.downlink,
      rtt: nav.connection.rtt,
      saveData: nav.connection.saveData
    }
  }
}

const fetchText = async (url: string, signal: AbortSignal): Promise<string> => {
  const response = await fetch(url, { signal, headers: { accept: 'text/plain' } })
  if (!response.ok) throw new Error(`Service returned HTTP ${response.status}.`)
  return response.text()
}

const latestReportLine = (text: string): string => {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  return lines.at(-1) ?? ''
}

const loadWeather = async (force = false) => {
  if (!import.meta.client || !externalDataEnabled.value || !hasReference.value) return
  const point = reference.value
  const key = `${point.lat.toFixed(2)},${point.lng.toFixed(2)}`
  const now = Date.now()
  if (!force && key === weatherKey && now - weatherCacheAt < WEATHER_TTL_MS) return

  weatherController?.abort()
  const abort = new AbortController()
  weatherController = abort
  weatherLoading.value = true
  weatherError.value = ''
  const timeout = setTimeout(() => abort.abort(), 15_000)

  try {
    const url = new URL(WEATHER_URL)
    url.searchParams.set('latitude', point.lat.toFixed(4))
    url.searchParams.set('longitude', point.lng.toFixed(4))
    url.searchParams.set('current', WEATHER_FIELDS.join(','))
    url.searchParams.set('wind_speed_unit', 'ms')
    url.searchParams.set('timezone', 'UTC')
    url.searchParams.set('forecast_days', '1')
    const response = await fetch(url, { signal: abort.signal })
    if (!response.ok) throw new Error(`Weather service returned HTTP ${response.status}.`)
    weather.value = await response.json() as WeatherPayload
    weatherKey = key
    weatherCacheAt = Date.now()
    weatherUpdatedAt.value = Date.now()
  } catch (caught) {
    if (weatherController !== abort) return
    weatherError.value = abort.signal.aborted
      ? 'Weather request timed out.'
      : caught instanceof Error ? caught.message : 'Unable to load weather.'
  } finally {
    clearTimeout(timeout)
    if (weatherController === abort) {
      weatherController = null
      weatherLoading.value = false
    }
  }
}

const loadKp = async (force = false) => {
  if (!import.meta.client || !externalDataEnabled.value) return
  const now = Date.now()
  if (!force && kpHistory.value.length && now - kpCacheAt < KP_TTL_MS) return

  kpController?.abort()
  const abort = new AbortController()
  kpController = abort
  kpLoading.value = true
  kpError.value = ''
  const timeout = setTimeout(() => abort.abort(), 15_000)

  try {
    const response = await fetch(KP_URL, { signal: abort.signal })
    if (!response.ok) throw new Error(`Kp service returned HTTP ${response.status}.`)
    const rows = await response.json() as KpRow[]
    const valid = rows
      .map(row => ({ time: row.time_tag, value: Number(row.Kp) }))
      .filter(row => Number.isFinite(row.value))
      .slice(-12)
    kpHistory.value = valid
    kpCacheAt = Date.now()
    kpUpdatedAt.value = Date.now()
  } catch (caught) {
    if (kpController !== abort) return
    kpError.value = abort.signal.aborted
      ? 'Kp request timed out.'
      : caught instanceof Error ? caught.message : 'Unable to load the Kp index.'
  } finally {
    clearTimeout(timeout)
    if (kpController === abort) {
      kpController = null
      kpLoading.value = false
    }
  }
}

const haversine = (aLat: number, aLng: number, bLat: number, bLng: number): number => {
  const toRadians = (degrees: number) => degrees * Math.PI / 180
  const dLat = toRadians(bLat - aLat)
  const dLng = toRadians(bLng - aLng)
  const lat1 = toRadians(aLat)
  const lat2 = toRadians(bLat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

const loadReports = async (icao: string) => {
  if (!externalDataEnabled.value) return
  reportsController?.abort()
  const abort = new AbortController()
  reportsController = abort
  metarError.value = ''
  tafError.value = ''
  metar.value = ''
  taf.value = ''
  const timeout = setTimeout(() => abort.abort(), 20_000)

  try {
    const [metarText, tafText] = await Promise.all([
      fetchText(`${MET_URL}?content=metar&content_type=text/plain&icao=${encodeURIComponent(icao)}`, abort.signal),
      fetchText(`${MET_URL}?content=taf&content_type=text/plain&icao=${encodeURIComponent(icao)}`, abort.signal)
    ])
    metar.value = latestReportLine(metarText)
    taf.value = latestReportLine(tafText)
    if (!metar.value) metarError.value = `No METAR available for ${icao}.`
    if (!taf.value) tafError.value = `No TAF available for ${icao}.`
  } catch (caught) {
    if (reportsController !== abort) return
    const message = abort.signal.aborted
      ? 'Aerodrome report request timed out.'
      : caught instanceof Error ? caught.message : 'Unable to load METAR/TAF.'
    metarError.value = message
    tafError.value = message
  } finally {
    clearTimeout(timeout)
    if (reportsController === abort) reportsController = null
  }
}

const detectStation = async (): Promise<string> => {
  if (!externalDataEnabled.value || !hasReference.value) return ''
  const point = reference.value
  const key = `${point.lat.toFixed(1)},${point.lng.toFixed(1)}`
  if (key === stationKey && Date.now() - stationCacheAt < STATION_TTL_MS) {
    return stationIcao.value
  }

  if (stationController) stationController.abort()
  const abort = new AbortController()
  stationController = abort
  const timeout = setTimeout(() => abort.abort(), 35_000)

  try {
    const query = `[out:json][timeout:25];(nwr["aeroway"="aerodrome"]["icao"](around:40000,${point.lat},${point.lng}););out center tags 10;`
    const elements = await fetchOverpass(query, abort.signal)
    let best: { icao: string, distance: number } | null = null
    for (const element of elements as OsmElement[]) {
      const icao = (element.tags?.icao ?? '').trim().toUpperCase()
      if (!/^[A-Z0-9]{4}$/.test(icao)) continue
      const lat = Number(element.lat ?? element.center?.lat)
      const lon = Number(element.lon ?? element.center?.lon)
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
      const distance = haversine(point.lat, point.lng, lat, lon)
      if (!best || distance < best.distance) best = { icao, distance }
    }
    stationKey = key
    stationCacheAt = Date.now()
    stationIcao.value = best?.icao ?? ''
    if (!best) stationError.value = 'No airport with an ICAO code found within 40 km. Enter one manually.'
    else stationError.value = ''
    return stationIcao.value
  } catch (caught) {
    if (stationController !== abort) return stationIcao.value
    stationError.value = abort.signal.aborted
      ? 'Airport lookup timed out. Enter an ICAO code manually.'
      : caught instanceof Error ? caught.message : 'Unable to find the nearest airport.'
    return stationIcao.value
  } finally {
    clearTimeout(timeout)
    if (stationController === abort) stationController = null
  }
}

const loadStation = async (force = false) => {
  if (!import.meta.client || !hasReference.value) return
  stationLoading.value = true
  stationError.value = ''

  try {
    let icao = manualIcao.value
    if (!icao) {
      icao = force ? await detectStation() : stationIcao.value || await detectStation()
    }
    stationIcao.value = icao
    if (!icao) return
    await loadReports(icao)
  } finally {
    stationLoading.value = false
  }
}

const applyIcao = () => {
  const code = icaoInput.value.trim().toUpperCase()
  if (!/^[A-Z0-9]{4}$/.test(code)) {
    stationError.value = 'Enter a 4-character ICAO code, for example LIRF.'
    return
  }
  manualIcao.value = code
  stationError.value = ''
  stationKey = ''
  stationCacheAt = 0
  stationIcao.value = code
  void loadReports(code)
}

const useAutoStation = () => {
  manualIcao.value = ''
  icaoInput.value = ''
  stationKey = ''
  stationCacheAt = 0
  void loadStation(true)
}

const refreshAll = (force = true) => {
  void loadWeather(force)
  void loadKp(force)
  void loadStation(force)
  refreshNetwork()
}

onMounted(() => {
  window.addEventListener('online', refreshNetwork)
  window.addEventListener('offline', refreshNetwork)
  refreshNetwork()
  refreshAll(false)
  clockTimer = setInterval(() => {
    now.value = new Date()
  }, 60_000)
  weatherTimer = setInterval(() => {
    if (externalDataEnabled.value) refreshAll(true)
  }, 10 * 60_000)
})

watch(refKey, () => {
  if (!externalDataEnabled.value || !hasReference.value) return
  void loadWeather(false)
})

watch(externalDataEnabled, (allowed) => {
  if (allowed) {
    refreshAll(true)
    return
  }
  weatherController?.abort()
  kpController?.abort()
  stationController?.abort()
  reportsController?.abort()
  weatherController = null
  kpController = null
  stationController = null
  reportsController = null
  weather.value = null
  weatherUpdatedAt.value = null
  kpHistory.value = []
  kpUpdatedAt.value = null
  stationIcao.value = ''
  metar.value = ''
  taf.value = ''
  weatherLoading.value = false
  kpLoading.value = false
  stationLoading.value = false
})

onBeforeUnmount(() => {
  weatherController?.abort()
  kpController?.abort()
  stationController?.abort()
  reportsController?.abort()
  if (weatherTimer) clearInterval(weatherTimer)
  if (clockTimer) clearInterval(clockTimer)
  window.removeEventListener('online', refreshNetwork)
  window.removeEventListener('offline', refreshNetwork)
})
</script>

<template>
  <section
    class="pointer-events-auto flex max-h-[min(78dvh,52rem,calc(100dvh-6rem))] w-[min(23rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-default bg-default/95 shadow-xl"
    aria-label="Weather and environment"
  >
    <header class="flex items-center justify-between gap-2 border-b border-default px-3 py-2">
      <div class="flex min-w-0 items-center gap-2">
        <UIcon name="i-lucide-cloud-sun" class="size-4 text-primary" aria-hidden="true" />
        <h2 class="truncate text-sm font-semibold text-highlighted">
          Weather & environment
        </h2>
      </div>
      <div class="flex items-center gap-1">
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-crosshair"
          aria-label="Pick weather point on map"
          title="Pick a point on the map for local weather"
          @click="emit('pickPoint')"
        />
        <UButton
          v-if="source === 'picked'"
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-map-pin-off"
          aria-label="Clear selected weather point"
          title="Clear selected point"
          @click="emit('clearPoint')"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-refresh-cw"
          aria-label="Refresh weather and aerodrome reports"
          :loading="weatherLoading || kpLoading || stationLoading"
          @click="refreshAll(true)"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-x"
          aria-label="Close weather panel"
          @click="emit('close')"
        />
      </div>
    </header>

    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 text-xs">
      <ExternalDataGate compact />
      <p class="text-[10px] leading-4 text-muted">
        Conditions at the {{ pointLabel }} · {{ reference.lat.toFixed(4) }}, {{ reference.lng.toFixed(4) }} · updated {{ formatTime(weatherUpdatedAt) || '—' }}
      </p>

      <section aria-labelledby="weather-conditions">
        <h3 id="weather-conditions" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Current conditions
        </h3>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <div class="flex items-center gap-2">
            <UIcon :name="weatherDescription.icon" class="size-5 text-primary" aria-hidden="true" />
            <div class="min-w-0">
              <p class="text-sm font-semibold text-highlighted">
                {{ weatherDescription.label }}
              </p>
              <p class="text-[10px] text-muted">
                {{ temperature === null ? '—' : `${temperature.toFixed(1)} °C` }}
                · feels like ground level
              </p>
            </div>
          </div>

          <dl class="mt-2 grid grid-cols-2 gap-2">
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Wind
              </dt>
              <dd class="flex items-center gap-1 font-mono text-highlighted">
                <UIcon
                  name="i-lucide-navigation"
                  class="size-3 text-primary"
                  :style="{ transform: `rotate(${(windDirection ?? 0) + 180}deg)` }"
                  aria-hidden="true"
                />
                {{ windSpeed === null ? '—' : `${windSpeed.toFixed(1)} m/s` }}
              </dd>
              <dd class="text-[10px] text-muted">
                from {{ windDirection === null ? '—' : `${Math.round(windDirection)}° ${compass(windDirection)}` }} · {{ msToKt(windSpeed) }}
              </dd>
            </div>
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Gusts
              </dt>
              <dd class="font-mono text-highlighted">
                {{ windGust === null ? '—' : `${windGust.toFixed(1)} m/s` }}
              </dd>
              <dd class="text-[10px] text-muted">
                {{ msToKt(windGust) }}
              </dd>
            </div>
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Visibility
              </dt>
              <dd class="font-mono text-highlighted">
                {{ visibility === null ? '—' : visibility >= 1000 ? `${(visibility / 1000).toFixed(0)} km` : `${Math.round(visibility)} m` }}
              </dd>
            </div>
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Cloud cover
              </dt>
              <dd class="font-mono text-highlighted">
                {{ cloudCover === null ? '—' : `${Math.round(cloudCover)} %` }}
              </dd>
            </div>
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Precipitation
              </dt>
              <dd class="font-mono text-highlighted">
                {{ precipitation === null ? '—' : `${precipitation.toFixed(2)} mm` }}
              </dd>
            </div>
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Data source
              </dt>
              <dd class="text-highlighted">
                Open-Meteo
              </dd>
            </div>
          </dl>
          <p v-if="weatherError" class="mt-1 text-[10px] text-warning" role="status">
            {{ weatherError }}
          </p>
        </div>
      </section>

      <section aria-labelledby="weather-aloft">
        <h3 id="weather-aloft" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Winds aloft
        </h3>
        <table class="w-full overflow-hidden rounded-lg border border-default text-left text-[10px]">
          <thead class="bg-elevated/40 text-muted">
            <tr>
              <th class="px-2 py-1 font-semibold">
                Level
              </th>
              <th class="px-2 py-1 font-semibold">
                Wind
              </th>
              <th class="px-2 py-1 font-semibold">
                Direction
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="level in ALOFT_LEVELS" :key="level.hpa">
              <td class="px-2 py-1 text-muted">
                {{ level.hpa }} hPa<br><span class="text-[9px]">{{ level.altitude }}</span>
              </td>
              <td class="px-2 py-1 font-mono text-highlighted">
                {{ current(`wind_speed_${level.hpa}hPa`) === null ? '—' : `${current(`wind_speed_${level.hpa}hPa`)!.toFixed(1)} m/s` }}
              </td>
              <td class="px-2 py-1 font-mono text-highlighted">
                {{ current(`wind_direction_${level.hpa}hPa`) === null ? '—' : `${Math.round(current(`wind_direction_${level.hpa}hPa`)!)}° ${compass(current(`wind_direction_${level.hpa}hPa`))}` }}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section aria-labelledby="weather-terrain">
        <h3 id="weather-terrain" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Terrain elevation & AGL
        </h3>
        <div class="grid grid-cols-3 gap-2 rounded-lg border border-default bg-elevated/20 p-2 text-center">
          <div>
            <p class="text-[9px] uppercase text-muted">
              Ground
            </p>
            <p class="font-mono text-sm text-highlighted">
              {{ terrainElevation === null ? '—' : `${Math.round(terrainElevation)} m` }}
            </p>
          </div>
          <div>
            <p class="text-[9px] uppercase text-muted">
              MSL
            </p>
            <p class="font-mono text-sm text-highlighted">
              {{ estimatedMsl === null ? '—' : `${Math.round(estimatedMsl)} m` }}
            </p>
          </div>
          <div>
            <p class="text-[9px] uppercase text-muted">
              AGL
            </p>
            <p class="font-mono text-sm text-highlighted">
              {{ estimatedAgl === null ? '—' : `${Math.round(estimatedAgl)} m` }}
            </p>
          </div>
        </div>
        <p class="mt-1 text-[10px] leading-4 text-muted">
          Ground elevation from the Open-Meteo DEM. AGL is estimated and does not include buildings, trees or obstacles.
        </p>
      </section>

      <section aria-labelledby="weather-sun">
        <h3 id="weather-sun" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Sun & shadows
        </h3>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2">
              <UIcon
                :name="sunPosition && sunPosition.elevation > 0 ? 'i-lucide-sun' : 'i-lucide-moon'"
                class="size-5"
                :class="sunPosition && sunPosition.elevation > 0 ? 'text-warning' : 'text-muted'"
                aria-hidden="true"
              />
              <div>
                <p class="text-sm font-semibold text-highlighted">
                  {{ light?.label ?? 'Unavailable' }}
                </p>
                <p class="text-[10px] text-muted">
                  {{ formatClock(now) }} local · elevation {{ sunElevationLabel }}
                </p>
              </div>
            </div>
            <span
              v-if="light"
              class="rounded px-1.5 py-0.5 text-[9px] font-semibold"
              :class="light.tone === 'warning' ? 'bg-warning/15 text-warning' : light.tone === 'good' ? 'bg-success/15 text-success' : 'bg-elevated text-muted'"
            >
              {{ light.tone === 'night' ? 'Night' : light.tone === 'warning' ? 'Low Sun' : light.tone === 'good' ? 'Good light' : 'Check light' }}
            </span>
          </div>

          <dl class="mt-2 grid grid-cols-2 gap-2">
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Sunrise / Sunset
              </dt>
              <dd class="font-mono text-highlighted">
                {{ formatClock(sunTime?.sunrise ?? null) }} / {{ formatClock(sunTime?.sunset ?? null) }}
              </dd>
              <dd class="text-[9px] text-muted">
                Daylight {{ daylightLabel }}
              </dd>
            </div>
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Sun azimuth
              </dt>
              <dd class="font-mono text-highlighted">
                {{ sunAzimuthLabel }}
              </dd>
              <dd class="text-[9px] text-muted">
                Clockwise from true north
              </dd>
            </div>
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Shadow length
              </dt>
              <dd class="font-mono text-highlighted">
                {{ shadowLengthLabel }}
              </dd>
            </div>
            <div class="rounded-md bg-default/60 px-2 py-1.5">
              <dt class="text-[10px] text-muted">
                Shadow direction
              </dt>
              <dd class="font-mono text-highlighted">
                {{ shadowDirectionLabel }}
              </dd>
            </div>
          </dl>

          <p v-if="sunPosition && sunPosition.elevation > 0 && sunPosition.elevation < 10" class="mt-1 text-[10px] leading-4 text-warning">
            Low Sun: long shadows and possible pilot glare. Check the approach direction and use a lens hood or monitor shade.
          </p>
          <p v-else-if="sunPosition && sunPosition.elevation >= 65" class="mt-1 text-[10px] leading-4 text-muted">
            High Sun: short shadows and flat light. Useful for mapping, less flattering for video and photogrammetry.
          </p>
          <p v-else-if="sunPosition && sunPosition.elevation <= 0" class="mt-1 text-[10px] leading-4 text-muted">
            The Sun is below the horizon. Use artificial light and check night-operation rules.
          </p>
          <p class="mt-1 text-[9px] leading-4 text-muted">
            Geometric Sun position for the selected point. Terrain and buildings can shade the site earlier.
          </p>
        </div>
      </section>

      <section aria-labelledby="weather-metar">
        <div class="mb-1 flex items-center justify-between gap-2">
          <h3 id="weather-metar" class="text-[10px] font-semibold uppercase tracking-wide text-muted">
            METAR & TAF
          </h3>
          <span v-if="stationIcao" class="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
            {{ stationIcao }}
          </span>
        </div>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <div class="flex flex-wrap items-center gap-1">
            <UInput
              v-model="icaoInput"
              size="xs"
              maxlength="4"
              placeholder="ICAO (auto)"
              class="w-24"
              aria-label="Airport ICAO code"
              @keyup.enter="applyIcao"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              label="Use"
              @click="applyIcao"
            />
            <UButton
              v-if="manualIcao"
              size="xs"
              color="neutral"
              variant="ghost"
              label="Auto"
              @click="useAutoStation"
            />
            <UIcon
              v-if="stationLoading"
              name="i-lucide-loader-circle"
              class="size-3 animate-spin text-primary"
              aria-label="Loading aerodrome reports"
            />
          </div>
          <p v-if="stationError" class="mt-1 text-[10px] text-warning" role="status">
            {{ stationError }}
          </p>
          <p v-else-if="stationIcao" class="mt-1 text-[10px] text-muted">
            {{ manualIcao ? 'Manual station' : 'Nearest airport with an ICAO code' }} · source MET Norway
          </p>

          <div class="mt-2">
            <p class="text-[10px] font-semibold text-muted">
              METAR
            </p>
            <pre v-if="metar" class="mt-0.5 whitespace-pre-wrap break-words font-mono text-[10px] leading-4 text-highlighted">{{ metar }}</pre>
            <p v-else class="text-[10px] text-muted">
              {{ metarError || 'No METAR loaded.' }}
            </p>
          </div>
          <div class="mt-2">
            <p class="text-[10px] font-semibold text-muted">
              TAF
            </p>
            <pre v-if="taf" class="mt-0.5 whitespace-pre-wrap break-words font-mono text-[10px] leading-4 text-highlighted">{{ taf }}</pre>
            <p v-else class="text-[10px] text-muted">
              {{ tafError || 'No TAF loaded.' }}
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="weather-kp">
        <h3 id="weather-kp" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Geomagnetic activity (Kp)
        </h3>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="font-mono text-xl font-semibold text-highlighted">
                {{ latestKp ? latestKp.value.toFixed(1) : '—' }}
              </p>
              <p class="text-[10px]" :class="kpStatus.color">
                {{ kpStatus.label }}
              </p>
              <p v-if="latestKp" class="text-[9px] text-muted">
                {{ formatKpTime(latestKp.time) }} UTC
              </p>
            </div>
            <div class="flex h-10 items-end gap-0.5" aria-hidden="true">
              <span
                v-for="entry in kpHistory"
                :key="entry.time"
                class="w-1.5 rounded-sm"
                :class="kpBarColor(entry.value)"
                :style="{ height: kpBarHeight(entry.value) }"
              />
            </div>
          </div>
          <p v-if="latestKp && latestKp.value >= 5" class="mt-1 text-[10px] text-error">
            Geomagnetic storm: possible GPS and compass interference. Verify navigation before flight.
          </p>
          <p v-else class="mt-1 text-[10px] leading-4 text-muted">
            Kp ≥ 5 can degrade GNSS positioning and compass accuracy.
          </p>
          <p v-if="kpError" class="text-[10px] text-warning" role="status">
            {{ kpError }}
          </p>
        </div>
      </section>

      <section aria-labelledby="weather-connectivity">
        <h3 id="weather-connectivity" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Radio & data coverage
        </h3>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <div class="flex items-start gap-2">
            <UIcon
              :name="radioStatus.icon"
              class="mt-0.5 size-4 shrink-0"
              :class="radioStatus.tone"
              aria-hidden="true"
            />
            <div class="min-w-0">
              <p class="text-highlighted">
                {{ radioStatus.label }}
              </p>
              <p class="mt-0.5 text-[10px] leading-4 text-muted">
                {{ radioStatus.detail }}
              </p>
            </div>
            <span class="ml-auto shrink-0 rounded bg-elevated px-1.5 py-0.5 text-[9px] font-semibold text-muted">
              {{ connectionLabel }}
            </span>
          </div>
          <p v-if="connectionSupported" class="mt-1 text-[10px] text-muted">
            Downlink {{ connection.downlink === undefined ? '—' : `${connection.downlink.toFixed(1)} Mbps` }}
            · RTT {{ connection.rtt === undefined ? '—' : `${connection.rtt} ms` }}
            <span v-if="connection.saveData"> · Data saver on</span>
          </p>
          <p v-else class="mt-1 text-[10px] text-muted">
            The browser does not expose cellular network details on this device.
          </p>
          <p class="mt-1 text-[10px] leading-4 text-muted">
            Tested at {{ reference.lat.toFixed(4) }}, {{ reference.lng.toFixed(4) }}. Network Remote ID and telemetry depend on mobile data; direct radio control and the aircraft's own broadcast are independent of this reading.
          </p>
          <div class="mt-2 flex flex-wrap gap-1">
            <UButton
              to="https://www.nperf.com/en/map/"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide-external-link"
            >
              nPerf coverage
            </UButton>
            <UButton
              to="https://www.opensignal.com/maps"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-external-link"
            >
              OpenSignal
            </UButton>
          </div>
          <p class="mt-1 text-[10px] leading-4 text-muted">
            The browser only reports the current device link. Live 4G/5G coverage tiles require a licensed dataset, so use the operator maps for the exact flight area and altitude.
          </p>
        </div>
      </section>

      <p class="text-[10px] leading-4 text-muted">
        Sources: Open-Meteo (weather, DEM), MET Norway (METAR/TAF), NOAA SWPC (Kp). Advisory only.
      </p>
    </div>
  </section>
</template>
