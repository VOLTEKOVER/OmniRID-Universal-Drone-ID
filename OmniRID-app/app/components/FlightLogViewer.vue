<script setup lang="ts">
import {
  createSampleFlightLog,
  flightLogFormatLabel,
  parseFlightLogFile
} from '~/utils/flightLog'
import type { FlightChart, FlightEventKind, FlightLogData } from '~/utils/flightLog'

const logs = ref<FlightLogData[]>([])
const selectedId = ref('')
const isParsing = ref(false)
const parsingName = ref('')
const parseError = ref('')
const dragActive = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const MAX_FILES_PER_IMPORT = 8

const current = computed(() => logs.value.find(log => log.id === selectedId.value) ?? null)

const formatClock = (seconds: number): string => {
  const safe = Math.max(0, Math.round(seconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const rest = safe % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

const formatDuration = (seconds: number | null | undefined): string => {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '—'
  const safe = Math.round(seconds)
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`
  if (minutes > 0) return `${minutes}m ${String(safe % 60).padStart(2, '0')}s`
  return `${safe}s`
}

const formatDistance = (meters: number | null | undefined): string => {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '—'
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`
  return `${Math.round(meters)} m`
}

const formatMeters = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : `${value.toFixed(1)} m`

const formatSpeed = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : `${value.toFixed(1)} m/s`

const formatClimb = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : `${value >= 0 ? '+' : ''}${value.toFixed(1)} m/s`

const formatVoltage = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : `${value.toFixed(2)} V`

const formatCurrent = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : `${value.toFixed(1)} A`

const formatBytes = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`
  return `${bytes} B`
}

const formatDate = (epoch: number | null): string => {
  if (epoch === null || !Number.isFinite(epoch) || epoch <= 0) return 'Log clock only'
  const date = new Date(epoch * 1000)
  if (Number.isNaN(date.getTime())) return 'Log clock only'
  return date.toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const logSummary = (log: FlightLogData) => {
  const parts = [formatDuration(log.stats.durationSec)]
  if (log.stats.distanceM > 0) parts.push(formatDistance(log.stats.distanceM))
  return parts.join(' · ')
}

interface StatCard {
  label: string
  value: string
  detail?: string
  icon: string
}

const statCards = computed<StatCard[]>(() => {
  const log = current.value
  if (!log) return []
  const stats = log.stats
  const hasAgl = stats.maxRelAltitudeM !== null
  const armedShare = stats.durationSec > 0 ? Math.min(100, Math.round(stats.armedTimeSec / stats.durationSec * 100)) : 0
  return [
    {
      label: 'Flight time',
      value: formatDuration(stats.durationSec),
      detail: formatDate(stats.startEpoch),
      icon: 'i-lucide-clock'
    },
    {
      label: 'Distance',
      value: formatDistance(stats.distanceM),
      detail: stats.avgSpeedMs !== null ? `${formatSpeed(stats.avgSpeedMs)} average` : 'No speed telemetry',
      icon: 'i-lucide-route'
    },
    {
      label: hasAgl ? 'Max altitude AGL' : 'Max altitude AMSL',
      value: formatMeters(hasAgl ? stats.maxRelAltitudeM : stats.maxAltitudeM),
      detail: hasAgl ? 'Above the home point' : 'Above mean sea level',
      icon: 'i-lucide-mountain'
    },
    {
      label: 'Max ground speed',
      value: formatSpeed(stats.maxSpeedMs),
      detail: stats.maxClimbMs !== null ? `${formatClimb(stats.maxClimbMs)} max climb` : undefined,
      icon: 'i-lucide-gauge'
    },
    {
      label: 'Battery',
      value: formatVoltage(stats.batteryMinV),
      detail: stats.batteryStartV !== null && stats.batteryEndV !== null
        ? `${stats.batteryStartV.toFixed(2)} → ${stats.batteryEndV.toFixed(2)} V`
        : 'Minimum voltage',
      icon: 'i-lucide-battery-medium'
    },
    {
      label: 'Energy used',
      value: stats.consumedMah !== null ? `${Math.round(stats.consumedMah)} mAh` : '—',
      detail: stats.maxCurrentA !== null ? `${formatCurrent(stats.maxCurrentA)} peak current` : 'No current telemetry',
      icon: 'i-lucide-zap'
    },
    {
      label: 'Satellites',
      value: stats.maxSats !== null ? String(stats.maxSats) : '—',
      detail: stats.minSats !== null ? `Minimum ${stats.minSats} · fix ${stats.maxFix ?? '—'}` : 'No GPS telemetry',
      icon: 'i-lucide-satellite'
    },
    {
      label: 'Armed time',
      value: formatDuration(stats.armedTimeSec),
      detail: `${armedShare}% of the log`,
      icon: 'i-lucide-lock-open'
    }
  ]
})

const trackView = computed(() => {
  const track = current.value?.track ?? []
  if (track.length < 2) return null
  const lats = track.map(point => point.lat)
  const lngs = track.map(point => point.lng)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLng = Math.min(...lngs)
  const maxLng = Math.max(...lngs)
  const centerLat = (minLat + maxLat) / 2
  const cosLat = Math.cos(centerLat * Math.PI / 180)
  const spanX = Math.max((maxLng - minLng) * cosLat, 1e-9)
  const spanY = Math.max(maxLat - minLat, 1e-9)
  const width = 600
  const height = 320
  const pad = 26
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY)
  const offsetX = (width - spanX * scale) / 2
  const offsetY = (height - spanY * scale) / 2
  const project = (lat: number, lng: number) => ({
    x: offsetX + (lng - minLng) * cosLat * scale,
    y: offsetY + (maxLat - lat) * scale
  })
  const points = track.map((point) => {
    const projected = project(point.lat, point.lng)
    return `${projected.x.toFixed(1)},${projected.y.toFixed(1)}`
  }).join(' ')
  const start = project(track[0]!.lat, track[0]!.lng)
  const end = project(track[track.length - 1]!.lat, track[track.length - 1]!.lng)
  return { points, start, end, width, height }
})

const eventMeta: Record<FlightEventKind, { icon: string, color: string }> = {
  arm: { icon: 'i-lucide-lock-open', color: 'text-success' },
  disarm: { icon: 'i-lucide-lock', color: 'text-muted' },
  takeoff: { icon: 'i-lucide-plane-takeoff', color: 'text-primary' },
  landing: { icon: 'i-lucide-plane-landing', color: 'text-primary' },
  mode: { icon: 'i-lucide-repeat-2', color: 'text-info' },
  gps: { icon: 'i-lucide-satellite', color: 'text-warning' },
  text: { icon: 'i-lucide-message-square-warning', color: 'text-warning' },
  info: { icon: 'i-lucide-info', color: 'text-muted' }
}

const eventColor = (severity: string | undefined, kind: FlightEventKind): string => {
  if (severity === 'error') return 'text-error'
  if (severity === 'warning') return 'text-warning'
  if (severity === 'success') return 'text-success'
  return eventMeta[kind].color
}

const openPicker = () => fileInput.value?.click()

const addFiles = async (files: File[]) => {
  if (!files.length) return
  parseError.value = ''
  const accepted = files.slice(0, MAX_FILES_PER_IMPORT)
  if (files.length > MAX_FILES_PER_IMPORT) {
    parseError.value = `Only the first ${MAX_FILES_PER_IMPORT} files were imported. Load the rest in another batch.`
  }
  isParsing.value = true
  for (const file of accepted) {
    parsingName.value = file.name
    try {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      const log = await parseFlightLogFile(file)
      logs.value = [...logs.value, log]
      selectedId.value = log.id
      if (log.notes.length && !log.stats.durationSec) {
        parseError.value = `${file.name}: ${log.notes[0]}`
      }
    } catch (error) {
      parseError.value = `${file.name}: ${error instanceof Error ? error.message : 'Unable to parse this log.'}`
    }
  }
  isParsing.value = false
  parsingName.value = ''
}

const onFileChange = (event: Event) => {
  const input = event.target as HTMLInputElement
  if (input.files) void addFiles(Array.from(input.files))
  input.value = ''
}

const onDrop = (event: DragEvent) => {
  dragActive.value = false
  if (event.dataTransfer?.files) void addFiles(Array.from(event.dataTransfer.files))
}

const loadSample = async () => {
  parseError.value = ''
  isParsing.value = true
  parsingName.value = 'sample-flight.log'
  try {
    const log = await createSampleFlightLog()
    logs.value = [...logs.value, log]
    selectedId.value = log.id
  } catch (error) {
    parseError.value = error instanceof Error ? error.message : 'Unable to build the sample flight.'
  } finally {
    isParsing.value = false
    parsingName.value = ''
  }
}

const removeLog = (id: string) => {
  const index = logs.value.findIndex(log => log.id === id)
  const remaining = logs.value.filter(log => log.id !== id)
  logs.value = remaining
  if (selectedId.value === id) {
    selectedId.value = remaining[Math.min(index, remaining.length - 1)]?.id ?? ''
  }
}

const clearAll = () => {
  logs.value = []
  selectedId.value = ''
  parseError.value = ''
}

const download = (fileName: string, mime: string, content: string) => {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const baseName = (fileName: string) => fileName.replace(/\.[^.]+$/, '').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()

const exportCsv = () => {
  const log = current.value
  if (!log) return
  const header = 'time_s,altitude_m,relative_altitude_m,speed_ms,climb_ms,voltage_v,current_a,satellites,fix,mode,armed'
  const rows = log.timeline.map(sample => [
    sample.t.toFixed(2),
    sample.alt?.toFixed(2) ?? '',
    sample.relAlt?.toFixed(2) ?? '',
    sample.speed?.toFixed(2) ?? '',
    sample.climb?.toFixed(2) ?? '',
    sample.voltage?.toFixed(3) ?? '',
    sample.current?.toFixed(2) ?? '',
    sample.sats?.toFixed(0) ?? '',
    sample.fix?.toFixed(0) ?? '',
    sample.mode ?? '',
    sample.armed === undefined ? '' : sample.armed ? '1' : '0'
  ].join(','))
  download(`${baseName(log.fileName)}-telemetry.csv`, 'text/csv;charset=utf-8', [header, ...rows].join('\n'))
}

const exportGpx = () => {
  const log = current.value
  if (!log || log.track.length < 2) return
  const escapeXml = (value: string) => value.replace(/[<>&'"]/g, char => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '\'': '&apos;',
    '"': '&quot;'
  }[char] ?? char))
  const points = log.track.map(point =>
    `    <trkpt lat="${point.lat.toFixed(7)}" lon="${point.lng.toFixed(7)}">${point.alt !== undefined ? `<ele>${point.alt.toFixed(2)}</ele>` : ''}</trkpt>`
  )
  const gpx = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="OmniRID" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <trk>',
    `    <name>${escapeXml(log.fileName)}</name>`,
    '    <trkseg>',
    ...points,
    '    </trkseg>',
    '  </trk>',
    '</gpx>'
  ].join('\n')
  download(`${baseName(log.fileName)}-track.gpx`, 'application/gpx+xml', gpx)
}

const exportJson = () => {
  const log = current.value
  if (!log) return
  const payload = {
    fileName: log.fileName,
    format: log.format,
    sizeBytes: log.sizeBytes,
    stats: log.stats,
    notes: log.notes,
    events: log.events
  }
  download(`${baseName(log.fileName)}-summary.json`, 'application/json', JSON.stringify(payload, null, 2))
}

const chartXMax = computed(() => current.value?.stats.durationSec ?? 0)
const chartList = computed<FlightChart[]>(() => current.value?.charts ?? [])
</script>

<template>
  <div class="space-y-6">
    <section
      class="rounded-xl border border-dashed p-5 transition-colors sm:p-6"
      :class="dragActive ? 'border-primary bg-primary/5' : 'border-default bg-elevated/20'"
      aria-label="Import Mission Planner flight logs"
      @dragenter.prevent="dragActive = true"
      @dragover.prevent="dragActive = true"
      @dragleave.prevent="dragActive = false"
      @drop.prevent="onDrop"
    >
      <div class="flex flex-col items-center gap-4 text-center">
        <span class="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <UIcon name="i-lucide-upload-cloud" class="size-6" aria-hidden="true" />
        </span>
        <div class="space-y-1">
          <p class="text-base font-semibold text-highlighted">
            Drop Mission Planner logs here
          </p>
          <p class="max-w-xl text-sm text-muted">
            Telemetry <code class="rounded bg-elevated px-1 py-0.5 font-mono text-[12px]">.tlog</code>,
            DataFlash <code class="rounded bg-elevated px-1 py-0.5 font-mono text-[12px]">.bin</code>
            and text <code class="rounded bg-elevated px-1 py-0.5 font-mono text-[12px]">.log</code>
            files. Everything is parsed in this browser and never uploaded.
          </p>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-2">
          <UButton
            icon="i-lucide-folder-open"
            label="Choose logs"
            :loading="isParsing"
            @click="openPicker"
          />
          <UButton
            icon="i-lucide-sparkles"
            label="Try a sample flight"
            color="neutral"
            variant="subtle"
            :disabled="isParsing"
            @click="loadSample"
          />
        </div>
        <p v-if="isParsing" class="flex items-center gap-2 text-xs text-muted" role="status">
          <UIcon name="i-lucide-loader-circle" class="size-3.5 animate-spin" aria-hidden="true" />
          Parsing {{ parsingName || 'log' }}…
        </p>
        <input
          ref="fileInput"
          type="file"
          class="sr-only"
          accept=".tlog,.bin,.log,.TLOG,.BIN,.LOG"
          multiple
          aria-label="Choose Mission Planner flight log files"
          @change="onFileChange"
        >
      </div>
    </section>

    <UAlert
      v-if="parseError"
      color="error"
      variant="soft"
      icon="i-lucide-triangle-alert"
      title="Import problem"
      :description="parseError"
      class="rounded-lg"
    />

    <template v-if="logs.length">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <span class="label-data">{{ logs.length }} log{{ logs.length === 1 ? '' : 's' }} loaded</span>
          <UBadge
            v-if="isParsing"
            color="neutral"
            variant="subtle"
            label="Parsing…"
          />
        </div>
        <UButton
          v-if="logs.length > 1"
          icon="i-lucide-trash-2"
          label="Clear all"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="clearAll"
        />
      </div>

      <div class="grid gap-6 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <aside aria-label="Loaded flight logs" class="space-y-2">
          <button
            v-for="log in logs"
            :key="log.id"
            type="button"
            class="w-full rounded-lg border p-3 text-left transition-colors"
            :class="log.id === selectedId ? 'border-primary bg-primary/5' : 'border-default bg-elevated/20 hover:bg-elevated/40'"
            :aria-pressed="log.id === selectedId"
            @click="selectedId = log.id"
          >
            <span class="flex items-start justify-between gap-2">
              <span class="min-w-0">
                <span class="block truncate text-sm font-medium text-highlighted">{{ log.fileName }}</span>
                <span class="mt-0.5 block text-[11px] text-muted">{{ flightLogFormatLabel[log.format] }}</span>
              </span>
              <UIcon
                v-if="log.id === selectedId"
                name="i-lucide-check-circle-2"
                class="mt-0.5 size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
            </span>
            <span class="mt-2 block font-mono text-[11px] text-toned">{{ logSummary(log) }}</span>
          </button>
        </aside>

        <div v-if="current" class="min-w-0 space-y-6">
          <section class="rounded-xl border border-default bg-elevated/30 p-4 sm:p-5" aria-label="Selected flight log">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <h2 class="truncate text-lg font-semibold text-highlighted">
                  {{ current.fileName }}
                </h2>
                <p class="mt-1 text-xs text-muted">
                  {{ flightLogFormatLabel[current.format] }}
                  · {{ formatBytes(current.sizeBytes) }}
                  · {{ current.stats.recordCount.toLocaleString('en-US') }} messages
                  · {{ current.stats.gpsPointCount.toLocaleString('en-US') }} position samples
                </p>
                <p class="mt-0.5 text-xs text-muted">
                  {{ formatDate(current.stats.startEpoch) }} · {{ formatClock(current.stats.durationSec) }} of data
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <UButton
                  icon="i-lucide-file-spreadsheet"
                  label="CSV"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                  :disabled="!current.timeline.length"
                  @click="exportCsv"
                />
                <UButton
                  icon="i-lucide-map"
                  label="GPX"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                  :disabled="current.track.length < 2"
                  @click="exportGpx"
                />
                <UButton
                  icon="i-lucide-braces"
                  label="JSON"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                  @click="exportJson"
                />
                <UButton
                  icon="i-lucide-x"
                  label="Remove"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  @click="removeLog(current.id)"
                />
              </div>
            </div>
          </section>

          <UAlert
            v-for="note in current.notes"
            :key="note"
            color="warning"
            variant="soft"
            icon="i-lucide-info"
            :description="note"
            class="rounded-lg"
          />

          <section aria-label="Flight statistics" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <article
              v-for="card in statCards"
              :key="card.label"
              class="rounded-xl border border-default bg-elevated/30 p-4"
            >
              <div class="flex items-start justify-between gap-2">
                <p class="text-[11px] font-medium uppercase tracking-wide text-muted">
                  {{ card.label }}
                </p>
                <UIcon :name="card.icon" class="size-4 shrink-0 text-primary" aria-hidden="true" />
              </div>
              <p class="mt-2 font-mono text-xl font-semibold tabular-nums text-highlighted">
                {{ card.value }}
              </p>
              <p v-if="card.detail" class="mt-1 text-xs text-muted">
                {{ card.detail }}
              </p>
            </article>
          </section>

          <section v-if="chartList.length" aria-label="Flight charts" class="space-y-4">
            <ContentSection
              title="Telemetry charts"
              description="Values are grouped into time buckets so long flights stay readable."
            />
            <div class="grid gap-4 xl:grid-cols-2">
              <FlightChart
                v-for="chart in chartList"
                :key="chart.id"
                :title="chart.title"
                :subtitle="chart.subtitle"
                :unit="chart.unit"
                :series="chart.series"
                :x-max="chartXMax"
                :y-min="chart.yMin"
              />
            </div>
          </section>

          <div class="grid gap-6 xl:grid-cols-2">
            <section aria-label="Flight track">
              <ContentSection
                title="Flight track"
                :description="trackView ? 'Ground path reconstructed from GPS samples.' : 'No usable GPS positions in this log.'"
              >
                <template #actions>
                  <UButton
                    v-if="current.stats.home"
                    :to="`/dashboard?lat=${current.stats.home.lat}&lng=${current.stats.home.lng}`"
                    icon="i-lucide-map-pinned"
                    label="Open in map"
                    color="neutral"
                    variant="subtle"
                    size="sm"
                  />
                </template>
                <div v-if="trackView" class="overflow-hidden rounded-xl border border-default bg-elevated/20 p-2">
                  <svg
                    :viewBox="`0 0 ${trackView.width} ${trackView.height}`"
                    class="h-auto w-full"
                    role="img"
                    :aria-label="`Flight track with ${current.track.length} points, from start to end`"
                    preserveAspectRatio="xMidYMid meet"
                  >
                    <defs>
                      <pattern
                        id="track-grid"
                        width="40"
                        height="40"
                        patternUnits="userSpaceOnUse"
                      >
                        <path
                          d="M 40 0 L 0 0 0 40"
                          fill="none"
                          stroke="currentColor"
                          stroke-opacity="0.12"
                          stroke-width="1"
                        />
                      </pattern>
                    </defs>
                    <rect
                      :width="trackView.width"
                      :height="trackView.height"
                      fill="url(#track-grid)"
                      class="text-muted"
                    />
                    <polyline
                      :points="trackView.points"
                      fill="none"
                      stroke="#3b82f6"
                      stroke-width="2.5"
                      stroke-linejoin="round"
                      stroke-linecap="round"
                      vector-effect="non-scaling-stroke"
                    />
                    <circle
                      :cx="trackView.start.x"
                      :cy="trackView.start.y"
                      r="5"
                      fill="#10b981"
                      stroke="#fff"
                      stroke-width="1.5"
                    />
                    <circle
                      :cx="trackView.end.x"
                      :cy="trackView.end.y"
                      r="5"
                      fill="#ef4444"
                      stroke="#fff"
                      stroke-width="1.5"
                    />
                    <text
                      :x="trackView.start.x + 9"
                      :y="trackView.start.y + 4"
                      font-size="11"
                      fill="currentColor"
                      class="text-muted"
                    >Start</text>
                    <text
                      :x="trackView.end.x + 9"
                      :y="trackView.end.y + 4"
                      font-size="11"
                      fill="currentColor"
                      class="text-muted"
                    >End</text>
                  </svg>
                </div>
                <div v-else class="rounded-xl border border-dashed border-default p-6 text-center text-sm text-muted">
                  <UIcon name="i-lucide-map-pin-off" class="mx-auto mb-2 size-6" aria-hidden="true" />
                  This log does not contain enough GPS positions to draw a track.
                </div>
                <dl v-if="current.stats.home" class="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div class="rounded-lg border border-default bg-default px-3 py-2">
                    <dt class="text-muted">
                      Home / start latitude
                    </dt>
                    <dd class="mt-0.5 font-mono tabular-nums text-highlighted">
                      {{ current.stats.home.lat.toFixed(6) }}
                    </dd>
                  </div>
                  <div class="rounded-lg border border-default bg-default px-3 py-2">
                    <dt class="text-muted">
                      Home / start longitude
                    </dt>
                    <dd class="mt-0.5 font-mono tabular-nums text-highlighted">
                      {{ current.stats.home.lng.toFixed(6) }}
                    </dd>
                  </div>
                </dl>
              </ContentSection>
            </section>

            <section aria-label="Flight event timeline">
              <ContentSection
                title="Event timeline"
                :description="current.events.length ? 'Arming, takeoff, landing, mode changes and log messages.' : 'No timestamped events were found in this log.'"
              >
                <ol v-if="current.events.length" class="relative space-y-3 border-l border-default pl-5">
                  <li v-for="(event, index) in current.events" :key="`${event.t}-${index}`" class="relative">
                    <span class="absolute -left-[27px] flex size-4 items-center justify-center rounded-full border border-default bg-default">
                      <UIcon
                        :name="eventMeta[event.kind].icon"
                        class="size-2.5"
                        :class="eventColor(event.severity, event.kind)"
                        aria-hidden="true"
                      />
                    </span>
                    <div class="flex flex-wrap items-baseline gap-x-2">
                      <span class="font-mono text-[11px] tabular-nums text-muted">+{{ formatClock(event.t) }}</span>
                      <span class="text-sm font-medium text-highlighted">{{ event.label }}</span>
                    </div>
                    <p v-if="event.detail" class="text-xs text-muted">
                      {{ event.detail }}
                    </p>
                  </li>
                </ol>
                <div v-else class="rounded-xl border border-dashed border-default p-6 text-center text-sm text-muted">
                  No events available.
                </div>
              </ContentSection>
            </section>
          </div>
        </div>
      </div>
    </template>

    <section v-else class="grid gap-4 sm:grid-cols-3" aria-label="How flight log analysis works">
      <article
        v-for="item in [
          { icon: 'i-lucide-hard-drive-download', title: '1. Export from Mission Planner', text: 'Use the DataFlash Logs tab for .bin files, or Telemetry Logs for .tlog recordings.' },
          { icon: 'i-lucide-scan-search', title: '2. Drop it here', text: 'The log is decoded locally: GPS, attitude, battery and mode changes.' },
          { icon: 'i-lucide-chart-line', title: '3. Read the flight', text: 'Statistics, altitude/speed/battery charts, track and event timeline.' }
        ]"
        :key="item.title"
        class="rounded-xl border border-default bg-elevated/20 p-4"
      >
        <UIcon :name="item.icon" class="size-5 text-primary" aria-hidden="true" />
        <h3 class="mt-2 text-sm font-semibold text-highlighted">
          {{ item.title }}
        </h3>
        <p class="mt-1 text-xs leading-5 text-muted">
          {{ item.text }}
        </p>
      </article>
    </section>
  </div>
</template>
