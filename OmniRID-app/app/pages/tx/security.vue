<script setup lang="ts">
import type { ConfigSection, ConfigDanger } from '~/components/device/ConfigPage.vue'
import { LOCK_LEVELS, OPTIONS, hasFlag, setFlag, validateConfig as validateDeviceConfig, detectChip } from '~/config/device'
import type { DeviceConfig, Issue } from '~/config/device'
import { useDeviceProfile } from '~/composables/useDeviceProfile'
import ContentSection from '~/components/ContentSection.vue'
import { useSecurityConfirm } from '~/composables/useSecurityConfirm'

const { target } = useDeviceProfile()
const { proxyFetch, canConfig } = useEspConnection()
const toast = useToast()
const lockLevelState = useState<number>('omnirid-device-lock-level', () => 0)
const loadedOptions = ref(0)
const { confirm: securityConfirm } = useSecurityConfirm()

const lockOptions = LOCK_LEVELS.map(l => ({ label: l.label, value: String(l.value) }))
const keyOptions = [1, 2, 3, 4, 5].map(i => ({
  name: `public_key_${i}`, label: `Public key ${i}`, type: 'textarea' as const, value: '',
  placeholder: 'PUBLIC_KEYV1:<base64>, PEM public key, or raw base64 (max 256 chars)',
  description: `Ed25519 public key ${i} used to verify X-Signature on config, command and OTA requests.`
}))

const sections = computed<ConfigSection[]>(() => [{
  title: 'Device security',
  description: 'Lock level and the public keys authorised to sign commands.',
  fields: [
    {
      name: 'lock_level', label: 'Lock Level', type: 'select', value: '0', options: lockOptions,
      description: '0 — Normal: no restrictions. 1 — Locked: config, reset and command writes require an app password session (X-App-Token) or an Ed25519 X-Signature; OTA requires X-Signature only. 2 — eFuse permanent: same restrictions, burns one-time programmable fuses, cannot be undone, and blocks OTA (403). Set at least one public key before enabling lock levels 1 or 2.'
    },
    ...keyOptions
  ]
}, {
  title: 'Broadcast authentication (Ed25519)',
  description: 'Private key used to sign the UAS ID in the Authentication messages. The firmware never reads it back, so re-enter it only when you want to change it.',
  fields: [
    {
      name: 'opt_ed25519_auth', label: 'Ed25519 auth on transmitted IDs', type: 'toggle', value: false,
      description: 'Sign the transmitted identity with the Ed25519 private key below.'
    },
    {
      name: 'auth_private_key', label: 'Ed25519 private key (PEM)', type: 'textarea', value: '',
      placeholder: '-----BEGIN PRIVATE KEY-----', maxlength: 512,
      description: 'PKCS#8 PEM Ed25519 private key (max 512 chars, stored in NVS). Leave empty to keep the key currently stored on the device.'
    }
  ]
}])

const hasPublicKey = (state: Record<string, unknown>) =>
  [1, 2, 3, 4, 5].some(i => String(state[`public_key_${i}`] ?? '').trim().length > 0)

const danger = (state: Record<string, unknown>): ConfigDanger[] => {
  const lock = Number(state.lock_level ?? 0)
  const keys = hasPublicKey(state)
  const out: ConfigDanger[] = []
  if (lock >= 1 && !keys)
    out.push({
      title: 'Lock needs a public key',
      description: 'Set at least one public key before enabling lock levels 1 or 2 so Ed25519 signatures (including OTA at level 1) remain available.',
      link: { label: 'Security guide', to: '/guide#security' }
    })
  if (lock === 2)
    out.push({
      title: 'Lock level 2 is permanent',
      description: 'Burns the one-time programmable eFuses to enforce the lock. This cannot be undone and may brick the device if keys are lost.',
      link: { label: 'Security guide', to: '/guide#security' }
    })
  return out
}

const mapPayload = (state: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {
    lock_level: Number(state.lock_level ?? 0),
    options: setFlag(loadedOptions.value, OPTIONS.ed25519Auth, !!state.opt_ed25519_auth)
  }
  for (let i = 1; i <= 5; i++) out[`public_key_${i}`] = String(state[`public_key_${i}`] ?? '')
  const authKey = String(state.auth_private_key ?? '')
  if (authKey.trim()) out.auth_private_key = authKey
  return out
}

const applyLoaded = (cfg: Record<string, unknown>, set: (key: string, value: unknown) => void) => {
  const lock = Number(cfg.lock_level ?? 0)
  set('lock_level', String(lock))
  lockLevelState.value = Number.isFinite(lock) ? lock : 0
  const options = Number(cfg.options ?? 0)
  loadedOptions.value = options
  set('opt_ed25519_auth', hasFlag(options, OPTIONS.ed25519Auth))
  for (let i = 1; i <= 5; i++) set(`public_key_${i}`, String(cfg[`public_key_${i}`] ?? ''))
  set('auth_private_key', '')
}

const validate = (cfg: DeviceConfig): Issue[] => validateDeviceConfig(cfg, { chip: detectChip(target.value) })

const appAuthState = reactive({
  passwordSet: false,
  currentPassword: '',
  newPassword: '',
  confirmPassword: ''
})

const appAuthLoading = ref(false)
const appAuthError = ref('')

const loadAppAuthStatus = async () => {
  if (!canConfig.value) return
  try {
    const res = await proxyFetch<Record<string, unknown>>('api/app/auth/status', { timeout: 4000 })
    appAuthState.passwordSet = res?.passwordSet === true || res?.required === true || res?.enabled === true
    appAuthError.value = ''
  } catch {
    appAuthState.passwordSet = false
  }
}

