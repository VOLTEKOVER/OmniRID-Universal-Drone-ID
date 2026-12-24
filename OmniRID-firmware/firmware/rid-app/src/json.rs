//! Web configuration JSON parsing and serialization.
//!
//! Per-field validation leaves absent or wrong-typed values unchanged and
//! enforces numeric ranges. Float precision is preserved by formatting values
//! before wrapping them in `serde_json::Number`; serialized strings are escaped
//! for API consumers.

use alloc::format;
use alloc::string::String;
use rid_interface::{Protocol, Region, MAX_KEY_LEN, MAX_STR_LEN, NUM_KEYS};
use serde_json::{Map, Value};

use crate::config::{cstr, BspConfig, AUTH_KEY_MAX_LEN};

/// Region names in `rid_interface::Region` order.
const REGION_NAMES: [&str; Region::COUNT] = [
    "AUTO", "EUR", "FAA", "JPN", "SGP", "KOR", "CHN", "CAN", "AUS", "BRA", "NZL",
];

pub fn region_name(r: Region) -> &'static str {
    REGION_NAMES.get(r as usize).copied().unwrap_or("?")
}

/// Case-insensitive region name lookup.
pub fn parse_region_name(s: &str) -> Option<Region> {
    for (r, name) in REGION_NAMES.iter().enumerate() {
        if s.eq_ignore_ascii_case(name) {
            return Region::from_raw(r as u8);
        }
    }
    None
}

