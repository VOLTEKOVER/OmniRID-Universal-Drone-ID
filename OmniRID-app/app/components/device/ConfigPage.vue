<script setup lang="ts">
import { pageForRoute, pageStatusMeta } from '~/pages.config'
import { BAUD_RATES, CAN_BITRATES, DEFAULTS, LIMITS, pageStatus as schemaPageStatus } from '~/config/device'
import type { DeviceConfig, Issue, PageId } from '~/config/device'
import { useSecurityConfirm } from '~/composables/useSecurityConfirm'

type FieldType = 'text' | 'number' | 'password' | 'select' | 'toggle' | 'textarea' | 'chips'

export type ConfigField = {
  name: string
  label: string
  type?: FieldType
  placeholder?: string
  description?: string
  disabled?: boolean
  maxlength?: number
  options?: { label: string, value: string }[]
  value?: string | number | boolean
  stepper?: boolean
  step?: number
}

export type ConfigSection = {
  title: string
  description?: string
  fields: ConfigField[]
}

export type ConfigDanger = {
  title?: string
  description: string
  link?: { label: string, to: string }
}

const props = withDefaults(defineProps<{
  title?: string
  description: string
  icon?: string
  status?: string
  sections: ConfigSection[]
  group?: string
  readonly?: boolean
  savable?: boolean
  load?: boolean
  validateConfig?: (cfg: DeviceConfig) => Issue[]
  mapPayload?: (state: Record<string, unknown>) => Record<string, unknown>
  applyLoaded?: (cfg: Record<string, unknown>, set: (key: string, value: unknown) => void) => void
  danger?: (state: Record<string, unknown>) => ConfigDanger[]
  headerActions?: { label: string, to: string }[]
}>(), {
  // Boolean props are `false` when absent, so the default must be explicit:
  // otherwise `savable !== false` would hide the action bar on every page.
  savable: true,
  readonly: false
})

const toast = useToast()
const { protocol, region, target } = useDeviceProfile()
const { notifyInfo, notifyWarning, notifyError } = useNotifications()
const { configActions } = useDashboard()

const route = useRoute()
const page = computed(() => pageForRoute(route.path))
const heroTitle = computed(() => props.title ?? page.value?.label ?? '')
const heroIcon = computed(() => props.icon ?? page.value?.icon)
const savable = computed(() => props.savable !== false && !props.readonly)
const heroId = computed(() => heroTitle.value.toLowerCase().replaceAll(' ', '-'))

const pageId = computed<PageId | undefined>(() => {
  const segment = route.path.split('/')[2]
  const map: Record<string, PageId | undefined> = {
    'nation': 'nation', 'nation-standard-transmission': 'nation', 'identity': 'identity',
    'hardware': 'hardware', 'system': 'system', 'security': 'system'
  }
  return segment ? map[segment] : undefined
})

const lockLevel = computed(() => {
  const v = state.lock_level
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : 0
  return Number.isFinite(n) ? n : 0
})

const issues = ref<Issue[]>([])
const dangerItems = computed(() => props.danger ? props.danger({ ...state }) : [])
const schemaStatus = computed(() => {
  if (!props.validateConfig || !pageId.value || !issues.value.length) return undefined
  const status = pageId.value === 'hardware'
    ? issues.value.some(issue => issue.severity === 'error')
      ? 'invalid'
      : 'warning'
    : schemaPageStatus(issues.value, pageId.value)
  if (status === 'invalid') return { label: 'Invalid config', color: 'error' as const }
  if (status === 'warning') return { label: 'Check config', color: 'warning' as const }
  return undefined
})

const heroStatus = computed(() => props.status
  ? { label: props.status }
  : schemaStatus.value
    ? schemaStatus.value
    : page.value
      ? { ...pageStatusMeta(page.value.status) }
      : undefined)

