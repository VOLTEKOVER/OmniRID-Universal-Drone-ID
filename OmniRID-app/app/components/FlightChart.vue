<script setup lang="ts">
import type { FlightChartSeries } from '~/utils/flightLog'

const props = defineProps<{
  title: string
  subtitle?: string
  unit: string
  series: FlightChartSeries[]
  xMax: number
  yMin?: number
}>()

const WIDTH = 720
const HEIGHT = 250
const PADDING = { left: 52, right: 16, top: 16, bottom: 30 }

const innerWidth = WIDTH - PADDING.left - PADDING.right
const innerHeight = HEIGHT - PADDING.top - PADDING.bottom

const safeXMax = computed(() => (Number.isFinite(props.xMax) && props.xMax > 0 ? props.xMax : 1))

const domain = computed(() => {
  const values = props.series.flatMap(entry => entry.points.map(point => point.y)).filter(value => Number.isFinite(value))
  if (!values.length) return { min: 0, max: 1 }
  let min = props.yMin ?? Math.min(...values)
  let max = Math.max(...values)
  if (!Number.isFinite(min)) min = 0
  if (!Number.isFinite(max)) max = min + 1
  if (max <= min) max = min + 1
  const padding = (max - min) * 0.08
  if (props.yMin === undefined) min -= padding
  max += padding
  return { min, max }
})

const x = (value: number) => PADDING.left + (value / safeXMax.value) * innerWidth
const y = (value: number) => PADDING.top + (1 - (value - domain.value.min) / (domain.value.max - domain.value.min)) * innerHeight

const pathFor = (entry: FlightChartSeries) => {
  let path = ''
  entry.points.forEach((point, index) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return
    path += `${index === 0 ? 'M' : 'L'}${x(point.x).toFixed(2)} ${y(point.y).toFixed(2)} `
  })
  return path.trim()
}

const yTicks = computed(() => Array.from({ length: 5 }, (_, index) => {
  const value = domain.value.min + (domain.value.max - domain.value.min) * (index / 4)
  return { value, position: y(value) }
}))

const xTicks = computed(() => Array.from({ length: 5 }, (_, index) => {
  const value = safeXMax.value * (index / 4)
  return { value, position: x(value) }
}))

const formatNumber = (value: number): string => {
  const absolute = Math.abs(value)
  if (absolute >= 1000) return Math.round(value).toLocaleString('en-US')
  if (absolute >= 100) return value.toFixed(0)
  if (absolute >= 10) return value.toFixed(1)
  if (absolute >= 1) return value.toFixed(2)
  return value.toFixed(2)
}

const formatTime = (seconds: number): string => {
  const safe = Math.max(0, Math.round(seconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const rest = safe % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

const seriesSummary = computed(() => props.series.map((entry) => {
  const values = entry.points.map(point => point.y).filter(value => Number.isFinite(value))
  if (!values.length) return { ...entry, min: null, max: null, last: null }
  return {
    ...entry,
    min: Math.min(...values),
    max: Math.max(...values),
    last: values[values.length - 1] ?? null
  }
}))

const ariaLabel = computed(() => {
  const summary = seriesSummary.value
    .map(entry => entry.min === null || entry.max === null
      ? `${entry.label}: no data`
      : `${entry.label}: minimum ${formatNumber(entry.min)} ${props.unit}, maximum ${formatNumber(entry.max)} ${props.unit}`)
    .join('. ')
  return `${props.title} chart. ${summary}`
})
</script>

<template>
  <figure class="min-w-0 rounded-xl border border-default bg-elevated/30 p-4 sm:p-5">
    <figcaption>
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-sm font-semibold text-highlighted">
          {{ title }}
        </h3>
        <span v-if="unit" class="rounded-md border border-default bg-default px-2 py-0.5 font-mono text-[11px] text-muted">
          {{ unit }}
        </span>
      </div>
      <p v-if="subtitle" class="mt-0.5 text-xs text-muted">
        {{ subtitle }}
      </p>

      <ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        <li v-for="entry in seriesSummary" :key="entry.id" class="flex items-center gap-1.5 text-[11px] text-muted">
          <span
            class="inline-block h-0.5 w-4 rounded-full"
            :style="{ backgroundColor: entry.color, opacity: entry.dashed ? 0.6 : 1 }"
            aria-hidden="true"
          />
          <span class="text-toned">{{ entry.label }}</span>
          <span v-if="entry.min !== null && entry.max !== null" class="font-mono tabular-nums">
            {{ formatNumber(entry.min) }}–{{ formatNumber(entry.max) }}
          </span>
        </li>
      </ul>
    </figcaption>

    <svg
      :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
      class="mt-3 h-auto w-full text-muted"
      role="img"
      :aria-label="ariaLabel"
      preserveAspectRatio="xMidYMid meet"
    >
      <g aria-hidden="true">
        <line
          v-for="tick in yTicks"
          :key="`grid-${tick.value}`"
          :x1="PADDING.left"
          :x2="WIDTH - PADDING.right"
          :y1="tick.position"
          :y2="tick.position"
          stroke="currentColor"
          stroke-opacity="0.18"
          stroke-width="1"
        />
        <text
          v-for="tick in yTicks"
          :key="`ylabel-${tick.value}`"
          :x="PADDING.left - 8"
          :y="tick.position + 3.5"
          text-anchor="end"
          fill="currentColor"
          font-size="10.5"
        >
          {{ formatNumber(tick.value) }}
        </text>
        <line
          :x1="PADDING.left"
          :x2="WIDTH - PADDING.right"
          :y1="HEIGHT - PADDING.bottom"
          :y2="HEIGHT - PADDING.bottom"
          stroke="currentColor"
          stroke-opacity="0.4"
          stroke-width="1"
        />
        <text
          v-for="tick in xTicks"
          :key="`xlabel-${tick.value}`"
          :x="tick.position"
          :y="HEIGHT - 10"
          text-anchor="middle"
          fill="currentColor"
          font-size="10.5"
        >
          {{ formatTime(tick.value) }}
        </text>
      </g>

      <path
        v-for="entry in series"
        :key="entry.id"
        :d="pathFor(entry)"
        fill="none"
        :stroke="entry.color"
        :stroke-width="entry.dashed ? 1.4 : 2"
        :stroke-dasharray="entry.dashed ? '5 4' : undefined"
        stroke-linejoin="round"
        stroke-linecap="round"
        vector-effect="non-scaling-stroke"
      >
        <title>{{ entry.label }}</title>
      </path>
    </svg>
  </figure>
</template>
