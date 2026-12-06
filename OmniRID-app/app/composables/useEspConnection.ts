import { createSharedComposable } from '@vueuse/core'
import { espDefaultIp } from '~/config/app'
import { DEFAULTS, TX_MODES } from '~/config/device'
import { useAppSettings } from '~/composables/useAppSettings'

const ESP_IP_KEY = 'omnirid:esp-ip'
const APP_AUTH_TOKEN_KEY = 'omnirid:app-auth-token'

export type EspTransport = 'wifi' | 'usb' | 'none'

type ProxyOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  headers?: Record<string, string>
  timeout?: number
}

type PendingConfigRequest = {
  path: string
  options: ProxyOptions
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
}

const virtualCapabilities = () => ({
  fw_version: '0.1.0-sim',
  inputs: ['AUTO', 'NMEA', 'MSP', 'MAVLink', 'DroneCAN'],
  tx_modes: ['WIFI_BCN', 'WIFI_NAN', 'BLE4', 'BLE5'],
  options: ['FORCE_ARM_OK', 'DONT_SAVE_BASIC_ID', 'PRINT_RID_MAVLINK', 'DEMO_MODE', 'KALMAN_FILTER', 'AUTH_ED25519', 'MAVLINK_ARM_STATUS', 'MAVLINK_OP_LOC_LOOP', 'IDENTITY_READY_GATE'],
  regions: ['AUTO', 'EUR', 'FAA', 'JPN', 'SGP', 'KOR', 'CHN', 'CAN', 'AUS', 'BRA', 'NZL'],
  standards: ['ASTM F3411-22a', 'China GB 42590', 'FRDID'],
  has_encoder: { 'ASTM F3411-22a': true, 'China GB 42590': false, 'FRDID': false },
  virtual: true
})

const virtualConfig = () => ({
  ...DEFAULTS,
  region: 'EUR',
  tx_modes: TX_MODES.wifiBeacon | TX_MODES.ble4,
  uas_id: 'DEMO3ABC',
  ua_type: 1,
  operator_id: 'OP-DEMO',
  wifi_bcn_rate_hz: 1,
  ble4_rate_hz: 1,
  wifi_ssid: 'ESP-RID'
})

let simEpoch = 0

const simOwnState = { lat: 41.9028, lon: 12.4964, vx: 0.00001, vy: 0.000007 }

