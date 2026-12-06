<script setup lang="ts">
import { pageForRoute, pageStatusMeta } from '~/pages.config'

const route = useRoute()
const page = computed(() => pageForRoute(route.path))
const heroTitle = computed(() => page.value?.label ?? 'Flight Logs')
const heroStatus = computed(() => page.value ? pageStatusMeta(page.value.status) : undefined)
</script>

<template>
  <UDashboardPanel id="flight-logs" class="bg-default" :ui="{ root: 'pt-16' }">
    <template #body>
      <div class="mx-auto w-full max-w-[1400px] space-y-6 px-4 pb-16 sm:px-6 lg:px-10">
        <PageHero
          :title="heroTitle"
          icon="i-lucide-chart-line"
          description="Open Mission Planner telemetry and DataFlash logs to review flight statistics, telemetry charts, the flown track and the event timeline. Files stay on this device."
          :status="heroStatus"
          size="sm"
        />

        <FlightLogViewer />
      </div>
    </template>
  </UDashboardPanel>
</template>
