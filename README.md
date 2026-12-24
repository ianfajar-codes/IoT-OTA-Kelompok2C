# E-Nose IoT Cloud Platform (Dataset D3 — Class 5C)

An end-to-end IoT monitoring, telemetry validation, firmware registry, Over-the-Air (OTA) update, and automated PDF reporting platform built with **Rust (Actix-web)**, **Azure Cosmos DB**, **Azure Blob Storage**, **MQTT**, and a lightweight multi-page **HTML/CSS/JS** web dashboard. Developed for **Class 5C** integrating with **Class 5A** ESP32-S3 firmware targeting **UCI Dataset D3 (Gas Sensor Array Under Dynamic Gas Mixtures)**.

> **Scope Split:** Class 5A manages the ESP32-S3 firmware, Dataset D3 replay/model inference, and OTA client. Class 5C manages the cloud backend, database/storage ingestion, monitoring dashboard (D1–D6), and automated reporting pipeline.

## Features

- **Contract-Compliant MQTT Ingestion (`iot5/g00-5a5c/{device_id}/...`):** Validates payloads (`schema_version: "1.0"`), deduplicates QoS 1 messages `(device_id, msg_id)`, filters out `synthetic: true` test data, and stores invalid payloads in a **dead-letter** collection.
- **Multi-Page Monitoring Dashboard (D1–D6):**
  - **D1 & D2 (Devices & Firmware):** Tracks `online`, `offline (shutdown)`, and `offline (will/LWT)` states, active partition slot (`A`/`B`), mode (`replay`/`live`), and running firmware version directly from telemetry.
  - **D3 (Inference Charts):** Real-time time-series charts for `ethylene_ppm` and `gas_companion_ppm` (CO/CH4).
  - **D4 (OTA Manager):** Uploads `.bin` firmware to **Azure Blob Storage** (auto SHA-256), pushes manifests to `ota/offer`, streams 1024-byte **base64** chunks to `ota/chunk`, and tracks all 10 OTA campaign states.
  - **D5 (Ingestion Health):** Live KPI counters for received, rejected (dead-letter), and deduplicated messages.
  - **D6 (Alarms & Dead-Letters):** Automatic threshold alarms (`ethylene_ppm >= 15/18`, `gas_companion_ppm >= 300/450`, and `offline_will`) alongside rejected payload logs.
- **Automated PDF Reporting Pipeline:** One-command script (`jalankan.sh`) that queries non-synthetic (`synthetic: false`) data from Azure Cosmos DB, computes all 6 required statistical groups, renders **gnuplot** vector charts, generates LaTeX macros (`nilai.tex`), and compiles a PDF using `pdflatex -no-shell-escape`.

## Repository Structure

```text
.
├── backend/                     # Rust (Actix-web) REST API, MQTT client, Cosmos DB & Azure Blob
│   ├── src/
│   │   ├── main.rs              # Server setup, AppState, and HTTP routes
│   │   ├── models.rs            # Telemetry v1.0, device, alarm, dead-letter & OTA schemas
│   │   ├── mqtt.rs              # MQTT subscriber (validation, dedup, alarm & OTA status)
│   │   └── ota.rs               # Firmware upload, activation (offer + chunk), deletion & status
│   ├── .env.example
│   └── Cargo.toml
├── frontend/                    # Static multi-page dashboard (HTML, CSS, JS + Chart.js)
│   ├── index.html
│   ├── style.css
│   └── app.js
├── generate-report/             # Automated PDF report generator (Python, gnuplot, LaTeX)
│   ├── .env.example
│   ├── jalankan.sh              # One-command pipeline script
│   ├── tools/
│   │   ├── tarik_data.py        # Queries Cosmos DB (synthetic: false) -> stat.json & dat/*.dat
│   │   └── bangkit_nilai.py     # Generates nilai.tex from stat.json with LaTeX escaping
│   ├── gnuplot/
│   │   ├── umum.gp              # Shared gnuplot styling
│   │   ├── latensi_cdf.gp       # End-to-end latency CDF chart script
│   │   └── inferensi_sebar.gp   # Dataset D3 regression distribution chart script
│   ├── template/
│   │   └── laporan.tex          # Main LaTeX report template (6 statistical groups + metadata)
│   ├── dat/                     # Aggregated numeric data (.dat) (generated)
│   ├── gbr/                     # Rendered vector charts (.pdf) (generated)
│   └── hasil/                   # stat.json, SHA-256 hashes, and final PDF report (generated)
├── kontrak/                     # Shared integration contracts with Class 5A
│   ├── kontrak_mqtt_v1.0.md
│   └── kontrak_ota_v1.0.md
├── dok/                         # Final LaTeX group report & PDF documentation
├── .gitignore
└── README.md
```

## Prerequisites & Installation

Install the following tools before running the project:

