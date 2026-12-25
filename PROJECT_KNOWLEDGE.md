# OmniRID — Project Knowledge

> Reference document for understanding, navigating and modifying the
> `VOLTEKOVER/OmniRID-Universal-Drone-ID` repository.
> Last updated: 2026-12-03, commit `809a54e`.

## 1. What OmniRID is

OmniRID is an **open-source Remote ID transmitter** for ESP32 with a companion
**web app** (PWA). It reads telemetry from a flight controller or GNSS receiver,
builds **ASTM F3411-22a Open Drone ID** messages and broadcasts them over Wi-Fi
and Bluetooth.

| Item | Value |
|---|---|
| Repository | `VOLTEKOVER/OmniRID-Universal-Drone-ID` |
| Default branch | `omnirid-webapp-pwa` |
| Firmware/app version | `v0.3` |
| License | AGPL-3.0 |
| Firmware | Rust, `no_std` + `alloc`, ESP-IDF |
| App | Nuxt 4 + Vue 3 + Nuxt UI + Tailwind 4, static PWA |
| Supported boards | ESP32, ESP32-S3, ESP32-C6 |
| Transports | Wi-Fi Beacon, Wi-Fi NAN, BLE 4 legacy, BLE 5 extended |
| Inputs | MAVLink, MSP, NMEA, DroneCAN, demo mode |
| CI | 6 GitHub Actions workflows + dynamic CodeQL/GHAS/Dependabot |

**Warning:** the project is declared for development and ground testing. It has
not completed a security audit and is not certified for flight. Remote ID
requirements must be verified for each country.

---

## 2. Architecture at a glance

```text
Flight controller / GNSS
  │  UART, USB CDC, CAN
  ▼
┌──────────────────────────────────────────────────────────────┐
│ proto-mavlink / proto-msp / proto-nmea / proto-dronecan      │
│ (parsers → InputSample: GPS, arm status, identity, operator) │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ rid-core::Scheduler                                          │
│ - merge input, takeoff, relative altitude, operator location │
│ - Kalman filter, GPS timeout, identity readiness             │
│ - decide which transports transmit and at what rate          │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ rid-core::hub                                                │
│ - region → exclusive standard (ASTM / GB 42590 / FRDID)      │
│ - per-region message gating                                  │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ out-astm                                                     │
│ - ODID_UAS_Data mapping                                      │
│ - Wi-Fi pack, 802.11 beacon/NAN frames, BLE 4 rotation       │
│ - official OpenDroneID C encoder via opendroneid-sys         │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ bsp-esp32                                                    │
│ - Wi-Fi/BLE/NVS/LED/USB/HTTP/OTA ESP-IDF                     │
│ - implements Transmitter and GpsSource                       │
└──────────────────────────────────────────────────────────────┘
```

The architecture is an **hourglass**: input protocols and output transports
depend only on `rid-interface` contracts; the central logic in `rid-core` does
not know about hardware. This makes everything buildable and testable on a
host, and lets new inputs/outputs be added without touching the core.

---

## 3. Repository layout

```text
.
├── OmniRID-firmware/          # Rust firmware (Cargo workspace)
│   ├── firmware/
│   │   ├── rid-interface/     # Neutral contracts (no_std)
│   │   ├── rid-core/          # Scheduler, hub, filter, security
│   │   ├── rid-app/           # Config, JSON API, CLI, NVS, OTA, BLE4
│   │   ├── app/               # Controller assembly + capabilities
│   │   └── bsp-sim/           # Host simulator
│   ├── inputs/                # Protocol parsers
│   │   ├── proto-mavlink/
│   │   ├── proto-msp/
│   │   ├── proto-nmea/
│   │   ├── proto-dronecan/
│   │   └── proto-usb-mavlink/
│   ├── outputs/out-astm/      # ASTM encoder/framing
│   ├── hardware/bsp-esp32/    # ESP-IDF glue (separate workspace)
│   └── external-libs/opendroneid-sys/ # Vendored C bindings
├── OmniRID-app/               # Nuxt PWA
│   ├── app/pages/             # 19 Vue pages
│   ├── app/components/        # 22 components
│   ├── app/composables/       # State, connection, telemetry
│   ├── app/config/            # Device/guide/content/storage
│   ├── server/routes/api/esp/ # Device proxy (dev/self-host)
│   └── tests/                 # Proxy policy and capability tests
├── .github/workflows/         # 6 workflows
├── .regwatch/                 # Regulatory page baselines
├── docs/                      # Images only (project policy)
├── 3D_FILES/                  # Placeholder, only .gitkeep
├── README.md / ROADMAP.md / TASKS.md / CHANGELOG.md / SECURITY.md
└── PROJECT_KNOWLEDGE.md       # This document
```

