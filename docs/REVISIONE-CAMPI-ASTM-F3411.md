# Revisione campi Remote ID — ASTM F3411-22a

**Data:** 4 dicembre 2026\
**Ambito:** app OmniRID (`OmniRID-app`) e firmware (`OmniRID-firmware`)\
**Riferimento:** audit normativo ASTM F3411-22a fornito dall'utente (master table #1–53)\
**Nota:** analisi tecnica, non consulenza legale.

## 1. Sintesi

- I campi **obbligatori e opzionali che l'utente deve inserire** sono ora presenti nelle pagine `/tx/*`: UAS ID, ID Type, UA Type, Operator ID, Self-ID (testo e Description Type), posizione operatore, secondo Basic ID, classificazione UE e area operativa.
- I campi **System** di classificazione UE (`Classification Region`, `UA Category`, `UA Class`), i campi **Area** e la **chiave privata Ed25519** sono stati collegati da UI fino all'encoder.
- I campi WiFi del punto di accesso (`wifi_ssid`, `wifi_password`, `webserver_en`) sono stati spostati in una sezione della pagina Hardware.
- Restano alcuni campi che dovrebbero essere **generati automaticamente** e che oggi vengono trasmessi a **zero** (stato operativo, tipo posizione operatore, timestamp, accuratezze secondarie). Sono elencati nella sezione 3.

Legenda: ✅ presente e valorizzato · ⚙️ generato/constante · ⚠️ generato ma a zero o incompleto · ❌ mancante · 👤 utente · 🤖 automatico.

## 2. Campi utente — verifica presenza nelle pagine

| # ASTM | Campo | Pagina / controllo | Stato |
|---|---|---|---|
| 3 | ID Type | `/tx/identity` → `id_type` | ✅ |
| 4 | UA Type | `/tx/identity` → `ua_type` | ✅ |
| 5 | UAS ID (istanza 1) | `/tx/identity` → `uas_id` | ✅ |
| 6 | UAS ID (istanza 2) | `/tx/identity` → `uas_id_2` + `id_type_2` + `ua_type_2` | ✅ |
| 7 | Session ID (tipo 4) | `/tx/identity` → `id_type = 4` | ✅ |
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

### 2.1 Campi utente presenti ma con problemi

Nessuno: `ua_type_2` usa ora l'elenco completo `UA_TYPES` e il controllo decorativo `target_fcs` è stato rimosso da `/tx/hardware`.

### 2.2 Campi utente presenti fuori dalla master table ASTM

Questi non sono messaggi ASTM, ma sono necessari al dispositivo:

| Pagina | Campi | Stato |
|---|---|---|
| `/tx/nation-standard-transmission` | region, WiFi Beacon/NAN/BLE4/BLE5, canale WiFi, potenze, rate | ✅ |
| `/tx/hardware` | protocollo FC, baud, UART, pin, MAVLink USB, SysID, DroneCAN, LED, OTA, ritardo avvio, opzioni, **SSID/password AP e web server** | ✅ |
| `/tx/security` | lock level, 5 chiavi pubbliche, **chiave privata Ed25519**, password app | ✅ |

## 3. Campi automatici/generati — revisione

Questi campi **non devono essere compilati dall'utente**: devono essere prodotti dal firmware, dalla telemetria o dall'encoder. La tabella indica cosa succede oggi.

