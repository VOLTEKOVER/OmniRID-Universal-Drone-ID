# Hardware & Feature Compatibility Matrix

This matrix describes what **this firmware build actually implements**, not merely
what the ESP32 silicon can do. It is derived from:

- `OmniRID-firmware/hardware/bsp-esp32/src/caps.rs` (`Capabilities::current()`)
- `OmniRID-app/app/config/device.ts` (`CHIPS`, `Feature`, `Level`, `validateConfig`)
- `.github/workflows/esp32-build.yml` (cross-build matrix)
- `SECURITY.md` and `OmniRID-app/app/config/guide.ts` (OTA and lock-level behaviour)

## Legend

| Mark | Meaning |
| ---- | ------- |
| ✓ | Implemented and built in CI |
| ~ | Implemented but experimental / not yet validated on real hardware |
| ✗ | Not implemented in this firmware build (regardless of silicon support) |

## Chip / feature matrix

| Feature | ESP32 | ESP32-S3 | ESP32-C6 |
| ------- | :---: | :------: | :------: |
| Wi-Fi Beacon (802.11 b/g/n) | ✓ | ✓ | ✓ |
| Wi-Fi NAN | ~ | ~ | ~ |
| Wi-Fi 6 (802.11ax) radio | ✗ | ✗ | ✓ |
| BLE 4.x legacy advertising | ✓ | ✓ | ✗ (issue #45) |
| BLE 5.0 Long Range / Coded PHY | ✗ | ~ (Beta) | ✗ |
| Native USB CDC | ✗ | ✓ | ✓ |
| MAVLink over USB CDC | ✗ | ✓ | ✓ |
| DroneCAN (CAN bus) | ✓ | ✓ | ✓ |
| UART input (MAVLink / MSP / NMEA) | ✓ | ✓ | ✓ |
| NVS configuration storage | ✓ | ✓ | ✓ |
| Status LED (GPIO) | ✓ | ✓ | ✓ |
| Headless REST config API (`/api/*`) | ✓ | ✓ | ✓ |
| WebSerial flashing | ✓ | ✓ | ✓ |
| OTA upload (`POST /ota`) | ✓ | ✓ | ✓ |
| Lock levels 0 / 1 / 2 (eFuse) | ✓ | ✓ | ✓ |
| Ed25519 auth pages & `X-Signature` | ✓ | ✓ | ✓ |
| Demo mode (simulated GPS patrol) | ✓ | ✓ | ✓ |
| Kalman position filter | ✓ | ✓ | ✓ |
| **Broadcast standards (radio stack)** | ASTM F3411-22a | ASTM F3411-22a | ASTM F3411-22a, GB 42590, FRDID |
| **Implemented encoder** | ASTM F3411-22a | ASTM F3411-22a | ASTM F3411-22a (GB 42590 / FRDID fall back to ASTM) |

Notes:

- **ESP32-C6 BLE:** the BLE stack is not initialised in this port (`ble::init` is a no-op
  and both transmit paths return `false`, tracked in issue #45), so neither BLE 4.0 nor
  BLE 5.0 is advertised by the app's capability checks.
- **Wi-Fi NAN** and **BLE 5.0 LR on ESP32-S3** are marked experimental: the transmit path
  exists but has not been validated on real receiver hardware.
- **OTA** is the `POST /ota` REST endpoint only: it requires `X-Expected-SHA256` at every
  lock level, `X-Signature` (Ed25519 over the SHA-256 digest) at lock level 1, and is
  **rejected with `403` at lock level 2**. It uses a **factory + single `ota_0`** layout;
  a failed validation aborts before the boot partition is switched, so the factory image
  stays bootable. Rollback from an accepted but bad image still needs hardware testing
  (`TASKS.md`). The PWA upload UI is not wired up yet — use USB/WebSerial or call the
  endpoint directly. See `SECURITY.md`.
- **App password sessions (`X-App-Token`)** authorise `/api/config`, `/api/reset` and
  `/api/command` at lock level ≥ 1; they are **not** accepted on `/ota`.

## Pin & GPIO differences

| Property | ESP32 | ESP32-S3 | ESP32-C6 |
| -------- | ----- | -------- | -------- |
| Default UART TX | GPIO17 | GPIO17 | GPIO17 |
| Default UART RX | GPIO18 | GPIO18 | GPIO7 |
| Maximum GPIO | 39 | 48 | 30 |
| Input-only GPIO | 34–39 | — | — |
| Reserved / boot button | GPIO6–11 / GPIO0 | GPIO0 | GPIO9 |

UART port and pins, RGB status LED GPIOs, DroneCAN RX/TX and the OTA trigger GPIO are
configurable from the app's **Hardware** page (`POST /api/config`). Use `-1` to disable
an optional pin.

## CI build matrix

`.github/workflows/esp32-build.yml` runs host checks (`cargo fmt`, `cargo clippy`,
`cargo test`) plus one cross-build per chip:

| Chip | Cargo feature | Rust target | Toolchain |
| ---- | ------------- | ----------- | --------- |
| ESP32 | `esp32` | `xtensa-esp32-espidf` | `esp` |
| ESP32-S3 | `esp32s3` | `xtensa-esp32s3-espidf` | `esp` |
| ESP32-C6 | `esp32c6` | `riscv32imac-esp-espidf` | `nightly-2026-04-15` |

All three cross-build targets and the host workspace checks are green in the latest
completed firmware matrix run.

## Related documentation

- [Full in-app Guide](OmniRID-app/app/config/guide.ts) (section 9: ESP32 Variants)
- [Security Policy](SECURITY.md)
- [Firmware backlog / roadmap](TASKS.md)