const isFactoryResetOpen = ref(false)
const restartDevice = async () => {
  if (!canConfig.value) {
    toast.add({
      title: 'ESP unreachable',
      description: !isEspConnected.value
        ? 'The device is not connected. Set the ESP address from the header.'
        : lastError.value ?? 'The device is not reachable.',
      icon: 'i-lucide-circle-alert',
      color: 'error'
    })
    return
  }
  if (!isAuthorized.value) {
    toast.add({
      title: 'Authentication required',
      description: 'Sign in to the device before restarting or resetting it.',
      icon: 'i-lucide-lock',
      color: 'warning'
    })
    notifyWarning('Authentication required', 'Sign in to the device to restart or reset it.')
    return
  }
  try {
    await proxyFetch('api/command', { method: 'POST', body: 'restart', timeout: 5000 })
    toast.add({
      title: 'Restarting device',
      description: 'The device will reboot shortly.',
      icon: 'i-lucide-rotate-ccw',
      color: 'warning'
    })
    notifyWarning('Restarting device', 'The device will reboot shortly.')
  } catch (error: unknown) {
    const err = error as { data?: { error?: string }, message?: string }
    const msg = err?.data?.error || err?.message || 'Failed to restart device.'
    toast.add({
      title: 'Restart failed',
      description: msg,
      icon: 'i-lucide-circle-alert',
      color: 'error'
    })
    notifyError('Restart failed', msg)
  }
}
const performFactoryReset = async () => {
  isFactoryResetOpen.value = false
  if (!canConfig.value) {
    toast.add({
      title: 'ESP unreachable',
      description: !isEspConnected.value
        ? 'The device is not connected. Set the ESP address from the header.'
        : lastError.value ?? 'The device is not reachable.',
      icon: 'i-lucide-circle-alert',
      color: 'error'
    })
    return
  }
  if (!isAuthorized.value) {
    toast.add({
      title: 'Authentication required',
      description: 'Sign in to the device before restarting or resetting it.',
      icon: 'i-lucide-lock',
      color: 'warning'
    })
    notifyWarning('Authentication required', 'Sign in to the device to restart or reset it.')
    return
  }
  try {
    await proxyFetch('api/reset', { method: 'POST', body: '{}', timeout: 5000 })
    toast.add({
      title: 'Factory reset',
      description: 'Device configuration reset to defaults.',
      icon: 'i-lucide-alert-triangle',
      color: 'warning'
    })
    notifyWarning('Factory reset', 'Device configuration reset to defaults.')
  } catch (error: unknown) {
    const err = error as { data?: { error?: string }, message?: string }
    const msg = err?.data?.error || err?.message || 'Failed to factory reset device.'
    toast.add({
      title: 'Factory reset failed',
      description: msg,
      icon: 'i-lucide-circle-alert',
      color: 'error'
    })
    notifyError('Factory reset failed', msg)
  }
}

const fieldsFor = (sections: ConfigSection[]) => sections.flatMap(section => section.fields)

const initialValue = (field: ConfigField): string | number | boolean => {
  if (field.name === 'protocol') return protocol.value
  if (field.name === 'region' || field.name === 'region_select') {
    return region.value === 'auto' ? 'auto' : region.value.toUpperCase()
  }
  if (field.name === 'target') return target.value
  return field.value ?? (field.type === 'toggle' ? false : '')
}

// Heterogeneous form-state bag: fields hold strings, numbers and booleans and
// feed component v-models expecting different concrete types, so `any` is intended.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const state = reactive<Record<string, any>>(
  Object.fromEntries(fieldsFor(props.sections).map(field => [field.name, initialValue(field)]))
)

watch(() => props.sections, (sections) => {
  const fields = fieldsFor(sections)
  const names = new Set(fields.map(field => field.name))
  for (const field of fields) {
    if (!(field.name in state)) state[field.name] = initialValue(field)
  }
  for (const key of Object.keys(state)) {
    if (!names.has(key)) Reflect.deleteProperty(state, key)
  }
}, { deep: true })

watch(() => state.protocol, (value) => {
  if (typeof value === 'string') protocol.value = value as typeof protocol.value
})

const syncRegion = (value: unknown) => {
  if (typeof value !== 'string') return
  const normalized = value.toLowerCase()
  if (normalized === 'auto' || ['eur', 'faa', 'jpn', 'can', 'aus', 'nzl', 'chn'].includes(normalized)) {
    region.value = normalized as typeof region.value
  }
}

watch(() => state.region, syncRegion)
watch(() => state.region_select, syncRegion)

watch(() => state.target, (value) => {
  if (typeof value === 'string') target.value = value as typeof target.value
})