/// Applies a config JSON document to `cfg`, returning `false` if parsing fails.
pub fn apply_json(cfg: &mut BspConfig, json: &str) -> bool {
    let Some(Value::Object(root)) = serde_json::from_str(json).ok() else {
        return false;
    };

    // cJSON string copy: `strncpy(dst, s, cap)` + NUL at `cap` (zero-pads).
    let short = |dst: &mut [u8], s: &str, cap: usize| {
        let bytes = s.as_bytes();
        let n = bytes.len().min(cap);
        dst[..n].copy_from_slice(&bytes[..n]);
        dst[n..].fill(0);
    };

    // cJSON `valueint` = (int)valuedouble (truncation toward zero).
    // JSON booleans are also accepted as 0/1, so flag fields sent as
    // `true`/`false` are not silently ignored (serde_json booleans have no
    // f64 representation, so `as_f64` would drop them).
    let int = |k: &str| -> Option<i64> {
        match root.get(k) {
            Some(Value::Bool(b)) => Some(i64::from(*b)),
            other => other.and_then(Value::as_f64).map(|f| f as i64),
        }
    };
    // cJSON `valuedouble`.
    let dbl = |k: &str| -> Option<f64> { root.get(k).and_then(Value::as_f64) };
    // cJSON string items (`cJSON_IsString`).
    let str_ = |k: &str| -> Option<&str> { root.get(k).and_then(Value::as_str) };

    if let Some(s) = str_("uas_id") {
        short(&mut cfg.uas_id, s, MAX_STR_LEN);
    }
    if let Some(s) = str_("operator_id") {
        short(&mut cfg.operator_id, s, MAX_STR_LEN);
    }
    if let Some(s) = str_("self_id_text") {
        short(&mut cfg.self_id_text, s, MAX_STR_LEN);
    }
    if let Some(s) = str_("uas_id_2") {
        short(&mut cfg.uas_id_2, s, MAX_STR_LEN);
    }

    if let Some(v) = int("self_id_desc_type") {
        if (0..=2).contains(&v) {
            cfg.self_id_desc_type = v as u8;
        }
    }
    if let Some(v) = int("classification_type") {
        if (0..=7).contains(&v) {
            cfg.classification_type = v as u8;
        }
    }
    if let Some(v) = int("ua_category") {
        if (0..=15).contains(&v) {
            cfg.ua_category = v as u8;
        }
    }
    if let Some(v) = int("ua_class") {
        if (0..=15).contains(&v) {
            cfg.ua_class = v as u8;
        }
    }
    if let Some(v) = int("area_count") {
        if (0..=u16::MAX as i64).contains(&v) {
            cfg.area_count = v as u16;
        }
    }
    if let Some(v) = int("area_radius") {
        if (0..=2550).contains(&v) {
            cfg.area_radius = v as u16;
        }
    }
    if let Some(v) = dbl("area_ceiling") {
        if (-1000.0..=31767.5).contains(&v) {
            cfg.area_ceiling = v as f32;
        }
    }
    if let Some(v) = dbl("area_floor") {
        if (-1000.0..=31767.5).contains(&v) {
            cfg.area_floor = v as f32;
        }
    }

    if let Some(v) = int("id_type") {
        cfg.id_type = v as u8;
    }
    if let Some(v) = int("ua_type") {
        cfg.ua_type = v as u8;
    }
    if let Some(v) = int("id_type_2") {
        cfg.id_type_2 = v as u8;
    }
    if let Some(v) = int("ua_type_2") {
        cfg.ua_type_2 = v as u8;
    }

    if let Some(v) = int("protocol") {
        // The C maps 1..=4 to MAVLINK/MSP/NMEA/NONE, everything else to AUTO.
        cfg.protocol = match v {
            1 => Protocol::Mavlink,
            2 => Protocol::Msp,
            3 => Protocol::Nmea,
            4 => Protocol::None,
            _ => Protocol::Auto,
        };
    }

    if let Some(v) = int("region") {
        if (0..=Region::Nzl as i64).contains(&v) {
            cfg.region = Region::from_raw(v as u8).unwrap_or(Region::Auto);
        }
    } else if let Some(s) = str_("region") {
        if let Some(r) = parse_region_name(s) {
            cfg.region = r;
        }
    }

    if let Some(v) = int("tx_modes") {
        cfg.tx_modes = v as u8;
    }
    if let Some(v) = int("wifi_channel") {
        if (1..=13).contains(&v) {
            cfg.wifi_channel = v as u8;
        }
    }
    if let Some(v) = int("webserver_en") {
        cfg.webserver_en = v as u8;
    }
    if let Some(v) = int("mavlink_sysid") {
        cfg.mavlink_sysid = v as u8;
    }
    if let Some(v) = int("bcast_powerup") {
        cfg.bcast_powerup = v as u8;
    }
    if let Some(v) = int("options") {
        cfg.options = v as u16;
    }

    if let Some(v) = int("lock_level") {
        if v >= 2 {
            // The C burns the eFuse here (one-time permanent lock). That is a
            // hardware step owned by the BSP chip layer; the config value is
            // forced to 2 exactly like the C.
            cfg.lock_level = 2;
        } else if v >= 1 {
            cfg.lock_level = v as i8;
        } else {
            cfg.lock_level = 0;
        }
    }

    if let Some(v) = int("led_r_gpio") {
        cfg.led_r_gpio = v as i8;
    }
    if let Some(v) = int("led_g_gpio") {
        cfg.led_g_gpio = v as i8;
    }
    if let Some(v) = int("led_b_gpio") {
        cfg.led_b_gpio = v as i8;
    }

    if let Some(v) = int("uart_port") {
        cfg.uart_port = v as u8;
    }
    if let Some(v) = int("tx_pin") {
        cfg.tx_pin = v as u8;
    }
    if let Some(v) = int("rx_pin") {
        cfg.rx_pin = v as u8;
    }

    if let Some(v) = int("baud_rate") {
        if v > 0 {
            cfg.baud_rate = v as u32;
        }
    }

    if let Some(v) = dbl("wifi_power_dbm") {
        if (2.0..=20.0).contains(&v) {
            cfg.wifi_power_dbm = v as f32;
        }
    }
    if let Some(v) = dbl("wifi_bcn_rate_hz") {
        if (0.0..=5.0).contains(&v) {
            cfg.wifi_bcn_rate_hz = v as f32;
        }
    }
    if let Some(v) = dbl("wifi_nan_rate_hz") {
        if (0.0..=5.0).contains(&v) {
            cfg.wifi_nan_rate_hz = v as f32;
        }
    }
    if let Some(v) = dbl("ble4_rate_hz") {
        if (0.0..=5.0).contains(&v) {
            cfg.ble4_rate_hz = v as f32;
        }
    }
    if let Some(v) = dbl("ble4_power_dbm") {
        if (-27.0..=18.0).contains(&v) {
            cfg.ble4_power_dbm = v as f32;
        }
    }
    if let Some(v) = dbl("ble5_rate_hz") {
        if (0.0..=5.0).contains(&v) {
            cfg.ble5_rate_hz = v as f32;
        }
    }
    if let Some(v) = dbl("ble5_power_dbm") {
        if (-27.0..=18.0).contains(&v) {
            cfg.ble5_power_dbm = v as f32;
        }
    }

    if let Some(v) = dbl("operator_lat") {
        cfg.operator_lat = v;
    }
    if let Some(v) = dbl("operator_lon") {
        cfg.operator_lon = v;
    }
    if let Some(v) = dbl("operator_alt") {
        cfg.operator_alt = v as f32;
    }

    if let Some(s) = str_("wifi_ssid") {
        short(&mut cfg.wifi_ssid, s, MAX_STR_LEN);
    }
    if let Some(s) = str_("wifi_password") {
        short(&mut cfg.wifi_password, s, MAX_STR_LEN);
    }

    if let Some(v) = int("dronecan_rx_gpio") {
        cfg.dronecan_rx_gpio = v as i8;
    }
    if let Some(v) = int("dronecan_tx_gpio") {
        cfg.dronecan_tx_gpio = v as i8;
    }
    if let Some(v) = int("dronecan_bitrate") {
        if v > 0 {
            cfg.dronecan_bitrate = v as u32;
        }
    }

    if let Some(v) = int("mavlink_usb_enable") {
        cfg.mavlink_usb_enable = v != 0;
    }

    if let Some(v) = int("ota_trigger_gpio") {
        cfg.ota_trigger_gpio = v as i8;
    }

    if let Some(v) = int("start_delay_ms") {
        if v >= 0 {
            cfg.start_delay_ms = v as u32;
        }
    }

    if let Some(s) = str_("auth_private_key") {
        let bytes = s.as_bytes();
        let n = bytes.len().min(AUTH_KEY_MAX_LEN - 1);
        cfg.auth_private_key[..n].copy_from_slice(&bytes[..n]);
        cfg.auth_private_key[n..].fill(0);
    }

    for i in 1..=NUM_KEYS {
        let key = format!("public_key_{}", i);
        if let Some(s) = str_(&key) {
            let bytes = s.as_bytes();
            let n = bytes.len().min(MAX_KEY_LEN);
            let dst = &mut cfg.public_keys[i - 1];
            dst[..n].copy_from_slice(&bytes[..n]);
            dst[n..].fill(0);
        }
    }

    true
}

