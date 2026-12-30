<script setup lang="ts">
const { externalDataEnabled, enableExternalData } = useExternalData()

withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
</script>

<template>
  <UAlert
    v-if="!externalDataEnabled"
    :title="compact ? 'External data is off' : 'Privacy mode: external data is off'"
    :description="compact
      ? 'Map tiles, weather, ADS-B, airspace and elevation are blocked. Allow third-party services for this session only.'
      : 'Map tiles, weather, ADS-B, UAS zones, elevation and other third-party services are blocked by default. Enabling them sends your position or IP to external providers for this session only — a reload turns everything off again.'"
    color="warning"
    variant="soft"
    icon="i-lucide-shield-check"
  >
    <template #actions>
      <UButton
        size="xs"
        color="warning"
        icon="i-lucide-check"
        label="Allow for this session"
        @click="enableExternalData"
      />
    </template>
  </UAlert>
</template>