const errors = reactive<Record<string, string>>({})
const isSaving = ref(false)

const RATE_FIELDS = new Set(['wifi_bcn_rate_hz', 'wifi_nan_rate_hz', 'ble4_rate_hz', 'ble5_rate_hz'])
const GPIO_FIELDS = new Set([
  'tx_pin', 'rx_pin', 'dronecan_rx_gpio', 'dronecan_tx_gpio',
  'led_r_gpio', 'led_g_gpio', 'led_b_gpio', 'ota_trigger_gpio'
])
const ID_FIELDS = new Set(['uas_id', 'operator_id', 'uas_id_2'])
// Firmware string limits; keep the UI in sync with the NUL-terminated buffers.
const TEXT_LIMITS: Record<string, { max: number, min?: number, label: string }> = {
  self_id_text: { max: LIMITS.selfIdMax, label: 'Self-ID' },
  wifi_ssid: { max: LIMITS.wifiSsidMax, min: 1, label: 'SSID' }
}

const inRange = (value: number, min: number, max: number) => value >= min && value <= max

const validateField = (field: ConfigField) => {
  if (props.readonly || field.disabled) {
    Reflect.deleteProperty(errors, field.name)
    return true
  }

  const raw = state[field.name]
  const text = typeof raw === 'string' ? raw.trim() : raw
  const numeric = Number(text)
  let message = ''

  if (field.type === 'number' && (text === '' || text === null || !Number.isFinite(numeric))) {
    message = 'Enter a valid number.'
  } else if (ID_FIELDS.has(field.name) && text && !/^[A-Za-z0-9_.:/ -]{3,32}$/.test(String(text))) {
    message = 'Use 3-32 letters, numbers or . _ : / -.'
  } else if (field.name === 'operator_id' && !text && (region.value === 'eur' || region.value === 'auto')) {
    message = 'Operator ID is required for the selected region.'
  } else if (TEXT_LIMITS[field.name]) {
    const limit = TEXT_LIMITS[field.name]!
    const length = String(text).length
    if ((limit.min !== undefined && length < limit.min) || length > limit.max) {
      message = limit.min
        ? `${limit.label} must contain ${limit.min}-${limit.max} characters.`
        : `${limit.label} must be ${limit.max} characters or fewer.`
    }
  } else if (field.name === 'wifi_password' && String(text).length > 0 && !inRange(String(text).length, 8, LIMITS.wifiPassMax)) {
    message = `Password must be empty or 8-${LIMITS.wifiPassMax} characters.`
  } else if (field.name === 'operator_lat' && !inRange(numeric, -90, 90)) {
    message = 'Latitude must be between -90 and 90.'
  } else if (field.name === 'operator_lon' && !inRange(numeric, -180, 180)) {
    message = 'Longitude must be between -180 and 180.'
  } else if (field.name === 'wifi_channel' && (!Number.isInteger(numeric) || !inRange(numeric, ...LIMITS.wifiChannel))) {
    message = 'WiFi channel must be an integer from 1 to 13.'
  } else if (RATE_FIELDS.has(field.name) && !inRange(numeric, ...LIMITS.rateHz)) {
    message = 'Rate must be between 0 and 5 Hz.'
  } else if (field.name === 'start_delay_ms' && !inRange(numeric, ...LIMITS.startDelayMs)) {
    message = 'Startup delay must be between 0 and 30000 ms.'
  } else if (field.name === 'wifi_power_dbm' && !inRange(numeric, ...LIMITS.wifiPowerDbm)) {
    message = 'WiFi power must be between 2 and 20 dBm.'
  } else if ((field.name === 'ble4_power_dbm' || field.name === 'ble5_power_dbm') && !inRange(numeric, ...LIMITS.blePowerDbm)) {
    message = 'BLE power must be between -27 and 18 dBm.'
  } else if (field.name === 'mavlink_sysid' && !inRange(numeric, ...LIMITS.mavSysid)) {
    message = 'MAVLink SysID must be between 0 and 254.'
  } else if (field.name === 'area_count' && (!Number.isInteger(numeric) || !inRange(numeric, 0, 65535))) {
    message = 'Area count must be an integer from 0 to 65535.'
  } else if (field.name === 'area_radius' && !inRange(numeric, 0, LIMITS.areaRadiusMax)) {
    message = `Area radius must be between 0 and ${LIMITS.areaRadiusMax} m.`
  } else if ((field.name === 'area_ceiling' || field.name === 'area_floor') && !inRange(numeric, LIMITS.areaAltitudeMin, LIMITS.areaAltitudeMax)) {
    message = `Area altitude must be between ${LIMITS.areaAltitudeMin} and ${LIMITS.areaAltitudeMax} m.`
  } else if (field.name === 'baud_rate' && !(BAUD_RATES as readonly number[]).includes(numeric)) {
    message = 'Choose one of the supported UART baud rates.'
  } else if (field.name === 'dronecan_bitrate' && !(CAN_BITRATES as readonly number[]).includes(numeric)) {
    message = 'Choose one of the supported DroneCAN bitrates.'
  } else if (GPIO_FIELDS.has(field.name) && (!Number.isInteger(numeric) || !inRange(numeric, ...LIMITS.gpioGeneric))) {
    message = `GPIO must be an integer from ${LIMITS.gpioGeneric[0]} to ${LIMITS.gpioGeneric[1]}.`
  }

  if (message) errors[field.name] = message
  else Reflect.deleteProperty(errors, field.name)
  return !message
}

