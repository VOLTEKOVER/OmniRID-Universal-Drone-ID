import { useEspConnection } from '~/composables/useEspConnection'

const CONFIG_PROTECTED = ['/tx', '/rx', '/firmware', '/presets', '/console', '/logging']

export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return
  const { isEspConnected, configAuthRequired, configAuthenticated, configAuthChecked, checkConfigAuth } = useEspConnection()

  const path = to.path
  if (path === '/' || path === '/dashboard' || path.startsWith('/guide')) {
    return
  }

  const isProtected = CONFIG_PROTECTED.some(p => path === p || path.startsWith(`${p}/`))
  if (!isProtected) return

  if (!isEspConnected.value) return

  // The auth probe runs after the device becomes reachable. If the user
  // navigates before that happens, resolve it now instead of letting the
  // route through with an unknown auth state.
  if (!configAuthChecked.value) {
    try {
      await checkConfigAuth()
    } catch {
      return
    }
  }

  if (configAuthRequired.value && !configAuthenticated.value) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('omnirid:config-auth-required'))
    }
    return abortNavigation()
  }
})
