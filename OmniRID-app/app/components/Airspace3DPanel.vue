<script setup lang="ts">
import {
  DFLIGHT_URL,
  droneSkyCheckLink,
  formatZoneLimits,
  geometryContains,
  zoneColor,
  zoneSeverity,
  zoneSeverityLabel,
  zoneTitle,
  type UasZoneFeature
} from '~/config/uasZones'

const props = defineProps<{
  position: { lat: number, lng: number } | null
  center: { lat: number, lng: number }
  zones: UasZoneFeature[]
  altitudeAgl: number
  loading: boolean
  error: string
  updatedLabel: string
  zoomHint: string
}>()

const emit = defineEmits<{
  close: []
  refresh: []
}>()

const ENAC_DRONES_URL = 'https://www.enac.gov.it/sicurezza-aerea/droni/'
const EASA_DRONES_URL = 'https://www.easa.europa.eu/en/domains/civil-drones'
const ENAV_AIP_URL = 'https://www.enav.it/'

interface AltitudeBand {
  zone: UasZoneFeature
  lower: number
  upper: number
  top: number
  height: number
  color: string
  active: boolean
  clipped: boolean
}

const reference = computed(() => props.position ?? props.center)
const hasReference = computed(() => {
  const point = reference.value
  return Number.isFinite(point.lat)
    && Number.isFinite(point.lng)
    && (Math.abs(point.lat) > 0.0001 || Math.abs(point.lng) > 0.0001)
})
const locationLabel = computed(() => props.position ? 'drone position' : 'map center')

const zonesOverPoint = computed(() => {
  if (!hasReference.value) return []
  const point = reference.value
  return props.zones
    .filter(zone => geometryContains(point.lat, point.lng, zone.geometry))
    .sort((a, b) => {
      const rank = { prohibited: 0, restricted: 1, info: 2 }
      return rank[zoneSeverity(a)] - rank[zoneSeverity(b)]
    })
})

const maxScale = computed(() => {
  const altitude = Number.isFinite(props.altitudeAgl) ? props.altitudeAgl : 0
  const uppers = zonesOverPoint.value
    .map(zone => Number(zone.properties.upperLimit))
    .filter(value => Number.isFinite(value) && value > 0)
  const highest = uppers.length ? Math.max(...uppers) : 0
  const target = Math.max(120, altitude + 30, Math.min(600, highest))
  return Math.ceil(target / 30) * 30
})

const ticks = computed(() => {
  const scale = maxScale.value
  return [0, 0.25, 0.5, 0.75, 1].map(fraction => ({
    fraction,
    value: Math.round(scale * fraction),
    bottom: `${fraction * 100}%`
  }))
})

const bands = computed<AltitudeBand[]>(() => {
  const scale = maxScale.value
  return zonesOverPoint.value.map((zone) => {
    const rawLower = Number(zone.properties.lowerLimit)
    const rawUpper = Number(zone.properties.upperLimit)
    const lower = Number.isFinite(rawLower) ? Math.max(0, rawLower) : 0
    const upper = Number.isFinite(rawUpper) ? rawUpper : scale
    const clipped = upper > scale
    const visibleLower = Math.min(lower, scale)
    const visibleUpper = Math.min(upper, scale)
    return {
      zone,
      lower,
      upper,
      top: (1 - visibleUpper / scale) * 100,
      height: Math.max(2.5, (visibleUpper - visibleLower) / scale * 100),
      color: zoneColor(zone),
      active: props.altitudeAgl >= lower && props.altitudeAgl <= upper,
      clipped
    }
  })
})

const overlappingZones = computed(() => bands.value.filter(band => band.active))
const restrictedZones = computed(() => overlappingZones.value.filter(band => zoneSeverity(band.zone) !== 'info'))
const hasProhibited = computed(() => overlappingZones.value.some(band => zoneSeverity(band.zone) === 'prohibited'))
const requiresAuthorisation = computed(() => overlappingZones.value.some(band => zoneSeverity(band.zone) === 'restricted'))
const airspaceStatus = computed(() => {
  if (!hasReference.value) return { label: 'No position', detail: 'Waiting for a GPS fix or a map centre.', color: 'text-muted', icon: 'i-lucide-map-pin-off' }
  if (props.loading) return { label: 'Checking airspace…', detail: 'Loading UAS geographical zones.', color: 'text-primary', icon: 'i-lucide-loader-circle' }
  if (props.error) return { label: 'Airspace unavailable', detail: props.error, color: 'text-warning', icon: 'i-lucide-triangle-alert' }
  if (props.zoomHint) return { label: 'Zoom in for zones', detail: props.zoomHint, color: 'text-muted', icon: 'i-lucide-search' }
  if (!zonesOverPoint.value.length) return { label: 'No known UAS zone', detail: 'No mapped zone footprint at this point. Always verify AIP/NOTAM.', color: 'text-success', icon: 'i-lucide-circle-check' }
  if (hasProhibited.value) return { label: 'Prohibited at this altitude', detail: 'Do not fly here without an explicit authorisation.', color: 'text-error', icon: 'i-lucide-octagon-x' }
  if (requiresAuthorisation.value) return { label: 'Authorisation required', detail: 'One or more overlapping zones require a permit at this altitude.', color: 'text-warning', icon: 'i-lucide-file-warning' }
  if (overlappingZones.value.length) return { label: 'Advisory zone', detail: 'Mapped UAS zone intersects this altitude. Check the official source.', color: 'text-primary', icon: 'i-lucide-info' }
  return { label: 'Outside active bands', detail: `${zonesOverPoint.value.length} zone footprint(s) here, none at ${Math.round(props.altitudeAgl)} m AGL.`, color: 'text-success', icon: 'i-lucide-circle-check' }
})

