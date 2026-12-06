import { createSharedComposable } from '@vueuse/core'

const SETTINGS_KEY = 'omnirid:app-settings'

export type VirtualConnection = 'wifi' | 'usb' | 'off'

export type AppSettings = {
  virtualConnection: VirtualConnection
  virtualNearbyDrones: boolean
  defaultCity: string
  expertMode: boolean
  reopenLastTab: boolean
  uiScale: number
  language: string
}

export const defaults: AppSettings = {
  virtualConnection: 'off',
  virtualNearbyDrones: true,
  defaultCity: '',
  expertMode: false,
  reopenLastTab: false,
  uiScale: 100,
  language: 'en'
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Accept only known keys and valid value types from persistent storage. */
function sanitize(saved: Partial<AppSettings> | null): AppSettings {
  const next = { ...defaults }
  if (!saved || typeof saved !== 'object') return next
  if (saved.virtualConnection === 'wifi' || saved.virtualConnection === 'usb' || saved.virtualConnection === 'off') {
    next.virtualConnection = saved.virtualConnection
  }
  if (typeof saved.virtualNearbyDrones === 'boolean') next.virtualNearbyDrones = saved.virtualNearbyDrones
  if (typeof saved.expertMode === 'boolean') next.expertMode = saved.expertMode
  if (typeof saved.reopenLastTab === 'boolean') next.reopenLastTab = saved.reopenLastTab
  if (typeof saved.defaultCity === 'string') next.defaultCity = saved.defaultCity.slice(0, 80)
  if (typeof saved.uiScale === 'number' && Number.isFinite(saved.uiScale)) next.uiScale = clamp(Math.round(saved.uiScale), 50, 150)
  // The UI ships in English only; keep <html lang> truthful even if an old
  // profile selected another language.
  next.language = 'en'
  return next
}

const _useAppSettings = () => {
  const settings = useState<AppSettings>('app-settings', () => ({ ...defaults }))
  const loaded = useState<boolean>('app-settings-loaded', () => false)

  const applySideEffects = () => {
    if (!import.meta.client) return
    document.documentElement.style.fontSize = `${settings.value.uiScale}%`
    document.documentElement.lang = settings.value.language
  }

  watch(settings, (value) => {
    if (import.meta.client && loaded.value) {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(value))
      } catch {
        // ignore storage errors (private mode/quota)
      }
    }
    applySideEffects()
  }, { deep: true })

  if (import.meta.client && !loaded.value) {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY)
      if (raw) {
        const saved = JSON.parse(raw) as Partial<AppSettings> & { enableDarkTheme?: boolean }
        delete saved.enableDarkTheme
        settings.value = sanitize(saved)
      }
    } catch {
      /* Ignore corrupt or unavailable storage and fall back to defaults. */
    }
    loaded.value = true
    applySideEffects()
  }

  return { settings, loaded }
}

export const useAppSettings = createSharedComposable(_useAppSettings)
