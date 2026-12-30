<script setup lang="ts">
import {
  fetchTerrainProfile,
  formatDistance,
  routeDistance,
  type RoutePoint,
  type TerrainSample
} from '~/utils/terrain'

const props = defineProps<{
  points: RoutePoint[]
  altitudeAgl: number
  planning: boolean
  hasDronePosition: boolean
}>()

const emit = defineEmits<{
  'close': []
  'undo': []
  'clear': []
  'fit': []
  'usePosition': []
  'removePoint': [index: number]
  'exportGpx': []
  'update:altitudeAgl': [value: number]
}>()

const ALTITUDE_PRESETS = [30, 50, 90, 120]
const CHART_WIDTH = 360
const CHART_HEIGHT = 156
const PADDING = { left: 38, right: 10, top: 12, bottom: 24 }

const { externalDataEnabled } = useExternalData()

const profile = ref<TerrainSample[]>([])
const loading = ref(false)
const error = ref('')
const flightMode = ref<'agl' | 'msl'>('agl')
const refreshTick = ref(0)
let controller: AbortController | null = null
let timer: ReturnType<typeof setTimeout> | null = null

const totalDistance = computed(() => routeDistance(props.points))
const altitude = computed(() => Math.max(0, Math.round(props.altitudeAgl)))
const hasRoute = computed(() => props.points.length >= 2)

const startGround = computed(() => profile.value[0]?.elevationM ?? null)
const plannedElevation = (sample: TerrainSample): number => {
  if (flightMode.value === 'agl') return sample.elevationM + altitude.value
  const base = (startGround.value ?? 0) + altitude.value
  return base
}
const clearances = computed(() => profile.value.map(sample => plannedElevation(sample) - sample.elevationM))
const minClearance = computed(() => clearances.value.length ? Math.min(...clearances.value) : null)
const maxClearance = computed(() => clearances.value.length ? Math.max(...clearances.value) : null)
const groundMin = computed(() => profile.value.length ? Math.min(...profile.value.map(sample => sample.elevationM)) : null)
const groundMax = computed(() => profile.value.length ? Math.max(...profile.value.map(sample => sample.elevationM)) : null)
const plannedMin = computed(() => profile.value.length ? Math.min(...profile.value.map(plannedElevation)) : null)
const plannedMax = computed(() => profile.value.length ? Math.max(...profile.value.map(plannedElevation)) : null)

const chartBounds = computed(() => {
  if (!profile.value.length) return { min: 0, max: 1 }
  const values = [
    ...profile.value.map(sample => sample.elevationM),
    ...profile.value.map(plannedElevation)
  ]
  const min = Math.min(...values)
  const max = Math.max(...values)
  const padding = Math.max(10, (max - min) * 0.12)
  return { min: min - padding, max: max + padding }
})

const chartX = (distance: number): number => {
  const width = CHART_WIDTH - PADDING.left - PADDING.right
  if (totalDistance.value <= 0) return PADDING.left
  return PADDING.left + (distance / totalDistance.value) * width
}

const chartY = (elevation: number): number => {
  const height = CHART_HEIGHT - PADDING.top - PADDING.bottom
  const { min, max } = chartBounds.value
  const range = Math.max(1, max - min)
  return PADDING.top + (1 - (elevation - min) / range) * height
}

const polylinePath = (values: Array<{ distance: number, elevation: number }>): string =>
  values.map((point, index) => `${index === 0 ? 'M' : 'L'}${chartX(point.distance).toFixed(1)} ${chartY(point.elevation).toFixed(1)}`).join(' ')

const groundPath = computed(() => polylinePath(profile.value.map(sample => ({
  distance: sample.distanceM,
  elevation: sample.elevationM
}))))

const plannedPath = computed(() => polylinePath(profile.value.map(sample => ({
  distance: sample.distanceM,
  elevation: plannedElevation(sample)
}))))

const groundArea = computed(() => {
  if (!groundPath.value) return ''
  const lastX = chartX(totalDistance.value)
  const bottom = CHART_HEIGHT - PADDING.bottom
  return `${groundPath.value} L${lastX.toFixed(1)} ${bottom} L${PADDING.left} ${bottom} Z`
})

const chartGrid = computed(() => {
  const height = CHART_HEIGHT - PADDING.top - PADDING.bottom
  return [0, 0.25, 0.5, 0.75, 1].map(fraction => ({
    y: PADDING.top + height * fraction,
    value: Math.round(chartBounds.value.max - (chartBounds.value.max - chartBounds.value.min) * fraction)
  }))
})

