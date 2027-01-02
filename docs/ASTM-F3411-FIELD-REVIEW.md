# Remote ID Field Review — ASTM F3411-22a

**Date:** December 4, 2026\
**Scope:** OmniRID app (`OmniRID-app`) and firmware (`OmniRID-firmware`)\
**Reference:** ASTM F3411-22a regulatory audit provided by the user (master table #1–53)\
**Note:** technical analysis, not legal advice.

## 1. Summary

- The **mandatory and optional fields that the user must enter** are now present on the `/tx/*` pages: UAS ID, ID Type, UA Type, Operator ID, Self-ID (text and Description Type), operator position, second Basic ID, EU classification, and operating area.
- The EU classification **System** fields (`Classification Region`, `UA Category`, `UA Class`), the **Area** fields, and the **Ed25519 private key** are now wired from the UI all the way to the encoder.
- The access point WiFi fields (`wifi_ssid`, `wifi_password`, `webserver_en`) have been moved to a section of the Hardware page.
- A few fields that should be **generated automatically** are still transmitted as **zero** (operational status, operator location type, timestamps, secondary accuracies). They are listed in section 3.

Legend: ✅ present and populated · ⚙️ generated/constant · ⚠️ generated but zero or incomplete · ❌ missing · 👤 user · 🤖 automatic.

## 2. User fields — presence check on pages

| # ASTM | Field | Page / control | Status |
|---|---|---|---|
| 3 | ID Type | `/tx/identity` → `id_type` | ✅ |
| 4 | UA Type | `/tx/identity` → `ua_type` | ✅ |
| 5 | UAS ID (instance 1) | `/tx/identity` → `uas_id` | ✅ |
| 6 | UAS ID (instance 2) | `/tx/identity` → `uas_id_2` + `id_type_2` + `ua_type_2` | ✅ |
| 7 | Session ID (type 4) | `/tx/identity` → `id_type = 4` | ✅ |
| 34 | Self-ID Description Type | `/tx/identity` → `self_id_desc_type` | ✅ |
| 35 | Self-ID Description | `/tx/identity` → `self_id_text` | ✅ |
| 37 | Classification Region | `/tx/identity` → `classification_type` | ✅ |
| 38 | Operator Latitude | `/tx/identity` → `operator_lat` | ✅ |
| 39 | Operator Longitude | `/tx/identity` → `operator_lon` | ✅ |
| 40 | Area Count | `/tx/identity` → `area_count` | ✅ |
| 41 | Area Radius | `/tx/identity` → `area_radius` | ✅ |
| 42 | Area Ceiling | `/tx/identity` → `area_ceiling` | ✅ |
| 43 | Area Floor | `/tx/identity` → `area_floor` | ✅ |
| 44 | UA Category (EU) | `/tx/identity` → `ua_category` | ✅ |
| 45 | UA Class (EU) | `/tx/identity` → `ua_class` | ✅ |
| 46 | Operator Geodetic Altitude | `/tx/identity` → `operator_alt` | ✅ |
| 50 | Operator ID | `/tx/identity` → `operator_id` | ✅ |

### 2.1 User fields present but with issues

None: `ua_type_2` now uses the full `UA_TYPES` list, and the decorative `target_fcs` control has been removed from `/tx/hardware`.

### 2.2 User fields present outside the ASTM master table

These are not ASTM messages, but are required by the device. The lists below enumerate the configuration fields currently supported by the app (UI name → config key).

| Page | Fields (config key) | Status |
|---|---|---|
| `/tx/identity` | Don't save Basic ID to NVS (`options` bit `noSaveBasicId`), Identity ready gate (`options` bit `identityGate`) | ✅ |
| `/tx/nation-standard-transmission` | Region (`region`), WiFi Beacon (`tx_modes` bit), WiFi NAN (`tx_modes` bit), BLE 4.0 (`tx_modes` bit), BLE 5.0 Long Range (`tx_modes` bit), Broadcast without GPS (`bcast_powerup`), WiFi channel (`wifi_channel`), WiFi power dBm (`wifi_power_dbm`), BLE 4.0 power dBm (`ble4_power_dbm`), BLE 5.0 power dBm (`ble5_power_dbm`), WiFi Beacon rate Hz (`wifi_bcn_rate_hz`), WiFi NAN rate Hz (`wifi_nan_rate_hz`), BLE 4.0 rate Hz (`ble4_rate_hz`), BLE 5.0 rate Hz (`ble5_rate_hz`) | ✅ |
| `/tx/hardware` | FC protocol (`protocol`), UART baud rate (`baud_rate`), UART port (`uart_port`), TX pin (`tx_pin`), RX pin (`rx_pin`), MAVLink over USB (`mavlink_usb_enable`), MAVLink SysID (`mavlink_sysid`), MAVLink arm status gate (`options` bit `mavlinkArmGate`), MAVLink operator location loop (`options` bit `mavlinkOpLoc`), DroneCAN RX pin (`dronecan_rx_gpio`), DroneCAN TX pin (`dronecan_tx_gpio`), CAN bitrate (`dronecan_bitrate`), AP SSID (`wifi_ssid`), AP password (`wifi_password`), Web server (`webserver_en`), Red LED (`led_r_gpio`), Green LED (`led_g_gpio`), Blue LED (`led_b_gpio`), OTA trigger pin (`ota_trigger_gpio`), Startup delay ms (`start_delay_ms`), Print MAVLink RID messages (`options` bit `printMavlinkRid`), Force ARM OK (`options` bit `forceArm`), Demo mode / simulated GPS patrol (`options` bit `demoMode`), Kalman filter GPS smoothing (`options` bit `kalman`) | ✅ |
| `/tx/security` | Lock Level (`lock_level`), Public key 1–5 (`public_key_1`..`public_key_5`), Ed25519 auth on transmitted IDs (`options` bit `ed25519Auth`), Ed25519 private key PEM (`auth_private_key`), App connection password (`app_pass`, set via `/api/app/auth/set`, not read back) | ✅ |

### 2.3 Complete app-supported config field inventory

Complete list of device configuration fields currently supported by the app (all pages), with their config/NVS key and type.

| Page | Field (UI) | Key | Type / values | Notes |
|---|---|---|---|---|
| Identity | UAS ID | `uas_id` | string, max 20 | Basic ID instance 1 |
| Identity | ID type | `id_type` | 1=Serial, 2=CAA Registration, 3=UTM UUID, 4=Session ID |  |
| Identity | UA type | `ua_type` | 0–15 (`UA_TYPES`) |  |
| Identity | Operator ID | `operator_id` | string, max 20 |  |
| Identity | Self-ID text | `self_id_text` | string, max 23 |  |
| Identity | Self-ID description type | `self_id_desc_type` | 0=Text, 1=Emergency, 2=Extended status |  |
| Identity | Operator latitude | `operator_lat` | double | 0/0 = broadcast drone position |
| Identity | Operator longitude | `operator_lon` | double |  |
| Identity | Operator altitude (m) | `operator_alt` | float |  |
| Identity | Classification region | `classification_type` | 0=Undeclared, 1=European Union (EASA) |  |
| Identity | UA category | `ua_category` | 0=Undeclared, 1=Open, 2=Specific, 3=Certified |  |
| Identity | UA class | `ua_class` | 0=Undeclared, 1=C0 … 7=C6 |  |
| Identity | Area count | `area_count` | uint32 |  |
| Identity | Area radius (m) | `area_radius` | uint32, 0–2550 |  |
| Identity | Area ceiling (m) | `area_ceiling` | float, −1000…31767.5 |  |
| Identity | Area floor (m) | `area_floor` | float, −1000…31767.5 |  |
| Identity | UAS ID 2 | `uas_id_2` | string, max 20 | Basic ID instance 2 |
| Identity | ID type 2 | `id_type_2` | 0=None, 1–4 as ID type |  |
| Identity | UA type 2 | `ua_type_2` | 0–15 (`UA_TYPES`) |  |
| Identity | Don't save Basic ID to NVS | `options` bit 2 (`noSaveBasicId`) | bool |  |
| Identity | Identity ready gate | `options` bit 256 (`identityGate`) | bool |  |
| Nation / Transmission | Region | `region` | auto/EUR/FAA/JPN/SGP/KOR/CHN/CAN/AUS/BRA/NZL |  |
| Nation / Transmission | WiFi Beacon | `tx_modes` bit 1 | bool |  |
| Nation / Transmission | WiFi NAN | `tx_modes` bit 2 | bool |  |
| Nation / Transmission | BLE 4.0 | `tx_modes` bit 4 | bool |  |
| Nation / Transmission | BLE 5.0 Long Range | `tx_modes` bit 8 | bool | Requires BLE 4.0 + supported chip |
| Nation / Transmission | Broadcast without GPS | `bcast_powerup` | 0/1 |  |
| Nation / Transmission | WiFi channel | `wifi_channel` | 1–13 |  |
| Nation / Transmission | WiFi power (dBm) | `wifi_power_dbm` | 2–20 |  |
| Nation / Transmission | BLE 4.0 power (dBm) | `ble4_power_dbm` | −27…18 |  |
| Nation / Transmission | BLE 5.0 power (dBm) | `ble5_power_dbm` | −27…18 |  |
| Nation / Transmission | WiFi Beacon rate (Hz) | `wifi_bcn_rate_hz` | 0–5 |  |
| Nation / Transmission | WiFi NAN rate (Hz) | `wifi_nan_rate_hz` | 0–5 |  |
| Nation / Transmission | BLE 4.0 rate (Hz) | `ble4_rate_hz` | 0–5 |  |
| Nation / Transmission | BLE 5.0 rate (Hz) | `ble5_rate_hz` | 0–5 |  |
| Hardware | FC protocol | `protocol` | 255=Auto, 1=MAVLink, 2=MSP, 3=NMEA, 4=None |  |
| Hardware | UART baud rate | `baud_rate` | 9600…921600 |  |
| Hardware | UART port | `uart_port` | 0–2 |  |
| Hardware | TX pin | `tx_pin` | GPIO / −1 |  |
| Hardware | RX pin | `rx_pin` | GPIO / −1 |  |
| Hardware | MAVLink over USB | `mavlink_usb_enable` | 0/1 | ESP32-S3/C6 |
| Hardware | MAVLink SysID | `mavlink_sysid` | 0–254 | 0 = auto-detect |
| Hardware | MAVLink arm status gate | `options` bit 64 (`mavlinkArmGate`) | bool |  |
| Hardware | MAVLink operator location loop | `options` bit 128 (`mavlinkOpLoc`) | bool |  |
| Hardware | DroneCAN RX pin | `dronecan_rx_gpio` | GPIO / −1 |  |
| Hardware | DroneCAN TX pin | `dronecan_tx_gpio` | GPIO / −1 |  |
| Hardware | CAN bitrate | `dronecan_bitrate` | 125000/250000/500000/1000000 |  |
| Hardware | AP SSID | `wifi_ssid` | string, 1–32 |  |
| Hardware | AP password | `wifi_password` | string, 0 or 8–32 | Empty = open network |
| Hardware | Web server | `webserver_en` | 0/1 |  |
| Hardware | Red LED | `led_r_gpio` | GPIO / −1 |  |
| Hardware | Green LED | `led_g_gpio` | GPIO / −1 |  |
| Hardware | Blue LED | `led_b_gpio` | GPIO / −1 |  |
| Hardware | OTA trigger pin | `ota_trigger_gpio` | GPIO / −1 |  |
| Hardware | Startup delay (ms) | `start_delay_ms` | 0–30000 |  |
| Hardware | Print MAVLink RID messages | `options` bit 4 (`printMavlinkRid`) | bool |  |
| Hardware | Force ARM OK | `options` bit 1 (`forceArm`) | bool | Test only |
| Hardware | Demo mode (simulated GPS patrol) | `options` bit 8 (`demoMode`) | bool |  |
| Hardware | Kalman filter (GPS smoothing) | `options` bit 16 (`kalman`) | bool |  |
| Security | Lock Level | `lock_level` | 0=Normal, 1=Locked, 2=eFuse permanent |  |
| Security | Public key 1–5 | `public_key_1`..`public_key_5` | string, max 512 | Ed25519 verify keys |
| Security | Ed25519 auth on transmitted IDs | `options` bit 32 (`ed25519Auth`) | bool |  |
| Security | Ed25519 private key (PEM) | `auth_private_key` | string, max 512 | Write-only; not read back |
| Security | App connection password | `app_pass` | string | Set via app auth API; not part of `/api/config` |

## 3. Automatic/generated fields — review

These fields **must not be filled in by the user**: they must be produced by the firmware, telemetry, or encoder. The table shows the current behavior.

| # | Field | Expected source | Current implementation | Status |
|---|---|---|---|---|
| 1 | Message Type | Encoder | Set by the C encoder for each message | ⚙️ |
| 2 | Protocol Version | Encoder | `ODID_PROTOCOL_VERSION = 2` (F3411-22a) | ⚙️ |
| 8 | Reserved (Basic ID) | Encoder | Zero | ⚙️ |
| 9 | Operational Status | FC/GPS | `d.location.status` unset → 0 = Undeclared | ⚠️ |
| 10 | Height Type | Firmware | Unset → 0 = above takeoff | ⚠️ |
| 11 | E/W Direction flag | Encoder | Derived from `gps.heading` | ⚙️ |
| 12 | Speed Multiplier flag | Encoder | Derived from `gps.speed` | ⚙️ |
| 13 | Track Direction | FC/GPS | `gps.heading` | ⚙️ |
| 14 | Horizontal Speed | FC/GPS | `gps.speed` (optional Kalman) | ⚙️ |
| 15 | Vertical Speed | FC/GPS | `gps.speed_vertical`; derived for MSP/NMEA | ⚙️ |
| 16 | Latitude | FC/GPS | `gps.latitude` (optional Kalman) | ⚙️ |
| 17 | Longitude | FC/GPS | `gps.longitude` | ⚙️ |
| 18 | Pressure altitude | FC/GPS | `gps.altitude_baro` | ⚙️ |
| 19 | Geodetic altitude | FC/GPS | `gps.altitude_msl` | ⚙️ |
| 20 | Height | Firmware | `gps.altitude_relative` (derived from takeoff) | ⚙️ |
| 21 | Horizontal Accuracy | Firmware | `horiz_acc(fix_type, satellites)` | ⚙️ |
| 22 | Vertical Accuracy | Firmware | `vert_acc(fix_type, satellites)` | ⚙️ |
| 23 | Baro Altitude Accuracy | FC/GPS | Unset → 0 | ⚠️ |
| 24 | Speed Accuracy | FC/GPS | Unset → 0 | ⚠️ |
| 25 | Location Timestamp | GNSS UTC | Unset → 0 | ⚠️ |
| 26 | Timestamp Accuracy | GNSS UTC | Unset → 0 | ⚠️ |
| 27 | Reserved (Location) | Encoder | Zero | ⚙️ |
| 28 | Auth Type | Firmware | Ed25519 signature = 1, configured via `auth_private_key` + auth option | ✅ |
| 29 | Page Number | Firmware | Assigned by the signer | ⚙️ |
| 30 | Last Page Index | Firmware | Assigned by the signer | ⚙️ |
| 31 | Length | Firmware | Assigned by the signer | ⚙️ |
| 32 | Auth Timestamp | GNSS UTC | Unset → 0 | ⚠️ |
| 33 | Authentication Data | Firmware + key | Ed25519 signature; private key configurable from `/tx/security` | ✅ |
| 36 | Operator Location Type | Firmware | Not copied into `system.operator_location_type` → always 0 (takeoff) | ⚠️ |
| 40 | Area Count | Firmware | From `identity.area_count` (config) | ✅ |
| 41 | Area Radius | Firmware | From `identity.area_radius` (config) | ✅ |
| 42 | Area Ceiling | Firmware | From `identity.area_ceiling` (config) | ✅ |
| 43 | Area Floor | Firmware | From `identity.area_floor` (config) | ✅ |
| 47 | System Timestamp | GNSS UTC | Unset → 0 | ⚠️ |
| 48 | Reserved (System) | Encoder | Zero | ⚙️ |
| 49 | Operator ID Type | Firmware | Constant 0 (`ODID_OPERATOR_ID`) | ⚙️ |
| 51 | Message Size | Encoder | Constant 25 bytes | ⚙️ |
| 52 | Number of Messages | Encoder | Counted by the pack builder | ⚙️ |
| 53 | Messages[] | Encoder | Pack order and content | ⚙️ |

### 3.1 Details of the automatic gaps

1. **Operational Status (#9)** — `build_uas_data()` does not populate `d.location.status`: `Undeclared` is transmitted. It should be derived from `armed`/`gps_valid` (Ground / Airborne / System Failure), as required by FAA/EU.
2. **Operator Location Type (#36)** — the firmware already knows the source (`state.operator_location_type = 1` with MAVLink), but does not copy it into `d.system.operator_location_type`. The field stays 0 = takeoff even with a live position.
3. **Location/System/Auth Timestamps (#25, #32, #47)** — no UTC/GNSS path populates the timestamps: they remain 0. Without valid UTC, the specification calls for `0xFFFF`/unknown, not zero.
4. **Secondary Accuracies (#23, #24, #26)** — baro, speed, and timestamp accuracy remain 0 (unknown) because they are neither computed nor read from the FC.
5. **Height Type (#10)** — remains 0 (above takeoff), consistent with relative `height`, but is not selected based on the source.

## 4. Added user fields — implementation details

| Priority | Field | UI location | Implementation |
|---|---|---|---|
| High | Self-ID Description Type (#34) | `/tx/identity`, *Operator identity* section | `self_id_desc_type` select: 0=Text, 1=Emergency, 2=Extended status. The value is used by `build_uas_data()` for the configured Self-ID as well (not only MAVLink). |
| High | Classification Region (#37) | `/tx/identity`, *EU classification and operating area* section | `classification_type` select: 0=Undeclared, 1=European Union. |
| High | UA Category (#44) | same as above | `ua_category` select: 0=Undeclared, 1=Open, 2=Specific, 3=Certified. |
| High | UA Class (#45) | same as above | `ua_class` select: 0=Undeclared, 1=C0 … 7=C6. |
| High | Ed25519 private key (#33) | `/tx/security`, *Broadcast authentication* section | `auth_private_key` textarea (PEM PKCS#8, max 512 characters). It is not read back from the firmware: leave it empty to keep the key already stored. |
| Medium | Area Count/Radius/Ceiling/Floor (#40–43) | `/tx/identity`, *EU classification and operating area* section | Optional numeric fields, validated (`radius` 0–2550 m, altitudes −1000…31767.5 m) and propagated through to `SystemData`. |
| Medium | Full `ua_type_2` | `/tx/identity` | Now uses the full `UA_TYPES` list. |
| Medium | WiFi SSID / Password / Web Server | `/tx/hardware`, *Configuration access point* section | `wifi_ssid`, `wifi_password`, `webserver_en` are sent in `mapPayload` and reloaded from `/api/config`. |
| Low | `target_fcs` | `/tx/hardware` | Decorative control removed. |

## 5. Regional compliance notes

These are not missing fields, but discrepancies between UI/validation and the audit:

- **USA / NAN**: the app allows WiFi NAN when WiFi Beacon is enabled, but the audit indicates NAN is not permitted in the US. Add a warning/block when `region = FAA`.
- **Japan**: the app neither requires nor configures the AES-128-CCM authentication required by JP; the only available auth is Ed25519 with Auth Type 1, not the Japanese type 3.
- **China**: `CHN` selects GB 42590 but `encoderReady: false`; the firmware falls back to ASTM. This is already flagged as a warning, but is not compliant with GB 46750-2025.
- **EU**: `Classification Region`, `UA Category`, and `UA Class` can now be declared from `/tx/identity`.

## 6. Reference files

- `OmniRID-app/app/config/device.ts` — types, defaults, validation, enum constants.
- `OmniRID-app/app/config/storage.ts` — NVS key list (including the new keys).
- `OmniRID-app/app/config/guide.ts` — REST parameter reference (56 parameters).
- `OmniRID-app/app/pages/tx/identity.vue` — Basic ID, Operator, Self-ID, EU classification and area.
- `OmniRID-app/app/pages/tx/nation-standard-transmission.vue` — region and radio.
- `OmniRID-app/app/pages/tx/hardware.vue` — FC, options, DroneCAN, LED, boot, access point.
- `OmniRID-app/app/pages/tx/security.vue` — lock level, public keys, Ed25519 private key, app password.
- `OmniRID-firmware/firmware/rid-interface/src/types.rs` — `Config`, `Identity` with the System fields.
- `OmniRID-firmware/firmware/rid-app/src/config.rs` — `BspConfig`, including private key and System fields.
- `OmniRID-firmware/firmware/rid-app/src/json.rs` — `/api/config` parsing/serialization.
- `OmniRID-firmware/firmware/rid-app/src/nvs.rs` — persistence of the new keys.
- `OmniRID-firmware/firmware/app/src/controller.rs` — `BspConfig` → `Config` mapping.
- `OmniRID-firmware/firmware/rid-core/src/scheduler.rs` — identity and operator location.
- `OmniRID-firmware/outputs/out-astm/src/lib.rs` — `build_uas_data()`: ASTM field mapping.

## 7. Operational checklist

- [x] Add `self_id_desc_type` to the Identity page and payload.
- [x] Add `classification_type`, `ua_category`, `ua_class` to the System configuration.
- [x] Wire `auth_private_key` to the Security page and `/api/config`.
- [x] Fix the `ua_type_2` options.
- [x] Add the Access Point section on the Hardware page and remove the `PageId 'ap'`.
- [x] Add the Area Count/Radius/Ceiling/Floor fields and propagate them to the encoder.
- [x] Remove `target_fcs` from the Hardware page.
- [ ] Populate `location.status` from armed/fix.
- [ ] Copy `operator_location_type` into `d.system.operator_location_type`.
- [ ] Populate timestamps from GNSS UTC or use `0xFFFF` when unavailable.
- [ ] Compute or read baro/speed/timestamp accuracy.
- [ ] Add the NAN block/warning for the FAA region.