const virtualTelemetry = (): Record<string, unknown> => {
  const now = Date.now()
  if (!simEpoch) simEpoch = now
  const t = (now - simEpoch) / 1000
  simOwnState.lat += simOwnState.vx
  simOwnState.lon += simOwnState.vy
  if (simOwnState.lat > 41.9045 || simOwnState.lat < 41.901) simOwnState.vx *= -1
  if (simOwnState.lon > 12.498 || simOwnState.lon < 12.4945) simOwnState.vy *= -1
  simOwnState.vx = Math.max(-0.000012, Math.min(0.000012, simOwnState.vx + (Math.random() - 0.5) * 0.0000004))
  simOwnState.vy = Math.max(-0.000012, Math.min(0.000012, simOwnState.vy + (Math.random() - 0.5) * 0.0000004))
  const lat = simOwnState.lat
  const lon = simOwnState.lon
  const durationSec = Math.floor(t)
  const duration = `${String(Math.floor(durationSec / 60)).padStart(2, '0')}:${String(durationSec % 60).padStart(2, '0')}`
  const totalDistance = (durationSec * 2).toFixed(0)
  const maxHeight = (80 + 15).toFixed(0)
  const maxSpeed = (9).toFixed(0)
  const speed = Math.sqrt(simOwnState.vx * simOwnState.vx + simOwnState.vy * simOwnState.vy) * 111000
  const heading = Math.round(((Math.atan2(simOwnState.vy, simOwnState.vx) * 180 / Math.PI) % 360 + 360) % 360)
  return {
    fw_version: '0.1.0-sim',
    protocol: 1,
    gps_valid: true,
    lat,
    lon,
    standard: 'ASTM F3411-22a',
    standard_fallback: false,
    alt: 80 + Math.sin(t / 6) * 15,
    speed,
    heading,
    satellites: 14,
    fix_type: 3,
    tx_total: Math.floor(t * 2),
    tx_wifi_bcn: Math.floor(t * 2),
    tx_wifi_nan: 0,
    tx_ble4: Math.floor(t),
    tx_ble5: 0,
    takeoff_captured: true,
    takeoff_lat: 41.9028,
    takeoff_lon: 12.4964,
    takeoff_alt: 30,
    uptime_ms: Math.floor(t * 1000),
    detection_detail: 'DJI Mavic 3 Classic',
    aircraft_manufacturer: 'DJI',
    aircraft_model_name: 'Mavic 3 Classic',
    serial_number: '1581F67PB229G0010A8F',
    sn: '1581F67PB229G0010A8F',
    uas_operator_id: '—',
    operator_id: '—',
    label_and_display_color: '—',
    first_seen: '7 Apr, 2026, 11:33:17',
    last_seen: '7 Apr, 2026, 11:48:30',
    detected_at: 'Tuesday April 7, 2026 at 11:33',
    detected_time: 'Tuesday April 7, 2026 at 11:33',
    duration,
    flight_duration: duration,
    total_distance: `${totalDistance} m`,
    distance_total: `${totalDistance} m`,
    max_height_ato: `${maxHeight} m`,
    height_ato: `${maxHeight} m`,
    max_height: `${maxHeight} m`,
    max_speed: `${maxSpeed} m/s`,
    max_ua_operator_distance: '5 m',
    max_ua_operator_dist: '5 m',
    ua_operator_distance: '5 m',
    max_ua_sensor_distance: '9.72 km',
    max_ua_sensor_dist: '9.72 km',
    ua_sensor_distance: '9.72 km',
    transmission_technology: 'Wi-Fi Beacon',
    tech: 'Wi-Fi Beacon',
    information_source: '1596F27A7982C4E02992 (RID Receiver)',
    sources: ['1596F27A7982C4E02992 (RID Receiver)', '1596F276A9DEA5C15A15 (RID Receiver)']
  }
}