const chartTicks = computed(() => {
  const count = 4
  const values: Array<{ x: number, label: string }> = []
  for (let i = 0; i <= count; i++) {
    const distance = totalDistance.value * (i / count)
    values.push({ x: chartX(distance), label: formatDistance(distance) })
  }
  return values
})

const requestProfile = () => {
  if (timer) clearTimeout(timer)
  controller?.abort()
  controller = null
  profile.value = []
  error.value = ''
  if (!hasRoute.value || !externalDataEnabled.value) {
    loading.value = false
    return
  }

  timer = setTimeout(async () => {
    const abort = new AbortController()
    controller = abort
    loading.value = true
    const timeout = setTimeout(() => abort.abort(), 20_000)
    try {
      const points = props.points.map(point => ({ lat: point.lat, lng: point.lng }))
      profile.value = await fetchTerrainProfile(points, abort.signal)
    } catch (caught) {
      if (controller !== abort) return
      error.value = abort.signal.aborted
        ? 'Elevation profile timed out. Retry in a moment.'
        : caught instanceof Error ? caught.message : 'Unable to load the elevation profile.'
    } finally {
      clearTimeout(timeout)
      if (controller === abort) {
        controller = null
        loading.value = false
      }
    }
  }, 350)
}

watch([() => props.points, refreshTick, externalDataEnabled], requestProfile, { deep: true, immediate: true })

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
  controller?.abort()
  controller = null
})

const setAltitude = (value: number) => {
  const parsed = Math.round(Number(value))
  if (!Number.isFinite(parsed)) return
  emit('update:altitudeAgl', Math.max(0, Math.min(500, parsed)))
}

const setAltitudeFromEvent = (event: Event) => {
  setAltitude(Number((event.target as HTMLInputElement).value))
}

const retry = () => {
  refreshTick.value += 1
}
</script>