Approximate numbers (excluding `target/`, `vendor/`, `node_modules/`):

- ~65 Rust files
- ~327 `#[test]` attributes in the firmware
- 19 Vue pages, 22 Vue components, 28 TypeScript files

---

## 4. Firmware in detail

### 4.1 Workspace and crates

The main workspace is `OmniRID-firmware/Cargo.toml`:

```toml
members = ["firmware/*", "inputs/*", "outputs/*", "external-libs/*"]
exclude = ["hardware"]
```

`hardware/bsp-esp32` is excluded because it uses a different target triple and
toolchain (Xtensa/RISC-V, `espup`); it is a standalone workspace with path
dependencies back into the main crates.

| Crate | Role |
|---|---|
| `rid-interface` | Neutral contracts: `GpsSource`, `Transmitter`, `Config`, `GpsData`, `Identity`, `Region`, `Standard`, constants and fixed-length types. `no_std`, no hardware dependencies. |
| `rid-core` | `Scheduler`, region/standard `hub`, Kalman filter, patrol/demo, protocol detection, readiness, security (SHA-256/Ed25519). |
| `rid-app` | `BspConfig`, JSON API, console CLI, NVS, OTA, app auth, runtime state, BLE 4 framing. |
| `app` | `Controller`: combines `BspConfig` and scheduler; derives IDs from MAC; exposes `/api/*`; `capabilities`. |
| `bsp-sim` | Host simulation of the firmware. |
| `proto-*` | Input parsers and sources. |
| `out-astm` | ASTM encoder, Wi-Fi pack, 802.11 frames, BLE 4 rotation. |
| `opendroneid-sys` | FFI bindings to the vendored OpenDroneID C library; compiles the official encoder. |
| `remoteid` | External MIT crate (`0.3.2`, pinned in both lockfiles). `no_std`, zero default dependencies. Used by `out-astm` to assemble Wi-Fi message packs and, in tests, to parse/decode the generated bytes independently of the C encoder. |
| `bsp-esp32` | ESP-IDF adapter: Wi-Fi, BLE, NVS, LED, USB, HTTP, OTA; capability matrix. |

### 4.2 One tick flow

1. The BSP creates an `InputSample` with monotonic clocks (`now_ms`,
   `now_us`).
2. The active `GpsSource` resolves the protocol (`AUTO` detects it) and returns
   GPS, optional DroneCAN, arm status, sysid, MAVLink identity and operator
   location.
3. `Scheduler::tick`:
   - applies the fix and handles takeoff/relative altitude;
   - runs the Kalman filter when `OPT_KALMAN_FILTER` is set;
   - applies the absolute GPS timeout (10 s);
   - updates identity readiness;
   - decides which transports are enabled by `tx_modes`, the rates and the
     `OPT_IDENTITY_READY_GATE` gate;
   - calls the `Transmitter` for due messages;
   - returns a `TickOutcome` (GPS, TX, stale, LED, periodic logs).
4. The `Transmitter` (`EspTx`) builds ASTM data and sends it to the radio.

Concurrency invariant: scheduler and state live in the same `Controller`
behind a single lock; they must not be shared separately.

### 4.3 Supported inputs

