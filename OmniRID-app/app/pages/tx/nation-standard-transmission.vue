<script setup lang="ts">
import type { ConfigSection } from '~/components/device/ConfigPage.vue'
import {
  DEFAULTS, normalizeRegion, hasFlag, setFlag, TX_MODES, REGIONS,
  validateConfig as validateDeviceConfig, detectChip
} from '~/config/device'
import type { DeviceConfig, Issue, RegionCode } from '~/config/device'
import { useDeviceProfile, protocolOptions } from '~/composables/useDeviceProfile'
import { assetUrl } from '~/config/app'

const { target, protocol } = useDeviceProfile()

const regionFieldOptions = [
  { label: 'Auto-detect', value: 'auto' },
  ...(Object.keys(REGIONS) as Exclude<RegionCode, 'auto'>[]).map(code => ({ label: REGIONS[code].label, value: code }))
]

const MODE_TOGGLES = [
  { name: 'tx_wifi_bcn', flag: TX_MODES.wifiBeacon, label: 'WiFi Beacon', description: 'Broadcast the Remote ID over a WiFi Beacon as defined by ASTM F3411-22a.' },
  { name: 'tx_wifi_nan', flag: TX_MODES.wifiNan, label: 'WiFi NAN', description: 'Neighbor Awareness Networking, used by GB 42590 and Singapore B-RID.' },
  { name: 'tx_ble4', flag: TX_MODES.ble4, label: 'BLE 4.0', description: 'Classic Bluetooth Low Energy advertising channel.' },
  { name: 'tx_ble5', flag: TX_MODES.ble5, label: 'BLE 5.0 Long Range', description: 'Requires BLE 4.0 active and an ESP32-S3 (experimental).' }
] as const

const rateKeys = ['wifi_bcn_rate_hz', 'wifi_nan_rate_hz', 'ble4_rate_hz', 'ble5_rate_hz'] as (keyof typeof DEFAULTS)[]

const sections = computed<ConfigSection[]>(() => [{
  title: 'Operating region',
  description: 'Select the nation; the firmware picks the matching Remote ID standard.',
  fields: [
    { name: 'region_select', label: 'Region', type: 'select', value: 'auto', options: regionFieldOptions, description: 'Auto-detect defaults to Europe (EASA/EEA).' }
  ]
}, {
  title: 'Transmission schedule',
  description: 'Enable the broadcast interfaces the ESP uses to transmit the Remote ID.',
  fields: [
    ...MODE_TOGGLES.map(t => ({ name: t.name, label: t.label, type: 'toggle' as const, value: false, description: t.description })),
    { name: 'bcast_powerup', label: 'Broadcast without GPS', type: 'toggle', value: false, description: 'Send a Basic ID as soon as the device boots, even without a GPS fix.' },
    { name: 'wifi_channel', label: 'WiFi channel', type: 'number', value: DEFAULTS.wifi_channel },
    { name: 'wifi_power_dbm', label: 'WiFi power (dBm)', type: 'number', value: DEFAULTS.wifi_power_dbm },
    { name: 'ble4_power_dbm', label: 'BLE 4.0 power (dBm)', type: 'number', value: DEFAULTS.ble4_power_dbm },
    { name: 'ble5_power_dbm', label: 'BLE 5.0 power (dBm)', type: 'number', value: DEFAULTS.ble5_power_dbm },
    ...rateKeys.map(k => ({ name: k, label: k.replace('_rate_hz', '').replaceAll('_', ' ').toUpperCase() + ' rate (Hz)', type: 'number' as const, value: DEFAULTS[k] }))
  ]
}])

const mapPayload = (state: Record<string, unknown>): Record<string, unknown> => {
  let tx_modes = 0
  for (const t of MODE_TOGGLES) tx_modes = setFlag(tx_modes, t.flag, !!state[t.name])
  const num = (key: keyof typeof DEFAULTS) => Number(state[key] ?? DEFAULTS[key])
  return {
    region: normalizeRegion(state.region_select),
    tx_modes,
    bcast_powerup: state.bcast_powerup ? 1 : 0,
    wifi_channel: num('wifi_channel'),
    wifi_power_dbm: num('wifi_power_dbm'),
    wifi_bcn_rate_hz: num('wifi_bcn_rate_hz'),
    wifi_nan_rate_hz: num('wifi_nan_rate_hz'),
    ble4_power_dbm: num('ble4_power_dbm'),
    ble4_rate_hz: num('ble4_rate_hz'),
    ble5_power_dbm: num('ble5_power_dbm'),
    ble5_rate_hz: num('ble5_rate_hz')
  }
}