const validateCompatibility = () => {
  let valid = true

  for (const field of fieldsFor(props.sections)) valid = validateField(field) && valid

  if (state.tx_pin !== undefined && state.rx_pin !== undefined && state.tx_pin === state.rx_pin) {
    errors.tx_pin = 'TX and RX must use different GPIO pins.'
    errors.rx_pin = 'TX and RX must use different GPIO pins.'
    valid = false
  }

  const canRx = Number(state.dronecan_rx_gpio ?? -1)
  const canTx = Number(state.dronecan_tx_gpio ?? -1)
  if ((canRx < 0) !== (canTx < 0)) {
    errors.dronecan_rx_gpio = 'Configure both DroneCAN pins or disable both.'
    errors.dronecan_tx_gpio = 'Configure both DroneCAN pins or disable both.'
    valid = false
  }

  if (state.mavlink_usb_enable === true && !['auto', 'mavlink'].includes(protocol.value)) {
    errors.mavlink_usb_enable = 'MAVLink USB requires MAVLink or Auto-detect protocol.'
    valid = false
  }

  return valid
}

const { isEspConnected, canConfig, lastError, proxyFetch, configAuthRequired, configAuthenticated } = useEspConnection()
const { confirm: securityConfirm } = useSecurityConfirm()

const loadedSnapshot = ref<Record<string, unknown> | null>(null)
// True once `GET /api/config` succeeded after connect/auth: saving before that
// could overwrite fields the user never saw, so it is blocked.
const configLoaded = ref(false)

// Authorized to write: an app session satisfies the firmware when locked.
const isAuthorized = computed(() =>
  !configAuthRequired.value || configAuthenticated.value
)

const isDisabled = (field: ConfigField) => props.readonly || field.disabled

const buildPayload = () => {
  const payload: Record<string, unknown> = {}
  for (const field of fieldsFor(props.sections)) {
    const value = state[field.name]
    if (value !== undefined && value !== '') payload[field.name] = value
  }
  return props.mapPayload ? props.mapPayload({ ...state }) : payload
}

const isDirty = computed(() => {
  if (!loadedSnapshot.value) return false
  const payload = buildPayload()
  return Object.keys(payload).some(key => JSON.stringify(payload[key]) !== JSON.stringify(loadedSnapshot.value?.[key]))
})

onBeforeRouteLeave(() => {
  if (!isDirty.value || isSaving.value) return true
  return window.confirm('You have unsaved configuration changes. Leave this page and discard them?')
})

const toDeviceConfig = (): DeviceConfig => {
  const raw = props.mapPayload ? props.mapPayload({ ...state }) : { ...state }
  const out = { ...DEFAULTS } as DeviceConfig
  for (const key of Object.keys(DEFAULTS)) {
    const value = (raw as Record<string, unknown>)[key]
    if (value !== undefined && value !== '') (out as unknown as Record<string, unknown>)[key] = value
  }
  // Pages other than Nation/Identity still need the profile selected elsewhere:
  // the schema uses the region to decide which identity fields are required.
  if ((raw as Record<string, unknown>).region === undefined) {
    out.region = region.value === 'auto' ? 'auto' : region.value.toUpperCase() as DeviceConfig['region']
  }
  return out
}

