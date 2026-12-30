<script setup lang="ts">
import {
  BASEMAPS,
  type BasemapId,
  type MapLayerControl,
  type MapLayerGroupId
} from '~/config/mapLayers'

const props = defineProps<{
  basemap: BasemapId
  layers: MapLayerControl[]
  attribution: string[]
}>()

const emit = defineEmits<{
  close: []
  toggle: [id: string]
  refresh: [id: string]
  selectBasemap: [id: BasemapId]
  openWeather: []
}>()

const GROUP_ORDER: Array<{ id: MapLayerGroupId, label: string, icon: string }> = [
  { id: 'airspace', label: 'Airspace & regulation', icon: 'i-lucide-shield' },
  { id: 'traffic', label: 'Traffic & terrain', icon: 'i-lucide-radar' },
  { id: 'risk', label: 'Ground risk (OpenStreetMap)', icon: 'i-lucide-triangle-alert' },
  { id: 'weather', label: 'Weather & environment', icon: 'i-lucide-cloud-sun' }
]

const groups = computed(() => GROUP_ORDER
  .map(group => ({
    ...group,
    items: props.layers.filter(layer => layer.group === group.id)
  }))
  .filter(group => group.items.length > 0))

const activeCount = computed(() => props.layers.filter(layer => layer.enabled).length)
</script>

<template>
  <section
    class="pointer-events-auto flex max-h-[min(72dvh,44rem,calc(100dvh-6rem))] w-[min(21rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-default bg-default/95 shadow-xl"
    aria-label="Map layers"
  >
    <header class="flex items-center justify-between gap-2 border-b border-default px-3 py-2">
      <div class="flex min-w-0 items-center gap-2">
        <UIcon name="i-lucide-layers" class="size-4 text-primary" aria-hidden="true" />
        <h2 class="truncate text-sm font-semibold text-highlighted">
          Map layers
        </h2>
        <span class="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
          {{ activeCount }} on
        </span>
      </div>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-lucide-x"
        aria-label="Close map layers"
        @click="emit('close')"
      />
    </header>

    <div class="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
      <ExternalDataGate compact />
      <section aria-labelledby="layer-basemap">
        <h3 id="layer-basemap" class="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          Base map
        </h3>
        <div class="grid grid-cols-3 gap-1">
          <UButton
            v-for="item in BASEMAPS"
            :key="item.id"
            :color="basemap === item.id ? 'primary' : 'neutral'"
            :variant="basemap === item.id ? 'soft' : 'ghost'"
            size="xs"
            block
            :icon="item.icon"
            :aria-pressed="basemap === item.id"
            @click="emit('selectBasemap', item.id)"
          >
            {{ item.label }}
          </UButton>
        </div>
      </section>

      <section
        v-for="group in groups"
        :key="group.id"
        class="mt-3"
        :aria-labelledby="`layer-group-${group.id}`"
      >
        <h3 :id="`layer-group-${group.id}`" class="flex items-center gap-1.5 px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
          <UIcon :name="group.icon" class="size-3" aria-hidden="true" />
          {{ group.label }}
        </h3>

        <div class="space-y-1">
          <article
            v-for="layer in group.items"
            :key="layer.id"
            class="rounded-lg border px-2 py-1.5 transition-colors"
            :class="layer.enabled ? 'border-primary/30 bg-primary/5' : 'border-default/60 bg-elevated/20'"
          >
            <div class="flex items-start gap-2">
              <span class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-elevated text-muted">
                <UIcon :name="layer.icon" class="size-3.5" aria-hidden="true" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <h4 class="truncate text-xs font-semibold text-highlighted">
                    {{ layer.label }}
                  </h4>
                  <span
                    v-if="layer.enabled && layer.count !== null && layer.count !== undefined"
                    class="shrink-0 rounded bg-elevated px-1 py-0.5 font-mono text-[9px] text-muted"
                  >
                    {{ layer.count }}{{ layer.countLabel ? ` ${layer.countLabel}` : '' }}
                  </span>
                  <UIcon
                    v-if="layer.loading"
                    name="i-lucide-loader-circle"
                    class="size-3 animate-spin text-primary"
                    aria-label="Loading layer"
                  />
                </div>
                <p class="mt-0.5 text-[10px] leading-4 text-muted">
                  {{ layer.description }}
                </p>
                <p v-if="layer.detail" class="mt-0.5 text-[10px] leading-4 text-muted/90">
                  {{ layer.detail }}
                </p>
                <p v-if="layer.error" class="mt-0.5 text-[10px] leading-4 text-warning" role="status">
                  {{ layer.error }}
                </p>
              </div>
              <div class="flex shrink-0 flex-col items-end gap-1">
                <button
                  type="button"
                  role="switch"
                  :aria-checked="layer.enabled"
                  :aria-label="`${layer.enabled ? 'Disable' : 'Enable'} ${layer.label}`"
                  class="relative inline-flex h-5 w-9 items-center rounded-full transition-colors"
                  :class="layer.enabled ? 'bg-primary' : 'bg-elevated ring-1 ring-default'"
                  @click="emit('toggle', layer.id)"
                >
                  <span
                    class="inline-block size-4 rounded-full bg-white shadow transition-transform"
                    :class="layer.enabled ? 'translate-x-4' : 'translate-x-0.5'"
                  />
                </button>
                <UButton
                  v-if="layer.refreshable"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-refresh-cw"
                  :aria-label="`Refresh ${layer.label}`"
                  :disabled="layer.loading"
                  @click="emit('refresh', layer.id)"
                />
              </div>
            </div>
          </article>

          <UButton
            v-if="group.id === 'weather'"
            color="neutral"
            variant="soft"
            size="sm"
            block
            icon="i-lucide-cloud-sun"
            @click="emit('openWeather')"
          >
            Open weather & advisories
          </UButton>
        </div>
      </section>

      <p class="mt-3 px-1 text-[10px] leading-4 text-muted">
        Community and third-party data are advisory. Always confirm official AIP, NOTAM and D-Flight information before flight.
      </p>
      <p class="mt-1 px-1 text-[10px] leading-4 text-muted/80">
        {{ attribution.join(' · ') }}
      </p>
    </div>
  </section>
</template>