| # | Campo | Origine prevista | Implementazione attuale | Stato |
|---|---|---|---|---|
| 1 | Message Type | Encoder | Impostato dall'encoder C per ogni messaggio | ⚙️ |
| 2 | Protocol Version | Encoder | `ODID_PROTOCOL_VERSION = 2` (F3411-22a) | ⚙️ |
| 8 | Reserved (Basic ID) | Encoder | Zero | ⚙️ |
| 9 | Operational Status | FC/GPS | `d.location.status` non impostato → 0 = Undeclared | ⚠️ |
| 10 | Height Type | Firmware | Non impostato → 0 = sopra decollo | ⚠️ |
| 11 | E/W Direction flag | Encoder | Calcolato da `gps.heading` | ⚙️ |
| 12 | Speed Multiplier flag | Encoder | Calcolato da `gps.speed` | ⚙️ |
| 13 | Track Direction | FC/GPS | `gps.heading` | ⚙️ |
| 14 | Horizontal Speed | FC/GPS | `gps.speed` (Kalman opzionale) | ⚙️ |
| 15 | Vertical Speed | FC/GPS | `gps.speed_vertical`; derivato per MSP/NMEA | ⚙️ |
| 16 | Latitude | FC/GPS | `gps.latitude` (Kalman opzionale) | ⚙️ |
| 17 | Longitude | FC/GPS | `gps.longitude` | ⚙️ |
| 18 | Pressure altitude | FC/GPS | `gps.altitude_baro` | ⚙️ |
| 19 | Geodetic altitude | FC/GPS | `gps.altitude_msl` | ⚙️ |
| 20 | Height | Firmware | `gps.altitude_relative` (derivata dal decollo) | ⚙️ |
| 21 | Horizontal Accuracy | Firmware | `horiz_acc(fix_type, satellites)` | ⚙️ |
| 22 | Vertical Accuracy | Firmware | `vert_acc(fix_type, satellites)` | ⚙️ |
| 23 | Baro Altitude Accuracy | FC/GPS | Non impostata → 0 | ⚠️ |
| 24 | Speed Accuracy | FC/GPS | Non impostata → 0 | ⚠️ |
| 25 | Location Timestamp | GNSS UTC | Non impostato → 0 | ⚠️ |
| 26 | Timestamp Accuracy | GNSS UTC | Non impostata → 0 | ⚠️ |
| 27 | Reserved (Location) | Encoder | Zero | ⚙️ |
| 28 | Auth Type | Firmware | Firma Ed25519 = 1, configurata da `auth_private_key` + opzione auth | ✅ |
| 29 | Page Number | Firmware | Assegnato dal signer | ⚙️ |
| 30 | Last Page Index | Firmware | Assegnato dal signer | ⚙️ |
| 31 | Length | Firmware | Assegnato dal signer | ⚙️ |
| 32 | Auth Timestamp | GNSS UTC | Non impostato → 0 | ⚠️ |
| 33 | Authentication Data | Firmware + chiave | Firma Ed25519; chiave privata configurabile da `/tx/security` | ✅ |
| 36 | Operator Location Type | Firmware | Non copiato in `system.operator_location_type` → sempre 0 (takeoff) | ⚠️ |
| 40 | Area Count | Firmware | Da `identity.area_count` (config) | ✅ |
| 41 | Area Radius | Firmware | Da `identity.area_radius` (config) | ✅ |
| 42 | Area Ceiling | Firmware | Da `identity.area_ceiling` (config) | ✅ |
| 43 | Area Floor | Firmware | Da `identity.area_floor` (config) | ✅ |
| 47 | System Timestamp | GNSS UTC | Non impostato → 0 | ⚠️ |
| 48 | Reserved (System) | Encoder | Zero | ⚙️ |
| 49 | Operator ID Type | Firmware | Costante 0 (`ODID_OPERATOR_ID`) | ⚙️ |
| 51 | Message Size | Encoder | Costante 25 byte | ⚙️ |
| 52 | Number of Messages | Encoder | Contato dal pack builder | ⚙️ |
| 53 | Messages[] | Encoder | Ordine e contenuto del pack | ⚙️ |

### 3.1 Dettaglio dei gap automatici

