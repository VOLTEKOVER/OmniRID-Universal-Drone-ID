# Changelog

All notable changes to this project will be documented in this file.

## [2026‑12‑06] – "v0.4 release"
- **PWA**: Bumped `appVersion` to "v0.4".
- **Dashboard**: Added interactive 3D terrain mapping with selectable basemaps, buildings, vegetation, route planning, weather, airspace and map overlays; added flight-log tools and improved responsive tool panels.
- **Configuration**: Expanded Remote ID system-message configuration and refined the ESP configuration and security flows.
- **Firmware**: Bumped `FW_VERSION` to "v0.4"; persisted and exposed system-message classification and operating-area settings, and retained them when using MAVLink identity data.

## [2026‑11‑01] – "v0.3 release"
- **Firmware**: Bumped `FW_VERSION` to "v0.3".
- **PWA**: Bumped `appVersion` to "v0.3".
- **Documentation**: Updated version references in README, CHANGELOG, and added protocol version info.
- **Dependencies**: Integrated `remoteid` v0.3.2 (MIT, Mattbusel) in `out-astm` for Wi-Fi message-pack assembly and pure-Rust cross-check decoding in tests (PR #95).

## [2026‑10‑31] – "v0.2 release"
- **Firmware**: Bumped `FW_VERSION` to "v0.2".
- **PWA**: Bumped `appVersion` to "v0.2".
- **Documentation**: Updated version references in README, CHANGELOG, guide tables.

## [2026‑10‑30] – "Offline & Strict TypeScript"
- **Firmware**: Bumped `cc` crate to 1.10; added UART re‑initialisation via `bsp_esp32::usb::init()` after config changes. (commit `fix(firmware): update cc dependency and re‑init UART via USB CDC`)
- **PWA**: Enabled strict TypeScript mode (`tsconfig.json` `"strict": true`). Added offline fallback page (`public/offline.html`). Updated Service Worker to cache the shell and serve the offline page on network failure. Upgraded dependencies: Nuxt 4.6.3, `@iconify-json/lucide` 1.2.149, `@types/node` 26.6.6. (commit `feat(pwa): enable strict TypeScript, add offline fallback page, improve service worker`)
- **Documentation**: Updated `README.md` with notes on offline support and dependency upgrades.
- **Task tracking**: Added `TASKS.md`, `ROADMAP.md` and updated the project backlog.

## [2026‑10‑19] – "Initial Release"
- Initial version with core firmware, PWA dashboard, and basic Remote ID broadcasting.

---
*All dates are in ISO YYYY‑MM‑DD format.*
