<script setup lang="ts">
import { defaults, useAppSettings } from '~/composables/useAppSettings'
import type { VirtualConnection } from '~/composables/useAppSettings'

// The scroll area is capped in the desktop popover but should fill the
// available height when hosted in a slideover.
withDefaults(defineProps<{ scrollClass?: string }>(), { scrollClass: 'max-h-[60vh]' })

const { settings, loaded } = useAppSettings()
const { externalDataEnabled, enableExternalData, disableExternalData, clearLocalData } = useExternalData()
const { confirm: securityConfirm } = useSecurityConfirm()
const defaultCityDraft = ref(settings.value.defaultCity)
const toast = useToast()

const applyDefaultCity = () => {
  const city = defaultCityDraft.value.trim()
  if (!city) return
  settings.value.defaultCity = city
  defaultCityDraft.value = city
  toast.add({
    title: 'Default city saved',
    description: `The map will center on “${city}”.`,
    icon: 'i-lucide-check',
    color: 'success'
  })
}

const virtualConnectionOptions: { label: string, value: VirtualConnection, icon: string }[] = [
  { label: 'WiFi', value: 'wifi', icon: 'i-lucide-wifi' },
  { label: 'USB', value: 'usb', icon: 'i-lucide-usb' },
  { label: 'Off', value: 'off', icon: 'i-lucide-power' }
]

const resetSettings = () => {
  settings.value = { ...defaults }
  defaultCityDraft.value = defaults.defaultCity
}

const clearAllLocalData = async () => {
  const ok = await securityConfirm('Delete all OmniRID data stored in this browser (settings, ESP address, session token, presets, map preferences)?\n\nThe ESP32 device configuration is not changed. The app will reload.')
  if (!ok) return
  clearLocalData()
  settings.value = { ...defaults }
  defaultCityDraft.value = defaults.defaultCity
  window.location.reload()
}

watch(loaded, (isLoaded) => {
  if (isLoaded) defaultCityDraft.value = settings.value.defaultCity
})
</script>

<template>
  <div class="flex min-h-0 flex-col">
    <div class="space-y-6 overflow-y-auto px-4 py-4" :class="scrollClass">
      <section>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
          Interface
        </p>
        <div class="mt-2 divide-y divide-default border-y border-default">
          <div class="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-baseline gap-2">
              <p class="text-sm font-medium text-highlighted">
                UI Scale
              </p>
              <span class="rounded-md bg-elevated px-1.5 py-0.5 text-xs tabular-nums text-muted" aria-hidden="true">{{ settings.uiScale }}%</span>
            </div>
            <div class="w-full sm:w-40">
              <USlider
                v-model="settings.uiScale"
                :min="50"
                :max="150"
                :step="5"
                aria-label="Interface scale"
              />
            </div>
          </div>
          <div class="flex items-center justify-between gap-4 py-3">
            <div>
              <p class="text-sm font-medium text-highlighted">
                Language
              </p>
              <p class="mt-0.5 text-xs text-muted">
                The interface is currently available in English only.
              </p>
            </div>
            <UBadge
              color="neutral"
              variant="subtle"
              label="English"
              class="shrink-0"
            />
          </div>
        </div>
      </section>

      <section
        aria-labelledby="devsettings-heading"
        class="rounded-xl border border-default bg-elevated/20 p-3"
      >
        <div class="mb-1 flex items-center gap-2">
          <UIcon name="i-lucide-flask-conical" class="size-3.5 text-muted" aria-hidden="true" />
          <p id="devsettings-heading" class="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
            DevSettings
          </p>
        </div>
        <div class="divide-y divide-default">
          <div class="flex flex-col gap-3 py-3">
            <div>
              <p class="text-sm font-medium text-highlighted">
                Virtual connection
              </p>
              <p class="mt-0.5 text-xs text-muted">
                Simulate a WiFi link to the ESP to explore the app without hardware. Off connects to a real device.
              </p>
            </div>
            <div class="flex items-center gap-1 rounded-lg border border-default bg-elevated/60 p-1">
              <button
                v-for="option in virtualConnectionOptions"
                :key="option.value"
                type="button"
                class="flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition"
                :class="settings.virtualConnection === option.value ? 'bg-primary text-inverted' : 'text-muted hover:text-highlighted'"
                @click="settings.virtualConnection = option.value"
              >
                <UIcon :name="option.icon" class="size-3.5" />
                <span>{{ option.label }}</span>
              </button>
            </div>
          </div>
          <div class="flex flex-col gap-2 py-3">
            <div>
              <p class="text-sm font-medium text-highlighted">
                Default map city
              </p>
              <p class="mt-0.5 text-xs text-muted">
                Choose a city for development detections. An external OpenStreetMap Nominatim lookup runs only when you press “Locate city” on the dashboard.
              </p>
            </div>
            <div class="flex gap-2">
              <UInput
                v-model="defaultCityDraft"
                class="min-w-0 flex-1"
                placeholder="e.g. Rome, Italy"
                aria-label="Default map city"
                @keydown.enter="applyDefaultCity"
              />
              <UButton
                label="Set city"
                :disabled="!defaultCityDraft.trim()"
                @click="applyDefaultCity"
              />
            </div>
          </div>
          <div class="flex items-start justify-between gap-4 py-3">
            <div>
              <p class="text-sm font-medium text-highlighted">
                Virtual nearby drones
              </p>
              <p class="mt-0.5 text-xs text-muted">
                Generate simulated Remote ID detections around the default map city in development mode.
              </p>
            </div>
            <USwitch v-model="settings.virtualNearbyDrones" :disabled="settings.virtualConnection === 'off'" />
          </div>
        </div>
      </section>

      <section>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
          Privacy
        </p>
        <div class="mt-2 divide-y divide-default border-y border-default">
          <div class="flex items-start justify-between gap-4 py-3">
            <div>
              <p class="text-sm font-medium text-highlighted">
                Third-party services
              </p>
              <p class="mt-0.5 text-xs text-muted">
                Allow map tiles, weather, ADS-B, UAS zones and elevation to contact external providers. Session only — never saved, and turned off on reload.
              </p>
            </div>
            <USwitch
              :model-value="externalDataEnabled"
              :aria-label="externalDataEnabled ? 'Disable third-party services' : 'Enable third-party services for this session'"
              @update:model-value="($event ? enableExternalData() : disableExternalData())"
            />
          </div>
          <div class="flex items-start justify-between gap-4 py-3">
            <div>
              <p class="text-sm font-medium text-highlighted">
                Clear all local data
              </p>
              <p class="mt-0.5 text-xs text-muted">
                Remove all OmniRID keys from this browser (settings, ESP address, session token and preferences) and reload.
              </p>
            </div>
            <UButton
              color="error"
              variant="soft"
              size="xs"
              icon="i-lucide-trash-2"
              label="Delete data"
              class="shrink-0"
              @click="clearAllLocalData"
            />
          </div>
        </div>
      </section>

      <UAlert
        title="Make a backup before applying presets"
        description="Please make sure you backup your current configuration (Save backup button or via CLI if the button is disabled) before picking and applying presets. Otherwise there is no way to return to previous configuration after applying presets."
        color="warning"
        variant="soft"
        icon="i-lucide-triangle-alert"
      />
    </div>

    <div class="flex items-center justify-between gap-3 border-t border-default px-4 py-3">
      <p class="text-xs text-muted">
        Stored locally on this device.
      </p>
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        label="Reset to defaults"
        @click="resetSettings"
      />
    </div>
  </div>
</template>
