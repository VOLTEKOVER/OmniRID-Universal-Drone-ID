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

These are not ASTM messages, but are required by the device:

| Page | Fields | Status |
|---|---|---|
| `/tx/nation-standard-transmission` | region, WiFi Beacon/NAN/BLE4/BLE5, WiFi channel, power levels, rates | ✅ |
| `/tx/hardware` | FC protocol, baud rate, UART, pins, MAVLink USB, SysID, DroneCAN, LED, OTA, boot delay, options, **AP SSID/password and web server** | ✅ |
| `/tx/security` | lock level, 5 public keys, **Ed25519 private key**, app password | ✅ |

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
- `OmniRID-app/app/config/guide.ts` — REST parameter reference (51 parameters).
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