1. **Operational Status (#9)** — `build_uas_data()` non valorizza `d.location.status`: viene trasmesso `Undeclared`. Andrebbe derivato da `armed`/`gps_valid` (Ground / Airborne / System Failure), come richiesto da FAA/UE.
2. **Operator Location Type (#36)** — il firmware conosce già la sorgente (`state.operator_location_type = 1` con MAVLink), ma non la copia in `d.system.operator_location_type`. Il campo resta 0 = takeoff anche con posizione live.
3. **Timestamp Location/System/Auth (#25, #32, #47)** — nessun percorso UTC/GNSS valorizza i timestamp: restano 0. Senza UTC valido la specifica prevede `0xFFFF`/unknown, non zero.
4. **Accuratezze secondarie (#23, #24, #26)** — baro, speed e timestamp accuracy restano 0 (unknown) perché non vengono calcolate né lette dal FC.
5. **Height Type (#10)** — resta 0 (sopra decollo), coerente con `height` relativo, ma non viene scelto in base alla sorgente.

## 4. Campi utente aggiunti — dettaglio implementazione

| Priorità | Campo | Posizione UI | Implementazione |
|---|---|---|---|
| Alta | Self-ID Description Type (#34) | `/tx/identity`, sezione *Operator identity* | Select `self_id_desc_type` 0=Text, 1=Emergency, 2=Extended status. Il valore è usato da `build_uas_data()` anche per il Self-ID configurato (non solo MAVLink). |
| Alta | Classification Region (#37) | `/tx/identity`, sezione *EU classification and operating area* | Select `classification_type` 0=Undeclared, 1=European Union. |
| Alta | UA Category (#44) | idem | Select `ua_category` 0=Undeclared, 1=Open, 2=Specific, 3=Certified. |
| Alta | UA Class (#45) | idem | Select `ua_class` 0=Undeclared, 1=C0 … 7=C6. |
| Alta | Chiave privata Ed25519 (#33) | `/tx/security`, sezione *Broadcast authentication* | Textarea `auth_private_key` (PEM PKCS#8, max 512 caratteri). Non viene letta indietro dal firmware: lasciarla vuota per conservare quella già memorizzata. |
| Media | Area Count/Radius/Ceiling/Floor (#40–43) | `/tx/identity`, sezione *EU classification and operating area* | Campi numerici opzionali, validati (`radius` 0–2550 m, altitudini −1000…31767.5 m) e propagati fino a `SystemData`. |
| Media | `ua_type_2` completo | `/tx/identity` | Ora usa l'elenco completo `UA_TYPES`. |
| Media | WiFi SSID / Password / Web Server | `/tx/hardware`, sezione *Configuration access point* | `wifi_ssid`, `wifi_password`, `webserver_en` sono inviati in `mapPayload` e ricaricati da `/api/config`. |
| Bassa | `target_fcs` | `/tx/hardware` | Controllo decorativo rimosso. |

## 5. Note di conformità per regione

Queste non sono campi mancanti, ma discrepanze tra UI/validazione e audit:

- **USA / NAN**: l'app permette WiFi NAN se WiFi Beacon è attivo, ma l'audit indica NAN non ammesso negli USA. Aggiungere un avviso/blocco quando `region = FAA`.
- **Giappone**: l'app non richiede né configura l'autenticazione AES-128-CCM richiesta dal JP; l'unica auth disponibile è Ed25519 con Auth Type 1, non il tipo 3 giapponese.
- **Cina**: `CHN` seleziona GB 42590 ma `encoderReady: false`; il firmware fa fallback ad ASTM. Questo è già segnalato come warning, ma non è conforme a GB 46750-2025.
- **UE**: `Classification Region`, `UA Category` e `UA Class` sono ora dichiarabili da `/tx/identity`.

## 6. File di riferimento

- `OmniRID-app/app/config/device.ts` — tipi, default, validazione, costanti enum.
- `OmniRID-app/app/config/storage.ts` — elenco chiavi NVS (incluse le nuove chiavi).
- `OmniRID-app/app/config/guide.ts` — riferimento parametri REST (51 parametri).
- `OmniRID-app/app/pages/tx/identity.vue` — Basic ID, Operator, Self-ID, classificazione UE e area.
- `OmniRID-app/app/pages/tx/nation-standard-transmission.vue` — regione e radio.
- `OmniRID-app/app/pages/tx/hardware.vue` — FC, opzioni, DroneCAN, LED, boot, access point.
- `OmniRID-app/app/pages/tx/security.vue` — lock level, chiavi pubbliche, chiave privata Ed25519, password app.
- `OmniRID-firmware/firmware/rid-interface/src/types.rs` — `Config`, `Identity` con i campi System.
- `OmniRID-firmware/firmware/rid-app/src/config.rs` — `BspConfig`, inclusi chiave privata e campi System.
- `OmniRID-firmware/firmware/rid-app/src/json.rs` — parsing/serializzazione `/api/config`.
- `OmniRID-firmware/firmware/rid-app/src/nvs.rs` — persistenza delle nuove chiavi.
- `OmniRID-firmware/firmware/app/src/controller.rs` — mapping `BspConfig` → `Config`.
- `OmniRID-firmware/firmware/rid-core/src/scheduler.rs` — identità e posizione operatore.
- `OmniRID-firmware/outputs/out-astm/src/lib.rs` — `build_uas_data()`: mapping dei campi ASTM.

## 7. Checklist operativa

- [x] Aggiungere `self_id_desc_type` alla pagina Identity e al payload.
- [x] Aggiungere `classification_type`, `ua_category`, `ua_class` alla configurazione System.
- [x] Collegare `auth_private_key` alla pagina Security e a `/api/config`.
- [x] Correggere le opzioni di `ua_type_2`.
- [x] Aggiungere la sezione Access Point nella pagina Hardware e rimuovere il `PageId 'ap'`.
- [x] Aggiungere i campi Area Count/Radius/Ceiling/Floor e propagarli all'encoder.
- [x] Rimuovere `target_fcs` dalla pagina Hardware.
- [ ] Valorizzare `location.status` da armed/fix.
- [ ] Copiare `operator_location_type` in `d.system.operator_location_type`.
- [ ] Valorizzare i timestamp da GNSS UTC o usare `0xFFFF` quando non disponibili.
- [ ] Calcolare o leggere baro/speed/timestamp accuracy.
- [ ] Aggiungere il blocco/avviso NAN per la regione FAA.