const validateSchema = () => {
  issues.value = []
  if (!props.validateConfig) return
  const all = props.validateConfig(toDeviceConfig())
  issues.value = pageId.value
    ? all.filter(issue => issue.page === pageId.value || (pageId.value === 'hardware' && issue.page === 'fc'))
    : all
  for (const issue of issues.value) {
    if (issue.severity === 'error') errors[issue.field] = issue.message
    else if (errors[issue.field]) Reflect.deleteProperty(errors, issue.field)
  }
}

const setValue = (key: string, value: unknown) => {
  state[key] = value
}

const loadConfig = async () => {
  if (!props.load || !canConfig.value) return
  try {
    const cfg = await proxyFetch<Record<string, unknown>>('api/config', { timeout: 4500 })
    loadedSnapshot.value = JSON.parse(JSON.stringify(cfg))
    configLoaded.value = true
    if (props.applyLoaded) props.applyLoaded(cfg, setValue)
    else {
      for (const field of fieldsFor(props.sections)) {
        if (cfg[field.name] !== undefined) state[field.name] = cfg[field.name]
      }
    }
    validateSchema()
  } catch (error) {
    configLoaded.value = false
    /* Device offline: the connection watcher already flags it. Only warn when
       the device is reachable but refused/errored on the config request. */
    if (isEspConnected.value) {
      const message = lastError.value ?? (error instanceof Error ? error.message : 'The device did not return its configuration.')
      toast.add({
        title: 'Configuration not loaded',
        description: message,
        icon: 'i-lucide-circle-alert',
        color: 'warning'
      })
      notifyWarning('Configuration not loaded', message)
    }
  }
}

onMounted(async () => {
  if (!props.load) {
    validateSchema()
    return
  }
  await loadConfig()
})

// Re-load once the device becomes reachable (page opened while disconnected)
// and again after authentication, so the form always mirrors the device.
watch([canConfig, configAuthenticated], async ([connected, authenticated], previous) => {
  if (!props.load || !connected) return
  const [wasConnected, wasAuthenticated] = previous ?? [false, false]
  if (connected && (!wasConnected || (authenticated && !wasAuthenticated))) {
    await loadConfig()
  }
})

const fileInput = ref<HTMLInputElement | null>(null)

const exportConfig = () => {
  const payload = { ...buildPayload(), exportedAt: new Date().toISOString() }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `omnirid-${heroId.value}.json`
  link.click()
  URL.revokeObjectURL(url)
  toast.add({
    title: 'Configuration exported',
    description: `${heroTitle.value} saved as omnirid-${heroId.value}.json.`,
    icon: 'i-lucide-check',
    color: 'success'
  })
}

const importConfig = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  try {
    const parsed = JSON.parse(await file.text()) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('The selected file does not contain a configuration object.')
    }
    let applied = 0
    for (const field of fieldsFor(props.sections)) {
      if (parsed[field.name] !== undefined) {
        state[field.name] = parsed[field.name]
        applied += 1
      }
    }
    // Bitmask options (and their visible toggles) are not stored under the
    // toggle names, so let the page decode them from a merged payload.
    if (props.applyLoaded) {
      props.applyLoaded({ ...buildPayload(), ...parsed }, setValue)
      if (applied === 0 && parsed.options !== undefined) applied += 1
    }
    if (applied === 0) throw new Error('No matching fields')
    validateCompatibility()
    validateSchema()
    toast.add({
      title: 'Configuration imported',
      description: `Applied ${applied} fields from ${file.name}.`,
      icon: 'i-lucide-check',
      color: 'success'
    })
    notifyInfo('Configuration imported', `Applied ${applied} fields from ${file.name}.`)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The selected file is not a valid configuration.'
    toast.add({
      title: 'Import failed',
      description: message,
      icon: 'i-lucide-circle-alert',
      color: 'error'
    })
    notifyError('Configuration import failed', message)
  }
}

const handleConfigAction = (action: 'save' | 'export') => {
  if (action === 'save') save()
  else exportConfig()
}

