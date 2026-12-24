```markdown
# Kontrak Pembaruan Firmware OTA v1.0 (Kelas 5A ↔ Kelas 5C)

- **Proyek:** Platform Cloud E-Nose Ops 5C — Dataset D3
- **Tenant:** `g00-5a5c`
- **Penyimpanan Biner:** Azure Blob Storage (container firmware `.bin` + verifikasi SHA-256)
- **Terakhir Diperbarui:** 24 Desember 2026

## 1. Topik MQTT OTA
Pola: `iot5/g00-5a5c/{device_id}/ota/{subtopik}`

| Subtopik | Arah | QoS | Peran |
| :--- | :--- | :---: | :--- |
| `ota/offer` | 5C → 5A | 1 | Publikasi manifes firmware baru (ID kampanye, versi, ukuran, SHA-256, jumlah potongan) |
| `ota/chunk` | 5C → 5A | 1 | Pengiriman potongan biner `.bin` tersandi **Base64** (maks. **1024 byte** mentah per potongan) |
| `ota/status` | 5A → 5C | 1 | Laporan transisi 10 keadaan mesin OTA dari perangkat |
| `ota/ack` | 5A → 5C | 1 | Konfirmasi penerimaan dan kecocokan hash per potongan dari perangkat |

## 2. Format Manifes (`ota/offer`)
```json
{
  "campaign_id": "ota-8fc833c3",
  "fw_version": "1.6.0",
  "version_code": 10600,
  "size_bytes": 1048576,
  "chunk_size": 1024,
  "total_chunks": 1024,
  "sha256": "<64-karakter-hex-sha256>",
  "allow_downgrade": false
}