### 1. Core Tools
- **Rust & Cargo** (stable): Install via [rustup.rs](https://rustup.rs/)
- **Python 3** (3.10+): Install via [python.org](https://www.python.org/downloads/)
- **Git / Git Bash** (required on Windows to run `jalankan.sh`): Install via [git-scm.com](https://git-scm.com/)
- **Cloudflare Tunnel (`cloudflared`)** *(optional, for HTTPS tunnel during online demos)*

### 2. Reporting Tools (for `generate-report/`)
- **gnuplot**:
  - Windows: `winget install gnuplot.gnuplot` (add to `PATH`)
  - Ubuntu/Debian: `sudo apt install gnuplot`
  - macOS: `brew install gnuplot`
- **LaTeX (`pdflatex`)**:
  - Windows: **MiKTeX** (`winget install MiKTeX.MiKTeX`)
  - Ubuntu/Debian: `sudo apt install texlive-latex-base texlive-latex-recommended texlive-latex-extra`
  - macOS: `brew install --cask mactex-no-gui`

### 3. Python Dependencies
Install the required Python packages for `generate-report/`:
```bash
pip install pymongo python-dotenv numpy scipy
```

### 4. Cloud Services Required
- **Azure Cosmos DB (API for MongoDB)** — stores `telemetry_inference`, `alarms`, and `dead_letters`
- **Azure Blob Storage** — stores `.bin` firmware images with SHA-256 metadata
- **MQTT Broker** (default: `broker.emqx.io`, port `1883`)

## How to Run

### 1. Run the Backend
```bash
cd backend
cp .env.example .env
# Edit .env with your credentials:
# COSMOS_CONNECTION_STRING, COSMOS_DB_NAME,
# AZURE_STORAGE_CONNECTION_STRING, AZURE_STORAGE_CONTAINER,
# MQTT_BROKER_HOST, MQTT_BROKER_PORT, MQTT_TENANT (g00-5a5c),
# and OTA_ADMIN_API_KEY
cargo run
```
The REST API server will start at `http://127.0.0.1:8080`.

### 2. Run the Dashboard (`frontend/`)
Open a new terminal inside `frontend/` (use port **`5500`** to avoid conflicting with the backend on `8080`):
```bash
cd frontend
python -m http.server 5500
```
Open `http://localhost:5500` in your browser (or use the VS Code **Live Server** extension). Enter your `OTA_ADMIN_API_KEY` in the left sidebar and click **Simpan Key** to unlock device lists, firmware uploads, and OTA activations.

### 3. Generate Automated PDF Report (`generate-report/`)
Ensure `generate-report/.env` is configured (or leave it to fall back to `../backend/.env`). Run using **Git Bash** (on Windows) or Terminal (Linux/macOS):
```bash
cd generate-report
bash jalankan.sh 2026-12-23T10:00:00Z 2026-12-23T11:30:00Z
```
*(You can also pass date-only arguments such as `2026-12-23 2026-12-23`.)*

Generated outputs:
- `generate-report/dat/*.dat` — aggregated data for gnuplot
- `generate-report/gbr/*.pdf` — rendered vector charts (`inferensi_sebar.pdf`, `latensi_cdf.pdf`)
- `generate-report/hasil/stat.json` & `stat.json.sha256` — statistical summary and SHA-256 hash
- `generate-report/hasil/laporan_YYYYMMDD.pdf` — final compiled PDF report

## Deployment (Netlify + Cloudflare Tunnel)

1. Expose the running local backend via HTTPS:
   ```bash
   cloudflared tunnel --url http://localhost:8080
   ```
2. Copy the generated `https://*.trycloudflare.com` URL and update `BACKEND_URL` at the top of `frontend/app.js`.
3. Drag and drop the `frontend/` folder to **Netlify** (or deploy via GitHub Pages).
4. Keep both `cargo run` and `cloudflared` running during the live demo.

> **Note:** Cloudflare Tunnel is only an HTTPS bridge to `http://localhost:8080` on your local machine. Every time `cloudflared` restarts, the URL changes—update `BACKEND_URL` in `frontend/app.js` and re-upload to Netlify.

## Live Demo Checklist

1. **Terminal 1 (Backend):** `cd backend && cargo run` (confirm port `8080` and MQTT connection).
2. **Terminal 2 (Tunnel):** `cloudflared tunnel --url http://localhost:8080` and copy the HTTPS URL.
3. **Sync Frontend:** Update `BACKEND_URL` in `frontend/app.js` and re-deploy to Netlify.
4. **Open & Login:** Confirm bottom-left indicator is green (`Backend terhubung`), enter `OTA_ADMIN_API_KEY`, and click **Simpan Key**.
5. **Verify Class 5A Stream:** Ensure ESP32-S3 (`g00-b01`) is publishing to `iot5/g00-5a5c/...` with `"synthetic": false`.
6. **Show Key Pages:** Ringkasan (D3 & D5), Perangkat (D1 & D2), Update OTA (D4), Alarm & Error (D6), and the generated PDF report from `generate-report/hasil/`.

## Main API Endpoints

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | None | Ingestion health counters (`received`, `rejected`, `duplicate`) |
| `GET` | `/api/inference/history?limit=150` | None | Historical non-synthetic Dataset D3 telemetry for charts |
| `GET` | `/api/alarms` | None | Active and historical alarms |
| `GET` | `/api/dead-letters` | None | Rejected MQTT payloads and validation failure reasons |
| `POST` | `/api/ota/upload` | `X-API-Key` | Upload `.bin` firmware to Azure Blob Storage |
| `GET` | `/api/ota/firmware` | `X-API-Key` | List registered firmware versions |
| `PUT` | `/api/ota/firmware/{id}/activate` | `X-API-Key` | Push `ota/offer` manifest & `ota/chunk` base64 stream via MQTT |
| `DELETE` | `/api/ota/firmware/{id}` | `X-API-Key` | Delete firmware metadata and blob |
| `GET` | `/api/ota/devices` | `X-API-Key` | List devices, connection states, running FW & OTA progress |

## License

Academic project — IoT Engineering, Class 5C (Dataset D3: UCI Machine Learning Repository, DOI: `10.24432/C5WP4C`).