| Protocol | Crate | Notes |
|---|---|---|
| MAVLink | `proto-mavlink` | `GLOBAL_POSITION_INT`, `GPS_RAW_INT`, `VFR_HUD`, arm status, identity relay, operator location. |
| MSP | `proto-msp` | Betaflight/INAV, `MSP_RAW_GPS`, `MSP_ATTITUDE`; vertical speed derived from altitude. |
| NMEA | `proto-nmea` | GGA/RMC/VTG from GNSS. |
| DroneCAN | `proto-dronecan` | Fix2 (DSDL 1063), AHRS Solution (DTID 1000); Identity not supported yet. |
| USB MAVLink | `proto-usb-mavlink` | TX over USB CDC on S3/C6. |
| Demo | `rid-core::patrol` | Simulated patrol for bench testing. |

`AUTO` is the default; `Protocol::Unknown`/`None` stops transmission.

### 4.4 Regions and standards

`rid-core::hub` maps the region to an **exclusive standard** and applies
message gating:

| Region | Standard | Operator ID required | Notes |
|---|---|---|---|
| AUTO | ASTM F3411-22a | yes | default |
| EUR | ASTM | yes | EASA/EEA |
| FAA | ASTM | yes | USA Part 89 |
| JPN | ASTM | no | MLIT |
| SGP | ASTM | no | CAAS |
| KOR | ASTM | no | KASA |
| CHN | **GB 42590** | no | encoder not implemented yet → ASTM fallback |
| CAN | ASTM | yes | Transport Canada |
| AUS | ASTM | yes | CASA |
| BRA | ASTM | no | ANAC |
| NZL | ASTM | no | CAA NZ |

Encoder status: **only ASTM is implemented**. GB 42590 and FRDID have stubs and
`has_encoder()` returns `false`; the hub falls back to ASTM and reports
`standard_fallback`. The C6 capability matrix also lists GB 42590/FRDID as
supported by the radio stack, but the encoder does not exist yet: this is not a
promise of compliant transmission.

### 4.5 Configuration and NVS

`BspConfig` (in `rid-app/src/config.rs`) contains:

- protocol, UART, baud rate, TX/RX pins;
- region, UAS/operator/self-ID types and values, second Basic ID;
- `tx_modes`, Wi-Fi/BLE channels, power and rates;
- AP SSID/password, web server;
- MAVLink sysid, broadcast on power-up, operator location;
- `options` (bitmask), `lock_level`, LED/DroneCAN/OTA trigger GPIOs;
- auth private key, app password, authorised public keys.

`rid-interface::Config` is the subset used by scheduler/hub; transport/pin
fields stay in the BSP. Persistence uses the NVS namespace `esp_rid` with
stable keys (`uas_id`, `op_id`, `tx_modes`, `lock_lvl`, ...). A factory reset
clears the configuration **while preserving the authorised public keys**.

The web app has a TypeScript copy of the defaults in
`OmniRID-app/app/config/device.ts`; Rust/TS/Vue consistency is manual (there is
no generator or CI drift check yet).

### 4.6 Firmware HTTP API

The firmware is **headless**: it serves JSON only on the AP `192.168.4.1`,
with permissive CORS and `OPTIONS` preflight.

| Endpoint | Methods | Purpose |
|---|---|---|
| `/api/config` | GET, POST | Read/write configuration |
| `/api/status` | GET | Telemetry and runtime state |
| `/api/memory` | GET | Heap totals/free/minimum |
| `/api/capabilities` | GET | Protocols, regions, standards, options, encoders |
| `/api/reset` | POST | Factory reset (preserves keys) |
| `/api/logs` | GET | Log ring buffer |
| `/api/command` | POST | `restart`/`reboot`, `reset`/`factory`, `status` |
| `/api/app/auth/status` | GET | Panel auth state |
| `/api/app/auth` | POST | Password login → session token |
| `/api/app/auth/set` | POST | Set/change app password |
| `/ota` | POST | Firmware upload with SHA-256 and optional signature |

Limits: config body 16 KiB, command/reset 4 KiB, OTA 16 MiB on the proxy side.
Responses use `Content-Type: application/json`, CORS `*`, GET/POST/OPTIONS.

### 4.7 Security and OTA