const applyLoaded = (cfg: Record<string, unknown>, set: (key: string, value: unknown) => void) => {
  set('region_select', normalizeRegion(cfg.region))
  const tx = Number(cfg.tx_modes ?? DEFAULTS.tx_modes)
  for (const t of MODE_TOGGLES) set(t.name, hasFlag(tx, t.flag))
  set('bcast_powerup', Number(cfg.bcast_powerup ?? 0) !== 0)
  for (const k of rateKeys) set(k, Number(cfg[k] ?? DEFAULTS[k]))
  for (const k of ['wifi_channel', 'wifi_power_dbm', 'ble4_power_dbm', 'ble5_power_dbm'] as (keyof typeof DEFAULTS)[])
    set(k, Number(cfg[k] ?? DEFAULTS[k]))
}

const validate = (cfg: DeviceConfig): Issue[] => validateDeviceConfig(cfg, { chip: detectChip(target.value) })

const protocolLabel = computed(() => {
  const p = protocolOptions.find(o => o.value === protocol.value)
  return p?.label ?? String(protocol.value ?? 'Auto-detect')
})
</script>

<template>
  <DeviceConfigPage
    group="tx"
    description="Select the operating nation, Remote ID standard and transmission schedule."
    :sections="sections"
    :load="true"
    :validate-config="validate"
    :map-payload="mapPayload"
    :apply-loaded="applyLoaded"
  >
    <template #after-hero>
      <section aria-labelledby="rid-flow-title" class="mt-4 rounded-xl border border-default bg-elevated/20 p-4 sm:p-5">
        <div class="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p class="label-data">
              System overview
            </p>
            <h2 id="rid-flow-title" class="text-display mt-1 text-base font-semibold text-highlighted sm:text-lg">
              Inputs to Remote ID broadcasts
            </h2>
          </div>
          <span class="font-mono text-xs text-primary">ASTM F3411-22a</span>
        </div>

        <div class="grid items-center gap-3 lg:grid-cols-[1fr_auto_0.9fr_auto_1fr]">
          <div class="min-w-0">
            <p class="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
              Flight-controller input
            </p>
            <div class="rounded-md border border-default bg-default px-3 py-2.5">
              <p class="font-mono text-xs text-highlighted">
                {{ protocolLabel }}
              </p>
              <p class="mt-1 text-[11px] text-muted">
                Selected on /tx/hardware
              </p>
            </div>
          </div>

          <UIcon name="i-lucide-arrow-right" class="hidden size-5 text-primary lg:block" aria-hidden="true" />
          <UIcon name="i-lucide-arrow-down" class="mx-auto size-5 text-primary lg:hidden" aria-hidden="true" />

          <div class="rounded-lg border border-primary/40 bg-primary/5 px-4 py-4 text-center">
            <img :src="assetUrl('images/logo.svg')" alt="" class="mx-auto size-8 dark:invert">
            <p class="mt-2 text-sm font-semibold text-highlighted">
              OmniRID
            </p>
            <p class="mt-0.5 font-mono text-[11px] text-muted">
              Parse · identify · encode
            </p>
          </div>

          <UIcon name="i-lucide-arrow-right" class="hidden size-5 text-primary lg:block" aria-hidden="true" />
          <UIcon name="i-lucide-arrow-down" class="mx-auto size-5 text-primary lg:hidden" aria-hidden="true" />

          <div class="min-w-0">
            <p class="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
              Broadcast outputs
            </p>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              <div class="flex min-w-0 items-center gap-2 rounded-md border border-default bg-default px-2.5 py-2">
                <UIcon name="i-lucide-wifi" class="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span class="min-w-0 text-xs font-medium text-highlighted">WiFi Beacon</span>
              </div>
              <div class="flex min-w-0 items-center gap-2 rounded-md border border-default bg-default px-2.5 py-2">
                <UIcon name="i-lucide-signal" class="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span class="min-w-0 text-xs font-medium text-highlighted">WiFi NAN</span>
              </div>
              <div class="flex min-w-0 items-center gap-2 rounded-md border border-default bg-default px-2.5 py-2">
                <UIcon name="i-lucide-bluetooth" class="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span class="min-w-0 text-xs font-medium text-highlighted">BLE 4.0</span>
              </div>
              <div class="flex min-w-0 items-center gap-2 rounded-md border border-default bg-default px-2.5 py-2">
                <UIcon name="i-lucide-bluetooth" class="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span class="min-w-0 text-xs font-medium text-highlighted">BLE 5.0</span>
              </div>
            </div>
          </div>
        </div>
        <p class="mt-3 text-[11px] text-muted">
          BLE 5.0 Long Range support depends on the ESP32 model. Protocol input comes from Hardware settings.
        </p>
      </section>
    </template>
  </DeviceConfigPage>
</template>