/// Serializes `c` to the JSON served by `/api/config`. Port of
/// `config_to_json()`. The field order and the `%.1f`/`%.6f` formatting of
/// the C are preserved; string values are escaped (a fix over cJSON, which
/// emitted them raw).
pub fn config_to_json(c: &BspConfig) -> String {
    let mut m = Map::new();

    m.insert("protocol".into(), Value::from(c.protocol as u8));
    m.insert("region".into(), Value::from(region_name(c.region)));
    m.insert("uas_id".into(), Value::from(cstr(&c.uas_id)));
    m.insert("id_type".into(), Value::from(c.id_type));
    m.insert("ua_type".into(), Value::from(c.ua_type));
    m.insert("operator_id".into(), Value::from(cstr(&c.operator_id)));
    m.insert("self_id_text".into(), Value::from(cstr(&c.self_id_text)));
    m.insert("uas_id_2".into(), Value::from(cstr(&c.uas_id_2)));
    m.insert("id_type_2".into(), Value::from(c.id_type_2));
    m.insert("ua_type_2".into(), Value::from(c.ua_type_2));
    m.insert("self_id_desc_type".into(), Value::from(c.self_id_desc_type));
    m.insert(
        "classification_type".into(),
        Value::from(c.classification_type),
    );
    m.insert("ua_category".into(), Value::from(c.ua_category));
    m.insert("ua_class".into(), Value::from(c.ua_class));
    m.insert("area_count".into(), Value::from(c.area_count));
    m.insert("area_radius".into(), Value::from(c.area_radius));
    m.insert("area_ceiling".into(), num1(c.area_ceiling as f64));
    m.insert("area_floor".into(), num1(c.area_floor as f64));
    m.insert("tx_modes".into(), Value::from(c.tx_modes));
    m.insert("wifi_channel".into(), Value::from(c.wifi_channel));
    m.insert("wifi_power_dbm".into(), num1(c.wifi_power_dbm as f64));
    m.insert("wifi_bcn_rate_hz".into(), num1(c.wifi_bcn_rate_hz as f64));
    m.insert("wifi_nan_rate_hz".into(), num1(c.wifi_nan_rate_hz as f64));
    m.insert("ble4_rate_hz".into(), num1(c.ble4_rate_hz as f64));
    m.insert("ble4_power_dbm".into(), num1(c.ble4_power_dbm as f64));
    m.insert("ble5_rate_hz".into(), num1(c.ble5_rate_hz as f64));
    m.insert("ble5_power_dbm".into(), num1(c.ble5_power_dbm as f64));
    m.insert("wifi_ssid".into(), Value::from(cstr(&c.wifi_ssid)));
    m.insert("wifi_password".into(), Value::from(cstr(&c.wifi_password)));
    m.insert("webserver_en".into(), Value::from(c.webserver_en));
    m.insert("baud_rate".into(), Value::from(c.baud_rate));
    m.insert("mavlink_sysid".into(), Value::from(c.mavlink_sysid));
    m.insert("bcast_powerup".into(), Value::from(c.bcast_powerup));
    m.insert("operator_lat".into(), num6(c.operator_lat));
    m.insert("operator_lon".into(), num6(c.operator_lon));
    m.insert("operator_alt".into(), num1(c.operator_alt as f64));
    m.insert("options".into(), Value::from(c.options));
    m.insert("lock_level".into(), Value::from(c.lock_level));
    m.insert("led_r_gpio".into(), Value::from(c.led_r_gpio));
    m.insert("led_g_gpio".into(), Value::from(c.led_g_gpio));
    m.insert("led_b_gpio".into(), Value::from(c.led_b_gpio));
    m.insert("uart_port".into(), Value::from(c.uart_port));
    m.insert("tx_pin".into(), Value::from(c.tx_pin));
    m.insert("rx_pin".into(), Value::from(c.rx_pin));
    m.insert("dronecan_rx_gpio".into(), Value::from(c.dronecan_rx_gpio));
    m.insert("dronecan_tx_gpio".into(), Value::from(c.dronecan_tx_gpio));
    m.insert("dronecan_bitrate".into(), Value::from(c.dronecan_bitrate));
    m.insert(
        "mavlink_usb_enable".into(),
        Value::from(c.mavlink_usb_enable),
    );
    m.insert("ota_trigger_gpio".into(), Value::from(c.ota_trigger_gpio));
    m.insert("start_delay_ms".into(), Value::from(c.start_delay_ms));
    for i in 1..=NUM_KEYS {
        m.insert(
            format!("public_key_{}", i),
            Value::from(cstr(&c.public_keys[i - 1])),
        );
    }

    serde_json::to_string(&Value::Object(m)).expect("BspConfig serialization")
}