- **Lock level 0**: open configuration.
- **Lock level 1**: sensitive writes require `X-App-Token` (password session)
  or an Ed25519 `X-Signature`.
- **Lock level 2**: permanent eFuse (irreversible).
- Rate limit: 10 failed attempts / 60 s → HTTP 429.
- App sessions: hardware-random token, expiry, max 4 sessions.
- OTA: mandatory SHA-256, Ed25519 signature at lock ≥ 1, write to the inactive
  partition, reboot only after the response; a failed update keeps the running
  image.
- Known gaps: Secure Boot v2 and Flash Encryption are not enabled by default;
  the Ed25519 private key is stored in NVS in plaintext; the AP starts with an
  empty password.

### 4.8 Per-chip capabilities

| Capability | ESP32 | ESP32-S3 | ESP32-C6 |
|---|---|---|---|
| Wi-Fi | yes | yes | yes |
| BLE 4 legacy | yes | yes | **no** (stack not initialised) |
| BLE 5 extended | no | yes | no |
| Native USB | no | yes | yes |
| NVS / LED / Web / OTA | yes | yes | yes |
| Radio standards | ASTM | ASTM | ASTM + GB 42590 + FRDID* |

\* Radio-stack capability in the matrix only; the implemented encoder is still
ASTM only.

Selection is via Cargo features: `esp32`, `esp32s3` or `esp32c6` (exactly one)
plus `hardware` for the ESP-IDF glue. `bsp-esp32` defaults to `esp32c6`.

### 4.9 Third-party `remoteid` crate (already integrated)

