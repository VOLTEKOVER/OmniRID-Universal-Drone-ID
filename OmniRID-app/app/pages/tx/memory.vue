<script setup lang="ts">
import { pageForRoute, pageStatusMeta } from '~/pages.config'
import { onMounted, ref } from 'vue'
import { useEspConnection } from '~/composables/useEspConnection'

interface HeapUsage {
  totalBytes: number
  freeBytes: number
  usedBytes: number
  minimumFreeBytes: number
}

const route = useRoute()
const page = computed(() => pageForRoute(route.path))
const heroTitle = computed(() => page.value?.label ?? 'Memory')
const heroStatus = computed(() => page.value ? pageStatusMeta(page.value.status) : undefined)
const { proxyFetch, isEspConnected } = useEspConnection()
const heapUsage = ref<HeapUsage | null>(null)
const memoryMessage = ref('')
const memoryLoading = ref(true)
const heapUsedPercent = computed(() => heapUsage.value
  ? Math.min(100, Math.max(0, heapUsage.value.usedBytes / heapUsage.value.totalBytes * 100))
  : 0)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isNonnegativeNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex++
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`
}

const loadMemoryUsage = async () => {
  if (!isEspConnected.value) {
    heapUsage.value = null
    memoryMessage.value = 'Connect to an ESP32 to read live heap statistics.'
    memoryLoading.value = false
    return
  }

  memoryLoading.value = true
  try {
    const report = await proxyFetch<unknown>('api/memory', { timeout: 4500 })
    if (!isRecord(report)) throw new Error('Memory data is not available from this firmware.')
    if (report.simulated === true) {
      heapUsage.value = null
      memoryMessage.value = 'Hardware memory statistics are not available in simulation mode.'
      return
    }

    const heap = report.heap
    if (!isRecord(heap)) throw new Error('Memory data is not available from this firmware.')
    const total = heap.total_bytes
    const free = heap.free_bytes
    const used = heap.used_bytes
    const minimumFree = heap.minimum_free_bytes
    if (!isNonnegativeNumber(total)
      || !isNonnegativeNumber(free)
      || !isNonnegativeNumber(used)
      || !isNonnegativeNumber(minimumFree)
      || total === 0
      || free > total
      || used !== total - free
      || minimumFree > total) {
      throw new Error('The firmware returned invalid memory statistics.')
    }

    heapUsage.value = {
      totalBytes: total,
      freeBytes: free,
      usedBytes: used,
      minimumFreeBytes: minimumFree
    }
    memoryMessage.value = ''
  } catch (error) {
    heapUsage.value = null
    memoryMessage.value = error instanceof Error
      ? error.message
      : 'Live heap statistics are not available from this firmware.'
  } finally {
    memoryLoading.value = false
  }
}

onMounted(() => {
  void loadMemoryUsage()
  memoryRefreshTimer = window.setInterval(() => void loadMemoryUsage(), 10000)
})

let memoryRefreshTimer: number | undefined

onBeforeUnmount(() => {
  if (memoryRefreshTimer !== undefined) window.clearInterval(memoryRefreshTimer)
})
</script>

<template>
  <UDashboardPanel id="device-memory" class="bg-default" :ui="{ root: 'pt-16' }">
    <template #body>
      <div class="mx-auto w-full max-w-[1400px] space-y-6 px-4 pb-16 sm:px-6 lg:px-10">
        <SectionTabs group="tx" class="mb-2" />

        <PageHero
          :title="heroTitle"
          icon="i-lucide-database"
          description="Live runtime memory and storage availability."
          :status="heroStatus"
          size="sm"
        />

        <section aria-label="Device memory usage" class="space-y-3">
          <article class="rounded-xl border border-default bg-elevated/30 p-4 sm:p-5">
            <div class="flex items-start gap-3">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <UIcon name="i-lucide-cpu" class="size-5" aria-hidden="true" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold text-highlighted">
                      Runtime RAM (heap)
                    </h2>
                    <p class="mt-0.5 text-xs text-muted">
                      ESP-IDF default allocator heap
                    </p>
                  </div>
                  <span
                    class="rounded-md border border-default bg-default px-2.5 py-1 font-mono text-xs"
                    :class="heapUsage ? 'text-success' : 'text-muted'"
                  >
                    {{ heapUsage ? 'Live' : memoryLoading ? 'Reading…' : 'Unavailable' }}
                  </span>
                </div>
                <div class="mt-4 h-2 overflow-hidden rounded-full bg-accented" role="img" :aria-label="heapUsage ? `${heapUsedPercent.toFixed(1)} percent of runtime heap is used` : 'Runtime heap usage unavailable'">
                  <div
                    v-if="heapUsage"
                    class="h-full rounded-full bg-primary transition-[width]"
                    :style="{ width: `${heapUsedPercent}%` }"
                  />
                  <div v-else class="h-full w-full border border-dashed border-muted/50 bg-elevated/50" />
                </div>
                <p v-if="heapUsage" class="mt-2 text-xs text-muted">
                  {{ formatBytes(heapUsage.usedBytes) }} used
                  · {{ formatBytes(heapUsage.freeBytes) }} free
                  · {{ formatBytes(heapUsage.totalBytes) }} total
                </p>
                <p v-if="heapUsage" class="mt-1 text-xs text-muted">
                  Lowest free heap since boot: {{ formatBytes(heapUsage.minimumFreeBytes) }}
                </p>
                <p v-else class="mt-2 text-xs text-muted" role="status">
                  {{ memoryMessage || 'Waiting for live heap statistics from the firmware.' }}
                </p>
              </div>
            </div>
          </article>

          <article class="rounded-xl border border-dashed border-default bg-default p-4 sm:p-5">
            <div class="flex items-start gap-3">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-elevated text-muted">
                <UIcon name="i-lucide-hard-drive" class="size-5" aria-hidden="true" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold text-highlighted">
                      Internal flash and NVS
                    </h2>
                    <p class="mt-0.5 text-xs text-muted">
                      Firmware partitions and configuration storage
                    </p>
                  </div>
                  <span class="rounded-md border border-default bg-elevated/40 px-2.5 py-1 font-mono text-xs text-muted">
                    Usage unavailable
                  </span>
                </div>
                <p class="mt-3 text-xs text-muted">
                  This firmware does not expose a reliable occupied-byte total for its flash partitions or NVS. No usage estimate is shown.
                </p>
              </div>
            </div>
          </article>

          <article class="rounded-xl border border-dashed border-default bg-default p-4 sm:p-5">
            <div class="flex items-start gap-3">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-elevated text-muted">
                <UIcon name="i-lucide-database" class="size-5" aria-hidden="true" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold text-highlighted">
                      SD card
                    </h2>
                    <p class="mt-0.5 text-xs text-muted">
                      External storage hardware
                    </p>
                  </div>
                  <span class="rounded-md border border-default bg-elevated/40 px-2.5 py-1 font-mono text-xs text-muted">
                    Unavailable
                  </span>
                </div>
                <div class="mt-4 h-2 overflow-hidden rounded-full bg-accented" aria-hidden="true">
                  <div class="h-full w-full rounded-full border border-dashed border-muted/50 bg-elevated/50" />
                </div>
                <p class="mt-2 text-xs text-muted">
                  The current firmware has no proven SD hardware support, so SD capacity and usage are not reported.
                </p>
              </div>
            </div>
          </article>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>
