# Kontrak Komunikasi MQTT v1.0 (Kelas 5A ↔ Kelas 5C)

- **Proyek:** Platform Cloud E-Nose Ops 5C — Dataset D3 (*Gas Sensor Array Under Dynamic Gas Mixtures*, UCI DOI: `10.24432/C5WP4C`)
- **Versi Skema:** `1.0`
- **Tenant:** `g00-5a5c`
- **Perangkat Aktif (Demo):** `g00-b01` (ESP32-S3, `fw_version: 1.6.0`)
- **Terakhir Diperbarui:** 24 Desember 2026

## 1. Konfigurasi Broker
- **Host:** `broker.emqx.io`
- **Port:** `1883` (TCP, MQTT v3.1.1 / v5.0)
- **Format Waktu:** UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SSZ`)

## 2. Pola & Daftar Topik MQTT
Pola lima segmen:
`iot5/{tenant}/{device_id}/{kategori}/{subtopik}`

| Subtopik | Arah | QoS | Retained | Keterangan |
| :--- | :--- | :---: | :---: | :--- |
| `telemetry/inference` | 5A → 5C | 1 | Tidak | Hasil prediksi kadar gas D3 (disimpan ke koleksi `telemetry_inference`) |
| `telemetry/raw` | 5A → 5C | 0 | Tidak | Pembacaan mentah kanal sensor (dibatasi laju di perangkat) |
| `telemetry/health` | 5A → 5C | 1 | Tidak | Status kesehatan perangkat (heap, RSSI, uptime, versi FW, slot aktif) |
| `event/alarm` | 5A → 5C | 1 | Tidak | Pemicu alarm saat melampaui ambang batas gas (koleksi `alarms`) |
| `state/online` | 5A → 5C | 1 | Ya | Status koneksi 3 keadaan: `online`, `shutdown`, atau `will` (LWT) |

## 3. Skema Payload `telemetry/inference` (v1.0)
```json
{
  "schema_version": "1.0",
  "device_id": "g00-b01",
  "msg_id": "g00-b01-29799691-000108",
  "ts": "2026-12-23T11:12:53Z",
  "ts_sync": true,
  "uptime_ms": 867452,
  "fw_version": "1.6.0",
  "mode": "replay",
  "synthetic": false,
  "model_id": "P3-ethylene_CO-v1",
  "model_sha256": "e47374b98f7b73d7fd415510ffd5d048cd3c10cce0110a09b8bebdc84e0e6140",
  "tugas": "regresi",
  "nilai": {
    "gas_companion_ppm": 18.429,
    "ethylene_ppm": 4.261
  },
  "nilai_satuan": "ppm",
  "latensi_inferensi_us": 347,
  "sumber_cuplikan": "D3:ethylene_CO:vektor086",
  "di_luar_rentang": false
}
