import { createSharedComposable } from '@vueuse/core'
import { ref } from 'vue'

/**
 * Session-only gate for third-party network services that receive coordinates,
 * device identifiers or the browser's IP address.
 *
 * GDPR / privacy by design: nothing is sent to third-party services until the
 * user explicitly enables it, and the choice is deliberately NOT persisted to
 * localStorage/sessionStorage. Reloading the app always returns to the
 * privacy-preserving default.
 */
const _useExternalData = () => {
  const externalDataEnabled = ref(false)

  const enableExternalData = () => {
    externalDataEnabled.value = true
  }

  const disableExternalData = () => {
    externalDataEnabled.value = false
  }

  /** Remove every app-owned key from browser storage (Art. 17 erasure helper). */
  const clearLocalData = () => {
    if (!import.meta.client) return 0
    let removed = 0
    try {
      const keys: string[] = []
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && (key.startsWith('omnirid:') || key.startsWith('omnirid-'))) keys.push(key)
      }
      for (const key of keys) {
        localStorage.removeItem(key)
        removed++
      }
    } catch {
      // storage unavailable
    }
    externalDataEnabled.value = false
    return removed
  }

  return {
    externalDataEnabled,
    enableExternalData,
    disableExternalData,
    clearLocalData
  }
}

export const useExternalData = createSharedComposable(_useExternalData)