/// A JSON number pre-formatted with `%.1f`, matching the C `snprintf` output.
pub(crate) fn num1(v: f64) -> Value {
    let n = format!("{:.1}", v);
    Value::Number(serde_json::from_str(&n).expect("formatted JSON number"))
}

/// A JSON number pre-formatted with `%.6f`, matching the C `snprintf` output.
pub(crate) fn num6(v: f64) -> Value {
    let n = format!("{:.6}", v);
    Value::Number(serde_json::from_str(&n).expect("formatted JSON number"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rid_interface::fixed_str;

    #[test]
    fn apply_json_basic_fields() {
        let mut c = BspConfig::default();
        let ok = apply_json(
            &mut c,
            r#"{"uas_id":"NEO-X-77","operator_id":"OP-ROMA","id_type":1,"ua_type":2,
                "wifi_channel":11,"wifi_power_dbm":12.5,"baud_rate":115200,
                "region":"jpn","protocol":3,"mavlink_usb_enable":1}"#,
        );
        assert!(ok);
        assert_eq!(cstr(&c.uas_id), "NEO-X-77");
        assert_eq!(cstr(&c.operator_id), "OP-ROMA");
        assert_eq!(c.id_type, 1);
        assert_eq!(c.ua_type, 2);
        assert_eq!(c.wifi_channel, 11);
        assert_eq!(c.wifi_power_dbm, 12.5);
        assert_eq!(c.baud_rate, 115200);
        assert_eq!(c.region, Region::Jpn);
        assert_eq!(c.protocol, Protocol::Nmea);
        assert!(c.mavlink_usb_enable);
    }

    #[test]
    fn apply_json_accepts_bool_flags() {
        let mut c = BspConfig::default();
        assert!(apply_json(
            &mut c,
            r#"{"webserver_en":false,"mavlink_usb_enable":true,"bcast_powerup":true}"#,
        ));
        assert_eq!(c.webserver_en, 0);
        assert!(c.mavlink_usb_enable);
        assert_eq!(c.bcast_powerup, 1);
        // Numbers keep working as before.
        assert!(apply_json(&mut c, r#"{"webserver_en":1}"#));
        assert_eq!(c.webserver_en, 1);
    }

    #[test]
    fn apply_json_protocol_and_region_rules() {
        let mut c = BspConfig::default();
        assert!(apply_json(&mut c, r#"{"protocol":4}"#));
        assert_eq!(c.protocol, Protocol::None);
        assert!(apply_json(&mut c, r#"{"protocol":9}"#));
        assert_eq!(c.protocol, Protocol::Auto);
        assert!(apply_json(&mut c, r#"{"protocol":0}"#));
        assert_eq!(c.protocol, Protocol::Auto);
        assert!(apply_json(&mut c, r#"{"protocol":"mavlink"}"#));
        assert_eq!(c.protocol, Protocol::Auto);

        // Region number in range, then out of range (left unchanged).
        assert!(apply_json(&mut c, r#"{"region":6}"#));
        assert_eq!(c.region, Region::Chn);
        assert!(apply_json(&mut c, r#"{"region":42}"#));
        assert_eq!(c.region, Region::Chn);
        // Region string, case-insensitive; unknown name left unchanged.
        assert!(apply_json(&mut c, r#"{"region":"nzl"}"#));
        assert_eq!(c.region, Region::Nzl);
        assert!(apply_json(&mut c, r#"{"region":"XXX"}"#));
        assert_eq!(c.region, Region::Nzl);
    }

    #[test]
    fn apply_json_rejects_out_of_range() {
        let mut c = BspConfig::default();
        assert!(apply_json(
            &mut c,
            r#"{"wifi_channel":0,"wifi_channel2":14,"baud_rate":-5,
                "wifi_power_dbm":25,"wifi_power_dbm_low":1.9,"ble4_power_dbm":-30}"#,
        ));
        assert_eq!(c.wifi_channel, 6);
        assert_eq!(c.baud_rate, 57600);
        assert_eq!(c.wifi_power_dbm, 20.0);
        assert_eq!(c.ble4_power_dbm, 18.0);

        // Boundaries are accepted.
        assert!(apply_json(
            &mut c,
            r#"{"wifi_channel":13,"wifi_power_dbm":2.0,"baud_rate":1,"ble4_power_dbm":-27}"#,
        ));
        assert_eq!(c.wifi_channel, 13);
        assert_eq!(c.wifi_power_dbm, 2.0);
        assert_eq!(c.baud_rate, 1);
        assert_eq!(c.ble4_power_dbm, -27.0);
    }

    #[test]
    fn apply_json_truncates_strings() {
        let mut c = BspConfig::default();
        let long = "x".repeat(50);
        assert!(apply_json(&mut c, &format!(r#"{{"uas_id":"{}"}}"#, long)));
        assert_eq!(cstr(&c.uas_id), "x".repeat(50));
    }

    #[test]
    fn apply_json_lock_level() {
        let mut c = BspConfig::default();
        assert!(apply_json(&mut c, r#"{"lock_level":2}"#));
        assert_eq!(c.lock_level, 2);
        assert!(apply_json(&mut c, r#"{"lock_level":9}"#));
        assert_eq!(c.lock_level, 2);
        assert!(apply_json(&mut c, r#"{"lock_level":1}"#));
        assert_eq!(c.lock_level, 1);
        assert!(apply_json(&mut c, r#"{"lock_level":0}"#));
        assert_eq!(c.lock_level, 0);
        assert!(apply_json(&mut c, r#"{"lock_level":-1}"#));
        assert_eq!(c.lock_level, 0);
    }

    #[test]
    fn apply_json_public_keys() {
        let mut c = BspConfig::default();
        assert!(apply_json(
            &mut c,
            r#"{"public_key_1":"0123456789abcdef","public_key_5":"pk5"}"#,
        ));
        assert_eq!(cstr(&c.public_keys[0]), "0123456789abcdef");
        assert_eq!(cstr(&c.public_keys[4]), "pk5");
        assert_eq!(cstr(&c.public_keys[1]), "");
    }

    #[test]
    fn apply_json_system_classification_and_area() {
        let mut c = BspConfig::default();
        assert!(apply_json(
            &mut c,
            r#"{"self_id_desc_type":1,"classification_type":1,"ua_category":2,
                "ua_class":3,"area_count":4,"area_radius":500,
                "area_ceiling":120.5,"area_floor":10.0}"#,
        ));
        assert_eq!(c.self_id_desc_type, 1);
        assert_eq!(c.classification_type, 1);
        assert_eq!(c.ua_category, 2);
        assert_eq!(c.ua_class, 3);
        assert_eq!(c.area_count, 4);
        assert_eq!(c.area_radius, 500);
        assert_eq!(c.area_ceiling, 120.5);
        assert_eq!(c.area_floor, 10.0);

        // Out-of-range values are ignored, leaving the previous value.
        assert!(apply_json(
            &mut c,
            r#"{"self_id_desc_type":9,"classification_type":9,"ua_category":99,
                "ua_class":99,"area_count":-1,"area_radius":3000,
                "area_ceiling":40000.0,"area_floor":-2000.0}"#,
        ));
        assert_eq!(c.self_id_desc_type, 1);
        assert_eq!(c.classification_type, 1);
        assert_eq!(c.ua_category, 2);
        assert_eq!(c.ua_class, 3);
        assert_eq!(c.area_count, 4);
        assert_eq!(c.area_radius, 500);
        assert_eq!(c.area_ceiling, 120.5);
        assert_eq!(c.area_floor, 10.0);
    }

    #[test]
    fn apply_json_bad_document() {
        let mut c = BspConfig::default();
        assert!(!apply_json(&mut c, "{not json"));
        assert!(!apply_json(&mut c, "[1,2,3]"));
        assert!(!apply_json(&mut c, r#""just a string""#));
        assert!(!apply_json(&mut c, "42"));
        assert_eq!(c, BspConfig::default());
    }

    #[test]
    fn config_to_json_default_format() {
        let out = config_to_json(&BspConfig::default());
        assert!(
            out.starts_with(
                "{\"protocol\":255,\"region\":\"AUTO\",\"uas_id\":\"ESP32-RID-001\",\"id_type\":1"
            ),
            "{}",
            out
        );
        assert!(out.contains("\"operator_lat\":0.000000"), "{}", out);
        assert!(out.contains("\"operator_lon\":0.000000"), "{}", out);
        assert!(out.contains("\"wifi_power_dbm\":20.0"), "{}", out);
        assert!(out.contains("\"start_delay_ms\":10000"), "{}", out);
        assert!(out.contains("\"mavlink_usb_enable\":false"), "{}", out);
        assert!(out.ends_with('}'), "{}", out);

        let v: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["uas_id"], "ESP32-RID-001");
        assert_eq!(v["wifi_channel"], 6);
        assert_eq!(v["region"], "AUTO");
    }

    #[test]
    fn config_to_json_float_precision() {
        let c = BspConfig {
            operator_lat: 45.304,
            operator_lon: 9.2123,
            operator_alt: 123.4,
            wifi_power_dbm: 17.5,
            ..BspConfig::default()
        };
        let out = config_to_json(&c);
        assert!(out.contains("\"operator_lat\":45.304000"), "{}", out);
        assert!(out.contains("\"operator_lon\":9.212300"), "{}", out);
        assert!(out.contains("\"operator_alt\":123.4"), "{}", out);
        assert!(out.contains("\"wifi_power_dbm\":17.5"), "{}", out);
    }

    #[test]
    fn config_json_roundtrip() {
        let c = BspConfig {
            protocol: Protocol::Nmea,
            region: Region::Chn,
            uas_id: fixed_str("RT-42"),
            operator_id: fixed_str("OP-TEST"),
            self_id_text: fixed_str("hello world"),
            ua_type: 4,
            id_type: 5,
            wifi_channel: 1,
            wifi_power_dbm: 3.5,
            wifi_bcn_rate_hz: 0.5,
            ble4_power_dbm: -10.0,
            operator_lat: 41.9,
            operator_lon: 12.5,
            operator_alt: 99.5,
            baud_rate: 230400,
            mavlink_sysid: 7,
            start_delay_ms: 2000,
            ..BspConfig::default()
        };

        let out = config_to_json(&c);
        let mut restored = BspConfig::default();
        assert!(apply_json(&mut restored, &out));
        assert_eq!(restored, c);
    }

    #[test]
    fn config_to_json_escapes_strings() {
        let c = BspConfig {
            wifi_password: fixed_str("pa\"ss\\word"),
            ..BspConfig::default()
        };
        let out = config_to_json(&c);
        let v: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["wifi_password"], "pa\"ss\\word");
    }
}