The MIT-licensed `remoteid` crate is **already a dependency** of `out-astm`
(`remoteid = { version = "0.3.2", default-features = false }`), added by its
author Matt Busel in commit `ca88b822` ("feat(out-astm): build the WiFi message
pack with remoteid", 2026-11-21). It is locked to `0.3.2` in both
`OmniRID-firmware/Cargo.lock` and `bsp-esp32/Cargo.lock`.

Current usage is deliberately narrow:

- `out-astm/src/pack.rs` uses `remoteid::MessagePackBuilder` to assemble the
  ASTM message pack (same rules as `odid_message_build_pack` in `wifi.c`);
  per-message encoding still comes from `opendroneid-sys`.
- Tests use `remoteid::MessagePack::parse` / `remoteid::Message` to decode the
  generated bytes in pure Rust, independent of the C encoder (a cross-check,
  not the TX path).

It is **not** used as a receive decoder yet: the `decode`, BLE/Wi-Fi frame
parsing, `Tracker` and DRIP verification APIs are unused. Upstream `remoteid`
is at `0.4.0` (the repo pins `0.3.2`), so a bump is pending. Licensing: MIT is
compatible with AGPL-3.0, but the MIT notice must be preserved in
`THIRD_PARTY_NOTICES` when distribution starts.

---

## 5. Web app (PWA)

### 5.1 Stack and build

- Nuxt 4, Vue 3, `@nuxt/ui`, `@vueuse/nuxt`, Tailwind 4.
- `ssr: false`: static SPA output for GitHub Pages.
- `NUXT_APP_BASE_URL` handles the Pages sub-path.
- Build: `nuxt generate` + `scripts/obfuscate.mjs` (bundle obfuscation; not a
  security measure).
- Package manager: `pnpm@12.4.1`; CI uses Node 22.
- PWA: manifest, service worker, offline page, install banner.
- No source maps in production (client and server).

### 5.2 Pages

Pages are declared in `app/pages.config.ts` with groups, status, connection
requirements and lock level.

| Group | Pages |
|---|---|
| Firmware | `/firmware` |
| Guide | `/guide` |
| Monitor | `/dashboard`, home `/` |
| TX | `/tx/nation-standard-transmission`, `/tx/identity`, `/tx/hardware`, `/tx/memory`, `/tx/security`, `/tx/console`, `/tx/presets`, `/tx/logging` |
| RX (planned) | `/rx/receiver`, `/rx/hardware`, `/rx/memory`, `/rx/security`, `/rx/console`, `/rx/logging` |
| Tools | `/tools/sensors` |

RX pages are marked `planned`; not all functionality is complete. `/guide` is
generated from `app/config/guide.ts` (over 1,700 lines) with rich-text blocks,
tables, flows and code blocks.

### 5.3 Device connection

`useEspConnection` handles:

- device IP (default `192.168.4.1`), connection state, error;
- `wifi` / `usb` / `none` transport;
- telemetry, configuration, OTA, USB flashing;
- panel auth (`X-App-Token`) and Ed25519 signature requests;
- virtual/demo mode for development without hardware.

A **same-origin proxy** `/api/esp/**` is used in development and self-hosting:
it forwards only allowlisted routes/methods, accepts only private IPv4 literals
(anti-SSRF), bounds request/response sizes, applies timeouts and never renders
upstream HTML. The static GitHub Pages build has no proxy: the browser must
call the device directly, but HTTPS→HTTP is blocked as mixed content. Real
device control therefore needs self-hosting with the proxy, or the app served
over HTTP/localhost.

### 5.4 Auth and routing

- `middleware/config-auth.global.ts`: protects `/tx`, `/rx`, `/firmware`,
  `/presets`, `/console`, `/logging` when the device requires auth.
- `middleware/lock-level.global.ts`: page/action gating by lock level.
- `middleware/legacy-redirect.global.ts`: legacy path redirects.
- `plugins/esp-auth.client.ts` and `useSecurityConfirm` handle client-side
  confirmations and tokens.

---

## 6. CI/CD and workflows

### 6.1 Repository workflows

| Workflow | Trigger | What it does |
|---|---|---|
| `pr-checks.yml` | PR to `omnirid-webapp-pwa`, dispatch | App: lint, capability tests, typecheck, build. Firmware: fmt, clippy `-D warnings`, build, test. |
| `esp32-build.yml` | firmware push/PR, dispatch | Host checks + cross-build `esp32`, `esp32s3`, `esp32c6` (Xtensa esp toolchain, RISC-V nightly). |
| `security-audit.yml` | push/PR, schedule, dispatch | `cargo audit` and `cargo deny` (advisories, licenses, bans; `yanked = deny`). |
| `Deploy-OmniRID-app-to-GitHub-Pages.yml` | app push, dispatch | Pages availability check, Nuxt build and deploy. |
| `protocol-updates.yml` | weekly schedule, dispatch | Sync OpenDroneID, MAVLink, DroneCAN; check regulatory pages; open PRs/issues. |
| `release.yml` | push tag `v*` | Generate notes and create the GitHub release. |

Dynamic GitHub workflows: **CodeQL** (code scanning), **GHAS**, **Dependabot**.
They have no YAML file in the repository and must be checked in their respective
settings.

### 6.2 Verified status (2026-12-03)

All 6 repository workflows passed on the current branch:

| Workflow | Result | Run |
|---|---|---|
| PR Checks | success | `47104202068` |
| ESP32 Firmware Cross-Build | success | `47102439933` |
| Security Audit | success | `47102439848` |
| Deploy GitHub Pages | success | `47103593728` |
| Weekly Upstream Sync | success | `47103871447` |
| Release | success | `47104052138` |

Release was tested with a temporary tag; the tag and release were then removed.
There are currently no published releases or tags.

### 6.3 Useful commands

```bash
# Firmware host
cd OmniRID-firmware
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo build --workspace --locked
cargo test --workspace --locked

# App
cd OmniRID-app
pnpm install --frozen-lockfile
pnpm lint
pnpm test:capabilities
pnpm typecheck
pnpm build

# Real cross-builds: see .github/workflows/esp32-build.yml
# (espup for Xtensa, nightly + rust-src for RISC-V)
```

---

## 7. Versioning and release

- `FW_VERSION` in `OmniRID-firmware/firmware/rid-app/src/state.rs` is `v0.3`.
- `appVersion` in `OmniRID-app/app/config/app.ts` is `v0.3`.
- `CHANGELOG.md` uses ISO dates and `## [YYYY‑MM‑DD] – "title"` sections.
- A release is triggered by a `v*` tag; `release.yml` creates the GitHub
  Release.
- The home page loads `CHANGELOG.md` and `TASKS.md` from raw GitHub on the
  `omnirid-webapp-pwa` branch.

---

## 8. Extension recipes

### Add an input protocol

1. Create `inputs/proto-<name>` with `Cargo.toml` and `src/lib.rs`.
2. Implement `GpsSource::sample()` returning an `InputSample`.
3. Add the crate to the workspace members (the `inputs/*` glob covers it).
4. Add the value to `Protocol` in `rid-interface/src/types.rs`.
5. Update detection in `rid-core/src/protocol_detect.rs`.
6. Wire the source in the BSP (UART/USB/CAN) and in the simulator.
7. Add host tests and, if needed, the entry in `/api/capabilities`.

### Add an output/standard

1. Create `outputs/out-<standard>` and implement the encoder.
2. Register it in `rid-core::hub::has_encoder` / dispatch.
3. Add the value to `Standard` and to the region rules.
4. Add a transport to `rid-interface::Transmitter` only for a new physical
   medium; a new standard only needs the hub.
5. Update `capabilities.rs`, the UI and the guide.

### Add a region

1. Add the variant to `Region` and `Region::COUNT`.
2. Add the row to `REGION_RULES` and `REGION_NAMES` (order is mandatory).
3. Update `device.ts` (`RegionCode`, `REGIONS`) and the guide.
4. Add tests in `rid-core::hub` and in the UI.

### Change configuration

Configuration is duplicated in three places that must stay aligned:

- Rust: `rid-app/src/config.rs` (`BspConfig`, defaults);
- TypeScript: `app/config/device.ts` (`DEFAULTS`, `LIMITS`, bitmask);
- UI/guide: `app/pages/*`, `app/config/guide.ts`, `app/config/storage.ts`.

There is no automatic drift check yet: this is a known technical debt.

---

## 9. Known limitations and technical debt

### Features

- **GB 42590 / FRDID**: stubs only; the hub falls back to ASTM.
- **DroneCAN Identity**: not supported; AHRS Solution is.
- **BLE on ESP32-C6**: not implemented, not advertised.
- **BLE 5 Long Range**: S3 only, experimental.
- **RX**: pages and functionality are planned, not complete.
- **`remoteid` version drift**: `out-astm` pins `0.3.2` while upstream is `0.4.0`;
  the crate is used only for Wi-Fi pack assembly and test decoding, not as an
  RX decoder.
- **LoRa / ESP-NOW / SD / geofence**: roadmap, not implemented.
- **Config drift**: no single Rust/TS/Vue generator or CI check.

### Security

- Secure Boot v2 and Flash Encryption are not enabled by default.
- The Ed25519 private key is stored in NVS in plaintext.
- The AP has an empty password by default.
- OTA is validated, but real-device tests are still needed (disconnect,
  rollback, signature provisioning, partition sizing).
- Bundle obfuscation does not protect the client: no secret must end up in the
  app.

### Documentation status

- `README.md` badges/links now point to `omnirid-webapp-pwa`; the AGPL-3.0
  license boundary vs. the GPL-2.0 ArduRemoteID reference is stated explicitly.
- `SECURITY.md`, `OmniRID-app/app/config/guide.ts` and `docs/COMPATIBILITY.md`
  are aligned with the implemented `POST /ota` endpoint (factory + single
  `ota_0`, SHA-256 mandatory, Ed25519 at lock 1, rejected at lock 2, PWA UI pending).
- `docs/COMPATIBILITY.md` is the single source of truth for the per-chip matrix;
  `TASKS.md` §4 now points to it.
- The test count in the README (307) does not match the current `#[test]`
  attributes (~327): use the CI result as the reference.

---

## 10. Glossary

| Term | Meaning |
|---|---|
| **ODID** | Open Drone ID, the open implementation of ASTM F3411. |
| **ASTM F3411-22a** | Remote ID broadcast standard used by the project. |
| **GB 42590** | Chinese standard, encoder not implemented yet. |
| **FRDID** | US FAA standard, encoder not implemented yet. |
| **Basic ID** | Message carrying drone identity (serial, CAA, UUID, session). |
| **Operator ID** | Operator identity. |
| **Self-ID** | Free-text self-identification. |
| **System** | Message with operator location and category. |
| **Location** | Position, altitude, speed, heading. |
| **Auth** | Ed25519 authentication pages. |
| **Lock level** | Write-protection level (0/1/2). |
| **NAN** | Wi-Fi Neighbor Awareness Networking. |
| **BSP** | Board Support Package, hardware glue. |
| **PWA** | Progressive Web App, the static companion app. |
| **Hub** | Router binding region → standard and applying gating. |

---

## 11. Key files to know

| File | Why it matters |
|---|---|
| `OmniRID-firmware/firmware/rid-interface/src/input.rs` | `GpsSource`, `Transmitter`, `InputSample` contracts. |
| `OmniRID-firmware/firmware/rid-interface/src/types.rs` | `Config`, `GpsData`, `Identity`, bitmasks, limits. |
| `OmniRID-firmware/firmware/rid-core/src/scheduler.rs` | Central loop, rates, timeouts, LED. |
| `OmniRID-firmware/firmware/rid-core/src/hub.rs` | Regions, standards, gating. |
| `OmniRID-firmware/firmware/rid-core/src/security.rs` | SHA-256, Ed25519, hex/base64. |
| `OmniRID-firmware/firmware/rid-app/src/config.rs` | `BspConfig` and defaults. |
| `OmniRID-firmware/firmware/rid-app/src/web_config.rs` | Write auth and commands. |
| `OmniRID-firmware/firmware/rid-app/src/ota.rs` | OTA upload validation. |
| `OmniRID-firmware/firmware/app/src/controller.rs` | Config lifecycle + scheduler. |
| `OmniRID-firmware/firmware/app/src/capabilities.rs` | `/api/capabilities` payload. |
| `OmniRID-firmware/outputs/out-astm/src/lib.rs` | ASTM mapping. |
| `OmniRID-firmware/outputs/out-astm/src/wifi.rs` | Beacon/NAN frames. |
| `OmniRID-firmware/outputs/out-astm/src/pack.rs` | Wi-Fi message-pack assembly; uses the external `remoteid` crate. |
| `OmniRID-firmware/outputs/out-astm/src/ble4.rs` | BLE 4 message rotation. |
| `OmniRID-firmware/hardware/bsp-esp32/src/main.rs` | Hardware entry point. |
| `OmniRID-firmware/hardware/bsp-esp32/src/web.rs` | HTTP API and OTA. |
| `OmniRID-firmware/hardware/bsp-esp32/src/caps.rs` | Capability matrix. |
| `OmniRID-app/app/config/device.ts` | App-side defaults/limits. |
| `OmniRID-app/app/config/guide.ts` | Guide content. |
| `OmniRID-app/app/composables/useEspConnection.ts` | Connection, proxy, auth. |
| `OmniRID-app/server/utils/espProxyPolicy.ts` | Proxy allowlist and limits. |
| `OmniRID-app/server/routes/api/esp/[...path].ts` | Anti-SSRF proxy. |
| `.github/workflows/*.yml` | CI/CD pipelines. |

---

## 12. Checklist for a new maintainer

1. Read this document and `README.md`.
2. Check the branch: `git switch omnirid-webapp-pwa`.
3. Verify CI is green on the latest commit.
4. For firmware: start from host tests (`cargo test --workspace --locked`).
5. For the app: `pnpm install --frozen-lockfile`, then lint/test/typecheck/build.
6. Do not expect the static build on GitHub Pages to control the device (mixed
   content): use self-hosting/proxy or local HTTP.
7. Before changing configuration, check the three Rust/TS/Vue places.
8. Never introduce secrets into the app: everything delivered to the browser
   is public.
9. Update `CHANGELOG.md`, `TASKS.md` and the guide when behaviour changes.
10. For a release: tag `v*`, monitor `release.yml`, verify the GitHub Release
    and assets.