const _useEspConnection = () => {
  const { settings } = useAppSettings()
  const espIp = useState<string>('esp-ip', () => espDefaultIp)
  const isEspConnected = ref(false)
  const isChecking = ref(false)
  const lastError = ref<string | null>(null)
  const deviceInfo = ref<Record<string, unknown> | null>(null)

  const configAuthRequired = useState<boolean>('omnirid-config-auth-required', () => false)
  const configAuthenticated = useState<boolean>('omnirid-config-authenticated', () => false)
  const configAuthError = useState<string>('omnirid-config-auth-error', () => '')
  const configAuthChecked = useState<boolean>('omnirid-config-auth-checked', () => false)
  const configAuthConnKey = useState<string>('omnirid-config-auth-conn-key', () => '')
  const pendingConfigRequest = useState<PendingConfigRequest | null>('omnirid-config-auth-pending', () => null)
  const appAuthToken = useState<string>('omnirid-app-auth-token', () => '')

  const isSimulated = computed(() => settings.value.virtualConnection === 'wifi' || settings.value.virtualConnection === 'usb')

  const transport = computed<EspTransport>(() => {
    if (!isEspConnected.value) return 'none'
    return settings.value.virtualConnection === 'usb' ? 'usb' : 'wifi'
  })
  const isWifiTransport = computed(() => transport.value === 'wifi')
  const isUsbTransport = computed(() => transport.value === 'usb')

  const canTelemetry = computed(() => transport.value !== 'none')
  const canConfig = computed(() => isWifiTransport.value)
  const canOta = computed(() => isWifiTransport.value)
  const canFlashUsb = computed(() => isUsbTransport.value)

  const getConnKey = () => {
    const addr = espIp.value?.trim()
    if (!addr) return 'none'
    return addr.replace(/\/$/, '').toLowerCase()
  }

  const isConfigWriteTarget = (path: string) => {
    const p = path.replace(/^\//, '')
    if (!p) return false
    if (p.startsWith('api/app/auth')) return false
    if (p === 'api/status' || p.startsWith('api/status?')) return false
    if (p === 'api/capabilities' || p.startsWith('api/capabilities?')) return false
    if (p === 'api/logs' || p.startsWith('api/logs?')) return false
    if (p.startsWith('api/telemetry') || p.startsWith('api/rx/') || p.startsWith('api/detections')) return false
    return true
  }

  const rejectPendingConfigRequest = (reason: string) => {
    const pending = pendingConfigRequest.value
    pendingConfigRequest.value = null
    if (pending) pending.reject(new Error(reason))
  }

  const requestConfigAuthModal = <T = unknown>(path: string, options: ProxyOptions) => {
    // A second protected write while the modal is open would otherwise drop
    // the first promise forever. Reject the older one explicitly.
    rejectPendingConfigRequest('Superseded by a newer request')
    return new Promise<T>((resolve, reject) => {
      pendingConfigRequest.value = {
        path,
        options,
        resolve: resolve as (value: unknown) => void,
        reject
      }
      if (import.meta.client) {
        window.dispatchEvent(new CustomEvent('omnirid:config-auth-required'))
      }
    })
  }

  const cancelConfigAuth = () => {
    // Dismiss the modal for this session. The firmware still enforces auth:
    // the next write will be rejected with 401 and reopen the prompt.
    configAuthRequired.value = false
    configAuthError.value = ''
    rejectPendingConfigRequest('Authentication cancelled')
  }

  const tokenStorageKey = (key: string) => `${APP_AUTH_TOKEN_KEY}:${key}`

  const loadStoredToken = (key: string) => {
    if (!import.meta.client) return ''
    try {
      return window.localStorage.getItem(tokenStorageKey(key)) || ''
    } catch {
      return ''
    }
  }

  const storeToken = (key: string, token: string) => {
    appAuthToken.value = token
    if (!import.meta.client) return
    try {
      if (token) window.localStorage.setItem(tokenStorageKey(key), token)
      else window.localStorage.removeItem(tokenStorageKey(key))
    } catch {
      // ignore storage errors (private mode/quota)
    }
  }

  const checkConfigAuth = async () => {
    if (isSimulated.value) {
      try {
        const res = await proxyFetch<Record<string, unknown>>('api/app/auth/status', { timeout: 2000 })
        const required = res?.required === true || res?.enabled === true || res?.passwordSet === true || res?.authRequired === true
        configAuthRequired.value = !!required
        configAuthenticated.value = res?.authenticated === true
        configAuthError.value = ''
      } catch {
        configAuthRequired.value = false
        configAuthenticated.value = false
      }
      configAuthChecked.value = true
      configAuthConnKey.value = getConnKey()
      return
    }
    if (!isEspConnected.value || !espIp.value?.trim()) {
      configAuthRequired.value = false
      configAuthenticated.value = false
      configAuthChecked.value = true
      configAuthConnKey.value = getConnKey()
      return
    }
    const key = getConnKey()
    if (configAuthConnKey.value && configAuthConnKey.value !== key) {
      configAuthenticated.value = false
      configAuthRequired.value = false
      configAuthChecked.value = false
      appAuthToken.value = ''
    }
    configAuthConnKey.value = key
    // Restore a session token issued for this device earlier.
    if (!appAuthToken.value) {
      const stored = loadStoredToken(key)
      if (stored) appAuthToken.value = stored
    }
    try {
      const headers: Record<string, string> = { 'x-esp-ip': espIp.value }
      if (appAuthToken.value) headers['X-App-Token'] = appAuthToken.value
      const res = await $fetch<Record<string, unknown>>('/api/esp/api/app/auth/status', {
        method: 'GET',
        headers,
        timeout: 4500
      })
      const required = res?.required === true || res?.enabled === true || res?.passwordSet === true || res?.authRequired === true
      configAuthRequired.value = !!required
      configAuthenticated.value = res?.authenticated === true
      if (!configAuthenticated.value && appAuthToken.value) {
        // Stored token was rejected/expired: drop it.
        storeToken(key, '')
      }
      configAuthError.value = ''
    } catch {
      // The device did not answer the auth probe: never treat this as
      // "authenticated". Writes remain governed by the firmware (and may be
      // rejected) until a session is established.
      configAuthRequired.value = false
      configAuthenticated.value = false
      configAuthError.value = ''
    }
    configAuthChecked.value = true
  }

  const submitConfigAuth = async (password: string) => {
    configAuthError.value = ''
    const pwd = (password || '').trim()
    if (!pwd) {
      configAuthError.value = 'Password required'
      throw new Error('Password required')
    }
    if (isSimulated.value) {
      configAuthenticated.value = true
      configAuthRequired.value = false
      configAuthError.value = ''
      const pending = pendingConfigRequest.value
      if (pending) {
        pendingConfigRequest.value = null
        try {
          const out = await proxyFetch(pending.path, pending.options)
          pending.resolve(out)
          return out
        } catch (e) {
          pending.reject(e)
          throw e
        }
      }
      return { ok: true }
    }
    try {
      const res = await $fetch<Record<string, unknown>>('/api/esp/api/app/auth', {
        method: 'POST',
        headers: { 'x-esp-ip': espIp.value, 'content-type': 'application/json' },
        body: { password: pwd },
        timeout: 6000
      })
      if (res?.ok === false || res?.authenticated === false) {
        configAuthError.value = (res?.error as string) || 'Incorrect password'
        throw new Error(configAuthError.value)
      }
      const token = typeof res?.token === 'string' ? res.token : ''
      if (token) storeToken(getConnKey(), token)
      configAuthenticated.value = true
      if (res?.required !== false) configAuthRequired.value = true
      configAuthError.value = ''
      const pending = pendingConfigRequest.value
      if (pending) {
        pendingConfigRequest.value = null
        try {
          const out = await proxyFetch(pending.path, pending.options)
          pending.resolve(out)
          return out
        } catch (e) {
          pending.reject(e)
          throw e
        }
      }
      return res
    } catch (e: unknown) {
      if (!configAuthError.value) {
        const err = e as { data?: { error?: string }, message?: string }
        configAuthError.value = err?.data?.error || err?.message || 'Authentication failed'
      }
      throw e
    }
  }

  const proxyFetch = async <T = unknown>(path: string, options: ProxyOptions = {}): Promise<T> => {
    if (isSimulated.value) {
      const method = (options.method ?? 'GET').toUpperCase()
      if (path === 'api/capabilities') return virtualCapabilities() as T
      if (path === 'api/config') {
        if (method === 'POST') return { saved: true } as T
        return { ...virtualConfig() } as T
      }
      if (path === 'api/status') return virtualTelemetry() as T
      if (path === 'api/memory') return { heap: null, flash: { available: false }, sd: { available: false }, simulated: true } as T
      if (path === 'api/app/auth/status') return { required: false, authenticated: true, passwordSet: false, virtual: true } as T
      if (path === 'api/app/auth/set') return { ok: true, virtual: true } as T
      return { ok: true, virtual: true } as T
    }

    const method = (options.method ?? 'GET').toUpperCase()
    const isWrite = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE'

    if (isWrite && isEspConnected.value && configAuthChecked.value && configAuthRequired.value && !configAuthenticated.value && isConfigWriteTarget(path)) {
      return requestConfigAuthModal(path, options)
    }

    const headers: Record<string, string> = { 'x-esp-ip': espIp.value, ...options.headers }
    // Attach the app session token (if any): the firmware authorises config
    // writes with it, so a logged-in user does not need an Ed25519 signature.
    if (appAuthToken.value && !headers['X-App-Token'] && !headers['x-app-token']) {
      headers['X-App-Token'] = appAuthToken.value
    }
    const body = options.body !== undefined ? JSON.stringify(options.body) : undefined
    if (body !== undefined) headers['content-type'] = 'application/json'

    try {
      return await $fetch(`/api/esp/${path}`, {
        method: options.method ?? 'GET',
        headers,
        body,
        timeout: options.timeout ?? 6000
      }) as Promise<T>
    } catch (e: unknown) {
      const err = e as { statusCode?: number, status?: number, response?: { status?: number }, data?: { message?: string, error?: string }, message?: string }
      const status = err?.statusCode || err?.status || err?.response?.status
      const msg = err?.data?.message || err?.data?.error || err?.message || ''
      if (isWrite && isEspConnected.value && (status === 401 || /app.*auth|password|unauthorized/i.test(String(msg)))) {
        configAuthRequired.value = true
        configAuthenticated.value = false
        if (!configAuthChecked.value) configAuthChecked.value = true
        return requestConfigAuthModal<T>(path, options)
      }
      throw e
    }
  }

  const refresh = async () => {
    isChecking.value = true
    lastError.value = null
    try {
      if (isSimulated.value) {
        isEspConnected.value = true
        deviceInfo.value = virtualCapabilities()
        useState<number>('omnirid-device-lock-level').value = 0
        await checkConfigAuth()
        return
      }
      const data = await proxyFetch<unknown>('api/capabilities', { timeout: 4500 })
      isEspConnected.value = true
      const info = typeof data === 'object' && data !== null ? data as Record<string, unknown> : null
      deviceInfo.value = info
      if (info && typeof info.lock_level === 'number') {
        useState<number>('omnirid-device-lock-level').value = info.lock_level
      } else if (info && typeof info.lockLevel === 'number') {
        useState<number>('omnirid-device-lock-level').value = info.lockLevel
      } else {
        try {
          const cfg = await proxyFetch<Record<string, unknown>>('api/config', { timeout: 3000 }).catch(() => null)
          if (cfg && typeof cfg.lock_level === 'number') {
            useState<number>('omnirid-device-lock-level').value = cfg.lock_level as number
          } else if (cfg && typeof cfg.lockLevel === 'number') {
            useState<number>('omnirid-device-lock-level').value = cfg.lockLevel as number
          } else {
            useState<number>('omnirid-device-lock-level').value = 0
          }
        } catch {
          useState<number>('omnirid-device-lock-level').value = 0
        }
      }
      await checkConfigAuth()
    } catch (error) {
      isEspConnected.value = false
      deviceInfo.value = null
      lastError.value = error instanceof Error ? error.message : 'ESP unreachable'
      configAuthRequired.value = false
      configAuthenticated.value = false
      configAuthChecked.value = true
      configAuthConnKey.value = getConnKey()
      useState<number>('omnirid-device-lock-level').value = 0
    } finally {
      isChecking.value = false
    }
  }

  const logout = () => {
    storeToken(getConnKey(), '')
    appAuthToken.value = ''
    configAuthenticated.value = false
    configAuthError.value = ''
    rejectPendingConfigRequest('Signed out')
  }

  const connect = async (address: string) => {
    rejectPendingConfigRequest('Device connection changed')
    const next = address.trim()
    espIp.value = next
    if (import.meta.client) {
      try {
        localStorage.setItem(ESP_IP_KEY, next)
      } catch {
        // ignore storage errors (private mode/quota)
      }
    }
    configAuthenticated.value = false
    configAuthRequired.value = false
    configAuthChecked.value = false
    configAuthError.value = ''
    await refresh()
  }

  watch(isSimulated, () => {
    refresh()
  })

  const restoreStoredAddress = () => {
    if (!import.meta.client) return
    try {
      const stored = localStorage.getItem(ESP_IP_KEY)
      if (stored && stored !== espIp.value) {
        espIp.value = stored
      }
    } catch {
      // ignore storage errors (private mode/blocked storage)
    }
  }

  // Called by the app shell once, instead of an `onMounted` here: this
  // composable is also first created by route middleware, outside a component
  // instance, where lifecycle hooks would never run.
  const initConnection = async () => {
    restoreStoredAddress()
    if (isChecking.value) return
    await refresh()
  }

  return {
    espIp,
    isEspConnected,
    isChecking,
    lastError,
    deviceInfo,
    isSimulated,
    transport,
    isWifiTransport,
    isUsbTransport,
    canTelemetry,
    canConfig,
    canOta,
    canFlashUsb,
    proxyFetch,
    refresh,
    initConnection,
    connect,
    configAuthRequired,
    configAuthenticated,
    configAuthError,
    configAuthChecked,
    checkConfigAuth,
    submitConfigAuth,
    cancelConfigAuth,
    logout,
    pendingConfigRequest
  }
}

export const useEspConnection = createSharedComposable(_useEspConnection)