const droneSkyLink = computed(() => droneSkyCheckLink(reference.value.lat, reference.value.lng))
const altitudeStyle = computed(() => {
  const scale = maxScale.value
  const clamped = Math.max(0, Math.min(scale, props.altitudeAgl))
  return { bottom: `${(clamped / scale) * 100}%` }
})
const maxUpperLabel = computed(() => {
  const clipped = bands.value.filter(band => band.clipped)
  if (!clipped.length) return ''
  return `${clipped.length} zone(s) extend above the ${maxScale.value} m scale.`
})
</script>

<template>
  <section
    class="pointer-events-auto flex max-h-[min(82dvh,54rem,calc(100dvh-6rem))] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-default bg-default/95 shadow-xl"
    aria-label="3D airspace and authorisations"
  >
    <header class="flex items-center justify-between gap-2 border-b border-default px-3 py-2">
      <div class="flex min-w-0 items-center gap-2">
        <UIcon name="i-lucide-box" class="size-4 text-primary" aria-hidden="true" />
        <h2 class="truncate text-sm font-semibold text-highlighted">
          3D airspace
        </h2>
        <span class="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted">
          {{ Math.round(altitudeAgl) }} m AGL
        </span>
      </div>
      <div class="flex items-center gap-1">
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-refresh-cw"
          :loading="loading"
          aria-label="Refresh UAS zones"
          @click="emit('refresh')"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-x"
          aria-label="Close 3D airspace"
          @click="emit('close')"
        />
      </div>
    </header>

    <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
      <ExternalDataGate compact />
      <div class="flex items-start gap-2 rounded-lg border border-default bg-elevated/20 p-2">
        <UIcon
          :name="airspaceStatus.icon"
          class="mt-0.5 size-4 shrink-0"
          :class="airspaceStatus.color"
          aria-hidden="true"
        />
        <div class="min-w-0">
          <p class="font-semibold" :class="airspaceStatus.color">
            {{ airspaceStatus.label }}
          </p>
          <p class="mt-0.5 text-[10px] leading-4 text-muted">
            {{ airspaceStatus.detail }}
          </p>
        </div>
      </div>

      <section aria-labelledby="vertical-profile">
        <div class="mb-1 flex items-center justify-between gap-2">
          <h3 id="vertical-profile" class="text-[10px] font-semibold uppercase tracking-wide text-muted">
            Vertical cross-section
          </h3>
          <span class="text-[9px] text-muted">{{ locationLabel }}</span>
        </div>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <div class="flex gap-2">
            <div class="relative h-44 w-8 shrink-0" aria-hidden="true">
              <span
                v-for="tick in ticks"
                :key="tick.fraction"
                class="absolute right-0 translate-y-1/2 text-[9px] leading-none text-muted"
                :style="{ bottom: tick.bottom }"
              >
                {{ tick.value }}
              </span>
            </div>
            <div class="relative h-44 flex-1 overflow-hidden rounded border border-default/60 bg-default/50">
              <span
                v-for="tick in ticks"
                :key="`line-${tick.fraction}`"
                class="absolute inset-x-0 border-t border-default/40"
                :style="{ bottom: tick.bottom }"
                aria-hidden="true"
              />
              <span
                v-for="(band, index) in bands"
                :key="String(band.zone.properties.id ?? index)"
                class="absolute rounded-sm border"
                :class="band.active ? 'opacity-80' : 'opacity-35'"
                :style="{
                  bottom: `${band.top}%`,
                  height: `${band.height}%`,
                  left: `${4 + (index % 4) * 4}px`,
                  right: '4px',
                  backgroundColor: `${band.color}55`,
                  borderColor: band.color
                }"
                :title="`${zoneTitle(band.zone)} · ${formatZoneLimits(band.zone)}`"
                aria-hidden="true"
              />
              <div
                class="absolute inset-x-0 z-10 flex items-center"
                :style="altitudeStyle"
                aria-hidden="true"
              >
                <span class="h-px flex-1 bg-cyan-300" />
                <span class="rounded-sm bg-cyan-400 px-1 py-0.5 text-[9px] font-bold leading-none text-slate-950">
                  {{ Math.round(altitudeAgl) }} m
                </span>
              </div>
              <span
                class="absolute bottom-1 left-1 z-10 rounded bg-default/80 px-1 text-[9px] text-muted"
              >
                0 m AGL
              </span>
            </div>
          </div>
          <p class="mt-1 text-[9px] leading-4 text-muted">
            Scale 0–{{ maxScale }} m AGL. {{ maxUpperLabel || 'Bands show the vertical limits of mapped UAS zones at this point.' }}
          </p>
        </div>
      </section>

      <section aria-labelledby="overlapping-zones">
        <div class="mb-1 flex items-center justify-between gap-2">
          <h3 id="overlapping-zones" class="text-[10px] font-semibold uppercase tracking-wide text-muted">
            Overlapping zones
          </h3>
          <span class="rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] text-muted">
            {{ overlappingZones.length }} active
          </span>
        </div>
        <ul v-if="overlappingZones.length" class="space-y-1">
          <li
            v-for="band in overlappingZones"
            :key="String(band.zone.properties.id ?? band.zone.properties.name)"
            class="rounded-lg border px-2 py-1.5"
            :style="{ borderColor: `${band.color}66`, backgroundColor: `${band.color}12` }"
          >
            <div class="flex items-start gap-1.5">
              <span class="mt-1 size-2 shrink-0 rounded-full" :style="{ backgroundColor: band.color }" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-[11px] font-semibold text-highlighted">
                  {{ zoneTitle(band.zone) }}
                </p>
                <p class="text-[10px]" :style="{ color: band.color }">
                  {{ zoneSeverityLabel(band.zone) }} · {{ formatZoneLimits(band.zone) }}
                </p>
                <p v-if="band.zone.properties.type" class="text-[9px] text-muted">
                  {{ band.zone.properties.type }}
                </p>
              </div>
            </div>
          </li>
        </ul>
        <p v-else-if="zonesOverPoint.length" class="rounded-lg border border-default bg-elevated/20 px-2 py-2 text-[10px] leading-4 text-muted">
          No mapped zone band includes {{ Math.round(altitudeAgl) }} m AGL at this point.
          {{ restrictedZones.length ? 'Overlapping footprints exist at other altitudes.' : '' }}
        </p>
        <p v-else class="rounded-lg border border-default bg-elevated/20 px-2 py-2 text-[10px] leading-4 text-muted">
          No UAS zone footprint at this point in the loaded data.
        </p>
      </section>

      <section aria-labelledby="authorisations">
        <h3 id="authorisations" class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Flight authorisations
        </h3>
        <div class="rounded-lg border border-default bg-elevated/20 p-2">
          <p class="text-[10px] leading-4 text-muted">
            Before operating in controlled, restricted or prohibited airspace, confirm the applicable ENAC/EASA rules and request the authorisation through the official portal.
          </p>
          <div class="mt-2 grid gap-1">
            <UButton
              :to="DFLIGHT_URL"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              color="primary"
              variant="soft"
              block
              icon="i-lucide-file-check"
            >
              D-Flight authorisations
            </UButton>
            <UButton
              :to="ENAC_DRONES_URL"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              color="neutral"
              variant="ghost"
              block
              icon="i-lucide-landmark"
            >
              ENAC drone rules
            </UButton>
            <UButton
              :to="EASA_DRONES_URL"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              color="neutral"
              variant="ghost"
              block
              icon="i-lucide-globe"
            >
              EASA civil drones
            </UButton>
            <UButton
              :to="ENAV_AIP_URL"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              color="neutral"
              variant="ghost"
              block
              icon="i-lucide-book-open"
            >
              ENAV AIP & NOTAM
            </UButton>
            <UButton
              v-if="hasReference"
              :to="droneSkyLink"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              color="neutral"
              variant="ghost"
              block
              icon="i-lucide-map"
            >
              Open this point in DroneSkyCheck
            </UButton>
          </div>

          <details class="mt-2 rounded-md border border-default/60 px-2 py-1.5">
            <summary class="cursor-pointer text-[10px] font-semibold text-highlighted">
              Pre-flight authorisation checklist
            </summary>
            <ul class="mt-1 space-y-1 text-[10px] leading-4 text-muted">
              <li>Registration and operator ID visible on the aircraft.</li>
              <li>Remote ID transmitting and the operator ID matching the registration.</li>
              <li>Insurance and competency (A1/A2/A3 or STS) valid for the operation.</li>
              <li>Authorisation for restricted zones, CTR/ATZ or beyond VLOS.</li>
              <li>NOTAM, AIP and local ordinances checked for the flight window.</li>
              <li>Emergency procedures, observers and site permission confirmed.</li>
            </ul>
          </details>
        </div>
      </section>

      <p class="text-[10px] leading-4 text-muted">
        UAS zone data is advisory and may be incomplete. Always complete the official pre-flight check on D-Flight before take-off.
        <span v-if="updatedLabel"> Updated {{ updatedLabel }}.</span>
      </p>
    </div>
  </section>
</template>