onMounted(() => {
  loadAppAuthStatus()
})

watch(canConfig, (v) => {
  if (v) loadAppAuthStatus()
  else {
    appAuthState.passwordSet = false
    appAuthState.currentPassword = ''
    appAuthState.newPassword = ''
    appAuthState.confirmPassword = ''
  }
})

const canSaveAppAuth = computed(() => {
  if (appAuthLoading.value) return false
  if (!canConfig.value) return false
  if (!appAuthState.newPassword || String(appAuthState.newPassword).length === 0) return false
  if (appAuthState.newPassword !== appAuthState.confirmPassword) return false
  if (appAuthState.passwordSet && (!appAuthState.currentPassword || String(appAuthState.currentPassword).trim().length === 0)) return false
  return true
})

const saveAppAuth = async () => {
  if (!canSaveAppAuth.value) return
  const ok = await securityConfirm('You are about to change the app connection password.\n\nThis protects access to the ESP configuration from this app. Make sure you remember the new password.\n\nContinue?')
  if (!ok) return
  appAuthLoading.value = true
  appAuthError.value = ''
  try {
    const body: Record<string, unknown> = {
      newPassword: appAuthState.newPassword
    }
    if (appAuthState.passwordSet) {
      body.currentPassword = appAuthState.currentPassword
    }
    const res = await proxyFetch<Record<string, unknown>>('api/app/auth/set', {
      method: 'POST',
      body
    })
    if (res?.ok === false) {
      appAuthError.value = (res?.error as string) || 'Unable to set the password'
      toast.add({ title: 'Error', description: appAuthError.value, color: 'error', icon: 'i-lucide-circle-alert' })
      return
    }
    toast.add({ title: 'Password updated', description: 'The configuration access password has been saved.', color: 'success', icon: 'i-lucide-check' })
    appAuthState.currentPassword = ''
    appAuthState.newPassword = ''
    appAuthState.confirmPassword = ''
    await loadAppAuthStatus()
  } catch (e: unknown) {
    const err = e as { data?: { error?: string }, message?: string }
    appAuthError.value = err?.data?.error || err?.message || 'Error while saving'
    toast.add({ title: 'Error', description: appAuthError.value, color: 'error', icon: 'i-lucide-circle-alert' })
  } finally {
    appAuthLoading.value = false
  }
}
</script>

<template>
  <DeviceConfigPage
    group="tx"
    description="Protect access to device configuration and authorise signed commands with public keys."
    :sections="sections"
    :load="true"
    :validate-config="validate"
    :map-payload="mapPayload"
    :apply-loaded="applyLoaded"
    :danger="danger"
  >
    <template #extraTop>
      <UAlert
        v-if="lockLevelState >= 1"
        color="warning"
        icon="i-lucide-shield-alert"
        variant="soft"
        title="Device locked"
      >
        <template #description>
          Lock level {{ lockLevelState }} requires an app password session (X-App-Token) or an Ed25519 X-Signature for config/commands. OTA requires X-Signature; level 2 blocks OTA.
        </template>
      </UAlert>
    </template>
    <template #before-form>
      <ContentSection
        title="Device lock status"
        description="Current lock level from the device."
        heading="md"
      >
        <div class="flex items-center gap-3">
          <UBadge :color="lockLevelState >= 2 ? 'error' : lockLevelState >= 1 ? 'warning' : 'success'" variant="subtle">
            Lock level {{ lockLevelState }}
          </UBadge>
          <span class="text-sm text-muted">0=Normal, 1=App session or X-Signature, 2=eFuse permanent (no OTA)</span>
        </div>
      </ContentSection>

      <ContentSection
        title="App Connection Password"
        description="This password is used only to protect access to the ESP configuration from the app/web. It does not block viewing Remote ID data on the Dashboard."
        heading="md"
      >
        <div class="space-y-4">
          <UAlert
            color="warning"
            variant="subtle"
            icon="i-lucide-alert-triangle"
            title="Important"
            :description="appAuthState.passwordSet ? 'To change this password you must know the current password. If you lose it, you will need to format the ESP TX.' : 'If you lose this password, you will need to format the ESP TX.'"
          />

          <div class="grid gap-4 md:grid-cols-2">
            <UFormField
              v-if="appAuthState.passwordSet"
              label="Current password"
              required
            >
              <UInput
                v-model="appAuthState.currentPassword"
                type="password"
                autocomplete="off"
                class="w-full"
              />
            </UFormField>

            <UFormField
              label="New password"
              required
              :class="appAuthState.passwordSet ? '' : 'md:col-span-2'"
            >
              <UInput
                v-model="appAuthState.newPassword"
                type="password"
                autocomplete="off"
                class="w-full"
              />
            </UFormField>

            <UFormField
              label="Confirm new password"
              required
              :class="appAuthState.passwordSet ? '' : 'md:col-span-2'"
            >
              <UInput
                v-model="appAuthState.confirmPassword"
                type="password"
                autocomplete="off"
                class="w-full"
              />
            </UFormField>
          </div>

          <UAlert
            v-if="appAuthState.newPassword && appAuthState.confirmPassword && appAuthState.newPassword !== appAuthState.confirmPassword"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            title="Passwords do not match"
          />

          <UAlert
            v-if="appAuthError"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            :title="appAuthError"
          />

          <div class="flex justify-end">
            <UButton
              color="primary"
              icon="i-lucide-save"
              label="Save app connection password"
              :loading="appAuthLoading"
              :disabled="!canSaveAppAuth"
              @click="saveAppAuth"
            />
          </div>
        </div>
      </ContentSection>
    </template>
  </DeviceConfigPage>
</template>