<template>
  <section
    class="pointer-events-auto flex max-h-[min(82dvh,54rem,calc(100dvh-6rem))] w-[min(25rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-default bg-default/95 shadow-xl"
    aria-label="Mission route and terrain profile"
  >
    <header class="flex items-center justify-between gap-2 border-b border-default px-3 py-2">
      <div class="flex min-w-0 items-center gap-2">
        <UIcon name="i-lucide-route" class="size-4 text-primary" aria-hidden="true" />
        <h2 class="truncate text-sm font-semibold text-highlighted">
          Mission profile
        </h2>
        <span class="rounded px-1.5 py-0.5 text-[10px] font-semibold" :class="planning ? 'bg-primary/10 text-primary' : 'bg-elevated text-muted'">
          {{ planning ? 'Click map to add' : 'Planned route' }}
        </span>
      </div>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-lucide-x"
        aria-label="Close mission profile"
        @click="emit('close')"
      />
    </header>

    <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
      <ExternalDataGate compact />
      <div class="flex flex-wrap items-center gap-1">
        <UButton
          size="xs"
          color="neutral"
          variant="soft"
          icon="i-lucide-crosshair"
          :disabled="!hasDronePosition"
          title="Start the route at the drone position"
          @click="emit('usePosition')"
        >
          From drone
        </UButton>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-undo-2"
          :disabled="!points.length"
          @click="emit('undo')"
        >
          Undo
        </UButton>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-maximize"
          :disabled="!points.length"
          @click="emit('fit')"
        >
          Fit
        </UButton>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-download"
          :disabled="!points.length"
          @click="emit('exportGpx')"
        >
          GPX
        </UButton>
        <UButton
          size="xs"
          color="error"
          variant="ghost"
          icon="i-lucide-trash-2"
          :disabled="!points.length"
          @click="emit('clear')"
        >
          Clear
        </UButton>
      </div>

      <p class="text-[10px] leading-4 text-muted">
        {{ planning ? 'Click the map to append waypoints. The route is saved on this device.' : 'Turn on route planning from the map toolbar to edit waypoints.' }}
      </p>

      <div class="grid grid-cols-3 gap-2 rounded-lg border border-default bg-elevated/20 p-2 text-center">
        <div>
          <p class="text-[9px] uppercase text-muted">
            Waypoints
          </p>
          <p class="font-mono text-sm text-highlighted">
            {{ points.length }}
          </p>
        </div>
        <div>
          <p class="text-[9px] uppercase text-muted">
            Distance
          </p>
          <p class="font-mono text-sm text-highlighted">
            {{ formatDistance(totalDistance) }}
          </p>
        </div>
        <div>
          <p class="text-[9px] uppercase text-muted">
            Terrain
          </p>
          <p class="font-mono text-sm text-highlighted">
            {{ groundMin === null ? '—' : `${Math.round(groundMin)}–${Math.round(groundMax ?? 0)} m` }}
          </p>
        </div>
      </div>

      <section aria-labelledby="mission-altitude">
        <div class="mb-1 flex items-center justify-between gap-2">
          <h3 id="mission-altitude" class="text-[10px] font-semibold uppercase tracking-wide text-muted">
            Planned altitude
          </h3>
          <div class="flex rounded-md border border-default p-0.5 text-[9px]">
            <button
              type="button"
              class="rounded px-1.5 py-0.5"
              :class="flightMode === 'agl' ? 'bg-primary text-inverted' : 'text-muted'"
              @click="flightMode = 'agl'"
            >
              Follow terrain
            </button>
            <button
              type="button"
              class="rounded px-1.5 py-0.5"
              :class="flightMode === 'msl' ? 'bg-primary text-inverted' : 'text-muted'"
              @click="flightMode = 'msl'"
            >
              Constant MSL
            </button>
          </div>
        </div>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <div class="flex items-center gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-minus"
              aria-label="Decrease planned altitude"
              @click="setAltitude(altitude - 5)"
            />
            <input
              type="range"
              min="0"
              max="120"
              step="5"
              class="min-w-0 flex-1 accent-primary"
              :value="altitude"
              aria-label="Planned altitude AGL"
              @input="setAltitudeFromEvent"
            >
            <span class="w-16 shrink-0 text-right font-mono text-sm font-semibold text-highlighted">{{ altitude }} m</span>
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-plus"
              aria-label="Increase planned altitude"
              @click="setAltitude(altitude + 5)"
            />
          </div>
          <div class="mt-1 flex flex-wrap gap-1">
            <UButton
              v-for="preset in ALTITUDE_PRESETS"
              :key="preset"
              size="xs"
              :color="altitude === preset ? 'primary' : 'neutral'"
              :variant="altitude === preset ? 'soft' : 'ghost'"
              :aria-pressed="altitude === preset"
              @click="setAltitude(preset)"
            >
              {{ preset }} m
            </UButton>
          </div>
          <p class="mt-1 text-[10px] leading-4 text-muted">
            {{ flightMode === 'agl' ? 'The plan follows the terrain to keep a constant height above ground.' : `Constant altitude based on the first ground elevation${startGround === null ? '' : ` (${Math.round(startGround)} m MSL)`}.` }}
          </p>
        </div>
      </section>

      <section aria-labelledby="terrain-chart">
        <div class="mb-1 flex items-center justify-between gap-2">
          <h3 id="terrain-chart" class="text-[10px] font-semibold uppercase tracking-wide text-muted">
            Elevation profile
          </h3>
          <UButton
            v-if="hasRoute"
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-refresh-cw"
            aria-label="Refresh elevation profile"
            :loading="loading"
            @click="retry"
          />
        </div>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <div v-if="!hasRoute" class="flex h-32 flex-col items-center justify-center gap-1 text-center">
            <UIcon name="i-lucide-mountain" class="size-5 text-muted" aria-hidden="true" />
            <p class="text-[10px] text-muted">
              Add at least two waypoints to calculate the terrain profile.
            </p>
          </div>
          <div v-else-if="loading" class="flex h-32 flex-col items-center justify-center gap-2 text-center">
            <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-primary" aria-hidden="true" />
            <p class="text-[10px] text-muted">
              Sampling terrain along the route…
            </p>
          </div>
          <div v-else-if="error" class="flex h-32 flex-col items-center justify-center gap-1 text-center">
            <UIcon name="i-lucide-triangle-alert" class="size-5 text-warning" aria-hidden="true" />
            <p class="text-[10px] text-warning">
              {{ error }}
            </p>
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              label="Retry"
              @click="retry"
            />
          </div>
          <svg
            v-else
            :viewBox="`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`"
            class="h-auto w-full"
            role="img"
            aria-label="Terrain elevation and planned altitude along the route"
          >
            <line
              v-for="grid in chartGrid"
              :key="`grid-${grid.y}`"
              :x1="PADDING.left"
              :x2="CHART_WIDTH - PADDING.right"
              :y1="grid.y"
              :y2="grid.y"
              stroke="currentColor"
              class="text-default/50"
              stroke-width="0.5"
            />
            <text
              v-for="grid in chartGrid"
              :key="`label-${grid.y}`"
              :x="PADDING.left - 3"
              :y="grid.y + 2"
              text-anchor="end"
              fill="currentColor"
              class="text-muted text-[7px]"
            >
              {{ grid.value }}
            </text>
            <path :d="groundArea" fill="rgba(34,197,94,0.15)" />
            <path
              :d="groundPath"
              fill="none"
              stroke="#22c55e"
              stroke-width="1.5"
            />
            <path
              :d="plannedPath"
              fill="none"
              stroke="#38bdf8"
              stroke-width="1.5"
              stroke-dasharray="4 3"
            />
            <text
              v-for="tick in chartTicks"
              :key="`tick-${tick.x}`"
              :x="tick.x"
              :y="CHART_HEIGHT - 8"
              text-anchor="middle"
              fill="currentColor"
              class="text-muted text-[7px]"
            >
              {{ tick.label }}
            </text>
          </svg>
          <div v-if="!loading && !error && hasRoute" class="mt-1 flex items-center justify-between gap-2 text-[9px]">
            <span class="flex items-center gap-2 text-muted">
              <span class="flex items-center gap-1"><span class="h-0.5 w-4 bg-green-500" /> Ground</span>
              <span class="flex items-center gap-1"><span class="h-0.5 w-4 border-t border-dashed border-sky-400" /> Planned</span>
            </span>
            <span class="font-mono text-muted">
              MSL {{ plannedMin === null ? '—' : `${Math.round(plannedMin)}–${Math.round(plannedMax ?? 0)} m` }}
            </span>
          </div>
        </div>
      </section>

      <section v-if="profile.length" aria-labelledby="mission-clearance">
        <h3 id="mission-clearance" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Terrain clearance
        </h3>
        <div class="grid grid-cols-2 gap-2 rounded-lg border border-default bg-elevated/20 p-2">
          <div>
            <p class="text-[9px] uppercase text-muted">
              Minimum AGL
            </p>
            <p class="font-mono text-sm" :class="(minClearance ?? 0) < 20 ? 'text-warning' : 'text-highlighted'">
              {{ minClearance === null ? '—' : `${Math.round(minClearance)} m` }}
            </p>
          </div>
          <div>
            <p class="text-[9px] uppercase text-muted">
              Maximum AGL
            </p>
            <p class="font-mono text-sm text-highlighted">
              {{ maxClearance === null ? '—' : `${Math.round(maxClearance)} m` }}
            </p>
          </div>
        </div>
        <p v-if="minClearance !== null && minClearance < 20" class="mt-1 text-[10px] leading-4 text-warning">
          Clearance below 20 m: terrain, buildings, trees, masts or power lines may be closer than the DEM suggests. Raise the planned altitude or adjust the route.
        </p>
        <p v-else class="mt-1 text-[10px] leading-4 text-muted">
          The DEM does not include buildings, trees, masts or power lines. Maintain a safe horizontal distance from obstacles.
        </p>
      </section>

      <section v-if="points.length" aria-labelledby="mission-waypoints">
        <h3 id="mission-waypoints" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Waypoints
        </h3>
        <ol class="space-y-1">
          <li
            v-for="(point, index) in points"
            :key="`${index}-${point.lat.toFixed(6)}-${point.lng.toFixed(6)}`"
            class="flex items-center justify-between gap-2 rounded-md border border-default/60 bg-elevated/20 px-2 py-1"
          >
            <span class="font-mono text-[10px] text-highlighted">
              {{ index + 1 }}. {{ point.lat.toFixed(5) }}, {{ point.lng.toFixed(5) }}
            </span>
            <UButton
              color="error"
              variant="ghost"
              size="xs"
              icon="i-lucide-x"
              :aria-label="`Remove waypoint ${index + 1}`"
              @click="emit('removePoint', index)"
            />
          </li>
        </ol>
      </section>

      <p class="text-[10px] leading-4 text-muted">
        Ground elevation from the Open-Meteo DEM (Copernicus GLO-90). AGL is computed against bare terrain and is advisory.
      </p>
    </div>
  </section>
</template>
