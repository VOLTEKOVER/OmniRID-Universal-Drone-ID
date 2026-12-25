// Storage & persistence reference for the Memory page.
// The NVS layout mirrors `nvs_storage_save()` in
// `OmniRID-firmware/firmware/rid-app/src/nvs.rs` and the technical reference in
// `app/config/guide.ts` (section #guide-techref); keep all three in sync.

export type StorageRow = [key: string, type: string, description: string]

export type StorageGroup = {
  title: string
  rows: StorageRow[]
}

/** NVS namespace used by the firmware for all persisted configuration. */
export const NVS_NAMESPACE = 'esp_rid'

/** Persisted configuration keys, grouped by their NVS value type (57 flat keys). */
export const nvsGroups: StorageGroup[] = [
  {
    title: 'Strings',
    rows: [
      ['uas_id', 'string', 'UAS ID (max 20 chars)'],
      ['op_id', 'string', 'Operator ID'],
      ['self_id', 'string', 'Self-ID text (max 23 chars)'],
      ['uas_id2', 'string', 'Secondary UAS ID'],
      ['wifi_ssid', 'string', 'WiFi AP SSID'],
      ['wifi_pass', 'string', 'WiFi AP password'],
      ['app_pass', 'string', 'App connection password (empty = none)'],
      ['pubkey1', 'string', 'Ed25519 public key 1 (auth)'],
      ['pubkey2', 'string', 'Ed25519 public key 2 (auth)'],
      ['pubkey3', 'string', 'Ed25519 public key 3 (auth)'],
      ['pubkey4', 'string', 'Ed25519 public key 4 (auth)'],
      ['pubkey5', 'string', 'Ed25519 public key 5 (auth)']
    ]
  },
  {
    title: 'Unsigned 8-bit',
    rows: [
      ['ua_type', 'uint8', 'UA type'],
      ['id_type', 'uint8', 'ID type'],
      ['ua_type2', 'uint8', 'Secondary UA type'],
      ['id_type2', 'uint8', 'Secondary ID type'],
      ['self_id_dt', 'uint8', 'Self-ID description type (0-2)'],
      ['class_type', 'uint8', 'System classification region (0-1)'],
      ['ua_cat', 'uint8', 'EU UA category (0-3)'],
      ['ua_cls', 'uint8', 'EU UA class (0-7)'],
      ['wifi_ch', 'uint8', 'WiFi channel'],
      ['websrv_en', 'uint8', 'Web server enabled (0/1)'],
      ['mav_sysid', 'uint8', 'MAVLink system ID'],
      ['bcast_pwr', 'uint8', 'Broadcast on power-up (0/1)'],
      ['tx_modes', 'uint8', 'Transmission mode bitmask'],
      ['region', 'uint8', 'Operating region code'],
      ['protocol', 'uint8', 'Flight-controller protocol'],
      ['uart_port', 'uint8', 'UART peripheral'],
      ['tx_pin', 'uint8', 'UART TX GPIO'],
      ['rx_pin', 'uint8', 'UART RX GPIO'],
      ['mav_usb', 'uint8', 'MAVLink over USB (0/1)']
    ]
  },
  {
    title: 'Unsigned 32-bit',
    rows: [
      ['area_cnt', 'uint32', 'Number of aircraft in the group/formation'],
      ['area_rad', 'uint32', 'Operating area radius (m)'],
      ['options', 'uint32', 'Options bitmask'],
      ['start_delay', 'uint32', 'Startup delay (ms)'],
      ['baud', 'uint32', 'UART baud rate'],
      ['dronecan_br', 'uint32', 'DroneCAN bitrate (bps)']
    ]
  },
  {
    title: 'Signed 8-bit',
    rows: [
      ['lock_lvl', 'int8', 'Lock level (0-2)'],
      ['led_r', 'int8', 'RGB LED R GPIO (-1 = disabled)'],
      ['led_g', 'int8', 'RGB LED G GPIO (-1 = disabled)'],
      ['led_b', 'int8', 'RGB LED B GPIO (-1 = disabled)'],
      ['dronecan_rx', 'int8', 'DroneCAN RX GPIO (-1 = disabled)'],
      ['dronecan_tx', 'int8', 'DroneCAN TX GPIO (-1 = disabled)'],
      ['ota_trig', 'int8', 'OTA trigger GPIO (-1 = disabled)']
    ]
  },
  {
    title: 'Floats (stored as blob)',
    rows: [
      ['area_ceil', 'float', 'Operating area ceiling (m)'],
      ['area_floor', 'float', 'Operating area floor (m)'],
      ['wifi_pwr', 'float', 'WiFi TX power (dBm)'],
      ['wifi_bcn', 'float', 'WiFi Beacon rate (Hz)'],
      ['wifi_nan', 'float', 'WiFi NaN rate (Hz)'],
      ['bt4_rate', 'float', 'BLE 4.0 rate (Hz)'],
      ['bt4_pwr', 'float', 'BLE 4.0 TX power (dBm)'],
      ['bt5_rate', 'float', 'BLE 5.0 rate (Hz)'],
      ['bt5_pwr', 'float', 'BLE 5.0 TX power (dBm)'],
      ['op_alt', 'float', 'Operator altitude (m)']
    ]
  },
  {
    title: 'Doubles & blob',
    rows: [
      ['op_lat', 'double', 'Operator latitude'],
      ['op_lon', 'double', 'Operator longitude'],
      ['auth_key', 'blob', 'Ed25519 auth private key PEM (max 512 bytes)']
    ]
  }
]

/** Total number of flat keys persisted in the NVS namespace. */
export const NVS_KEY_COUNT = nvsGroups.reduce((total, group) => total + group.rows.length, 0)

/** All configuration keys above are persisted; there are no runtime-only settings. */
export const runtimeOnly: string[] = []

export type FlashRegion = {
  name: string
  app: string
  description: string
  tone: 'app' | 'factory' | 'ota' | 'data'
}

/** Flash partition scheme: a factory image plus a single OTA slot. */
export const flashRegions: FlashRegion[] = [
  {
    name: 'factory',
    app: 'Application',
    description: 'Factory firmware image. Used as the fallback when an OTA validation fails.',
    tone: 'factory'
  },
  {
    name: 'ota_0',
    app: 'Application',
    description: 'Single OTA slot. New firmware is written here, verified, then set as the boot partition.',
    tone: 'ota'
  },
  {
    name: `nvs (${NVS_NAMESPACE})`,
    app: 'Data',
    description: `Non-volatile storage holding the ${NVS_KEY_COUNT} flat configuration keys below.`,
    tone: 'data'
  }
]