onBeforeMount(() => {
  configActions.on(handleConfigAction)
})
onBeforeUnmount(() => {
  configActions.off(handleConfigAction)
})

const save = async () => {
  if (!canConfig.value) return
  if (isSaving.value) return
  if (!configLoaded.value) {
    toast.add({
      title: 'Configuration not loaded',
      description: 'Read the current configuration from the device before saving.',
      icon: 'i-lucide-circle-alert',
      color: 'error'
    })
    notifyError('Configuration not loaded', 'Reload from the device before saving.')
    return
  }
  if (!isAuthorized.value) {
    toast.add({
      title: 'Authentication required',
      description: 'Sign in to the device to change its configuration.',
      icon: 'i-lucide-lock',
      color: 'warning'
    })
    notifyWarning('Authentication required', 'Sign in to the device to change its configuration.')
    return
  }
  const compatible = validateCompatibility()
  validateSchema()
  if (!compatible || issues.value.some(issue => issue.severity === 'error')) {
    toast.add({
      title: 'Check the configuration',
      description: 'Some values are invalid or incompatible with the selected profile.',
      icon: 'i-lucide-circle-alert',
      color: 'error'
    })
    notifyError('Configuration not saved', 'Some values are invalid or incompatible with the selected profile.')
    return
  }

  const payload = buildPayload()
  if (loadedSnapshot.value) {
    const changed: string[] = []
    for (const k of Object.keys(payload)) {
      const a = payload[k]
      const b = loadedSnapshot.value[k]
      if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(k)
    }
    if (changed.length === 0) {
      toast.add({ title: 'No changes', description: 'Configuration is already up to date.', icon: 'i-lucide-info', color: 'neutral' })
      return
    }
    if (payload.lock_level !== undefined && payload.lock_level !== loadedSnapshot.value.lock_level) {
      const newLock = Number(payload.lock_level)
      if (newLock >= 1) {
        const ok = await securityConfirm(`You are about to change lock_level to ${newLock}.\n\nAt lock level 1+ configuration changes require an authenticated app session (password). Lock level 2 is PERMANENT and irreversible.\n\nContinue?`)
        if (!ok) return
      }
    }
  } else if (payload.lock_level !== undefined && Number(payload.lock_level) >= 1) {
    const newLock = Number(payload.lock_level)
    const ok = await securityConfirm(`You are setting lock_level to ${newLock}.\n\nAt lock level 1+ configuration changes require an authenticated app session (password). Lock level 2 is PERMANENT and irreversible.\n\nContinue?`)
    if (!ok) return
  }

  try {
    isSaving.value = true
    const res = await proxyFetch<Record<string, unknown>>('api/config', { method: 'POST', body: payload })
    if (res && res.ok === false) {
      throw new Error(typeof res.error === 'string' ? res.error : 'The device rejected the configuration.')
    }
    toast.add({
      title: `${heroTitle.value} saved`,
      description: 'The device applied and stored the configuration.',
      icon: 'i-lucide-check',
      color: 'success'
    })
    notifyInfo(`${heroTitle.value} saved`, 'The device applied and stored the configuration.')
    if (loadedSnapshot.value) {
      for (const k of Object.keys(payload)) loadedSnapshot.value[k] = payload[k]
    }
  } catch (error: unknown) {
    const err = error as { data?: { message?: string, error?: string }, message?: string }
    const detail = err?.data?.message || err?.data?.error || err?.message || ''
    const rejected = isEspConnected.value && !!detail && !/fetch|network|timeout|abort|reach|connect/i.test(detail)
    const description = !isEspConnected.value
      ? 'The device is not connected. Set the ESP address from the header.'
      : rejected
        ? detail
        : lastError.value ?? 'The device did not accept the configuration.'
    toast.add({
      title: rejected ? 'Configuration rejected' : 'ESP unreachable',
      description,
      icon: 'i-lucide-circle-alert',
      color: 'error'
    })
    notifyError(rejected ? 'Configuration rejected' : 'ESP unreachable', description)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <UDashboardPanel :id="heroId" class="bg-default" :ui="{ root: 'pt-16' }">
    <template #body>
      <div class="mx-auto w-full max-w-[1400px] space-y-6 px-4 pb-16 sm:px-6 lg:px-10">
        <SectionTabs v-if="group" :group="group" class="mb-2" />
        <PageHero
          :title="heroTitle"
          :icon="heroIcon"
          :description="description"
          :status="heroStatus"
          size="sm"
        >
          <template v-if="props.headerActions?.length" #actions>
            <UButton
              v-for="action in props.headerActions"
              :key="action.label"
              :label="action.label"
              :to="action.to"
              color="neutral"
              variant="soft"
              icon="i-lucide-arrow-up-right"
              trailing
            />
          </template>
        </PageHero>

        <slot name="after-hero" />

        <slot name="before-form" />
        <div v-if="$slots.extraTop" class="space-y-6">
          <slot name="extraTop" />
        </div>
        <form class="space-y-5" @submit.prevent="save">
          <ContentSection
            v-for="section in sections"
            :key="section.title"
            :title="section.title"
            :description="section.description"
            heading="md"
          >
            <div class="grid gap-5 md:grid-cols-2">
              <template v-for="field in section.fields" :key="field.name">
                <div v-if="field.type === 'chips'" class="flex flex-wrap items-center gap-1.5">
                  <UBadge
                    v-for="chip in field.options ?? []"
                    :key="chip.label"
                    color="neutral"
                    variant="outline"
                    :label="chip.label"
                  />
                </div>
                <UFormField
                  v-else
                  :label="field.label"
                  :help="field.description"
                  :error="errors[field.name]"
                  :class="field.type === 'textarea' ? 'md:col-span-2' : ''"
                >
                  <USwitch
                    v-if="field.type === 'toggle'"
                    v-model="state[field.name]"
                    :disabled="isDisabled(field)"
                    @update:model-value="validateField(field)"
                  />
                  <USelect
                    v-else-if="field.type === 'select'"
                    v-model="state[field.name]"
                    :items="field.options ?? []"
                    value-key="value"
                    :disabled="isDisabled(field)"
                    class="w-full"
                    @update:model-value="validateField(field)"
                  />
                  <UTextarea
                    v-else-if="field.type === 'textarea'"
                    v-model="state[field.name]"
                    :placeholder="field.placeholder"
                    :rows="4"
                    :maxlength="field.maxlength"
                    :disabled="isDisabled(field)"
                    class="w-full"
                    @blur="validateField(field)"
                  />
                  <UInput
                    v-else-if="field.type === 'number' && field.stepper"
                    v-model="state[field.name]"
                    type="number"
                    :step="field.step ?? 1"
                    :disabled="isDisabled(field)"
                    class="w-full"
                    @blur="validateField(field)"
                  />
                  <UInput
                    v-else
                    v-model="state[field.name]"
                    :type="field.type ?? 'text'"
                    :placeholder="field.placeholder"
                    :maxlength="field.maxlength"
                    :disabled="isDisabled(field)"
                    class="w-full"
                    @blur="validateField(field)"
                  />
                </UFormField>
              </template>
            </div>
          </ContentSection>

          <div
            v-if="savable && !canConfig"
            class="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning"
          >
            <UIcon :name="isEspConnected ? 'i-lucide-usb' : 'i-lucide-wifi-off'" class="size-4 shrink-0" />
            <span v-if="isEspConnected">Configuration is only available over WiFi — you are connected via USB.</span>
            <span v-else>ESP not connected — actions are disabled until the device is reachable.</span>
          </div>

          <div class="space-y-3">
            <UAlert
              v-for="(entry, index) in dangerItems"
              :key="index"
              color="error"
              variant="soft"
              icon="i-lucide-triangle-alert"
              class="rounded-lg"
            >
              <template #title>
                {{ entry.title }}
              </template>
              <template #description>
                <span class="text-[13px] leading-5">{{ entry.description }}</span>
                <NuxtLink
                  v-if="entry.link"
                  :to="entry.link.to"
                  class="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
                >
                  {{ entry.link.label }}
                  <UIcon name="i-lucide-arrow-up-right" class="size-3.5" />
                </NuxtLink>
              </template>
            </UAlert>
          </div>

          <UAlert
            v-if="!configLoaded && canConfig"
            color="warning"
            icon="i-lucide-cloud-off"
            variant="soft"
            class="rounded-lg"
          >
            <template #title>
              Configuration not loaded from the device
            </template>
            <template #description>
              Saving is disabled until the current configuration is read from the ESP32, so you never overwrite values you did not see.
            </template>
          </UAlert>

          <UAlert
            v-if="lockLevel >= 1 && !isAuthorized"
            color="warning"
            icon="i-lucide-lock"
            variant="soft"
            class="rounded-lg"
          >
            <template #title>
              Device protected (lock level {{ lockLevel }})
            </template>
            <template #description>
              Sign in to the device to change its configuration. The password unlocks both the panel and configuration writes.
            </template>
          </UAlert>

          <UAlert
            v-else-if="lockLevel >= 1"
            color="info"
            icon="i-lucide-shield-check"
            variant="soft"
            class="rounded-lg"
          >
            <template #title>
              Device protected (lock level {{ lockLevel }}) — signed in
            </template>
            <template #description>
              Changes are authorized by your app session. The lock level only gates who may write, not a manual signature.
            </template>
          </UAlert>

          <UAlert
            v-if="issues.length"
            color="warning"
            icon="i-lucide-circle-alert"
            variant="soft"
            class="rounded-lg"
          >
            <template #title>
              Configuration issues ({{ issues.length }})
            </template>
            <template #description>
              <ul class="list-inside list-disc space-y-1">
                <li v-for="(issue, index) in issues" :key="index" class="text-[13px] leading-5">
                  {{ issue.message }}
                </li>
              </ul>
            </template>
          </UAlert>

          <div v-if="savable" class="flex flex-wrap items-center justify-end gap-2 border-t border-default pt-4">
            <template v-if="group === 'tx'">
              <UButton
                type="button"
                color="neutral"
                variant="soft"
                icon="i-lucide-rotate-ccw"
                label="Restart device"
                :disabled="!canConfig || !isAuthorized"
                @click="restartDevice"
              />
              <UButton
                type="button"
                color="error"
                variant="soft"
                icon="i-lucide-alert-triangle"
                label="Factory reset"
                :disabled="!canConfig || !isAuthorized"
                @click="isFactoryResetOpen = true"
              />
            </template>
            <UButton
              type="button"
              color="neutral"
              variant="ghost"
              icon="i-lucide-refresh-cw"
              label="Reload"
              :disabled="!canConfig || isSaving"
              title="Discard local edits and read the configuration again from the device"
              @click="loadConfig"
            />
            <UButton
              type="button"
              color="neutral"
              variant="ghost"
              icon="i-lucide-upload"
              label="Import page"
              :disabled="load && !configLoaded"
              title="Import a JSON file exported from this page"
              @click="fileInput?.click()"
            />
            <UButton
              type="button"
              color="neutral"
              variant="ghost"
              icon="i-lucide-download"
              label="Export page"
              :disabled="load && !configLoaded"
              title="Export only the fields shown on this page"
              @click="exportConfig"
            />
            <span v-if="isDirty" class="mr-auto text-xs font-medium text-warning">
              Unsaved changes
            </span>
            <UButton
              type="submit"
              color="primary"
              icon="i-lucide-save"
              label="Save configuration"
              :loading="isSaving"
              :disabled="!canConfig || !configLoaded || !isAuthorized"
            />
            <input
              ref="fileInput"
              type="file"
              accept="application/json,.json"
              class="hidden"
              aria-label="Import configuration file"
              @change="importConfig"
            >
          </div>
        </form>

        <div v-if="$slots.extra" class="space-y-6">
          <slot name="extra" />
        </div>

        <UModal v-model:open="isFactoryResetOpen" title="Factory reset">
          <template #body>
            <p v-if="!isAuthorized" class="text-sm text-warning">
              Sign in to the device before resetting it.
            </p>
            <p class="text-sm text-muted">
              This erases the device configuration and restores factory defaults. The action cannot be undone.
            </p>
          </template>
          <template #footer>
            <div class="flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                label="Cancel"
                @click="isFactoryResetOpen = false"
              />
              <UButton
                color="error"
                size="sm"
                icon="i-lucide-alert-triangle"
                label="Reset device"
                :disabled="!isAuthorized"
                @click="performFactoryReset"
              />
            </div>
          </template>
        </UModal>
      </div>
    </template>
  </UDashboardPanel>
</template>
