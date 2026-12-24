// Ubah ke URL Cloudflare Tunnel (https://...) saat dashboard di-online-kan (tanpa "/" di akhir)
const BACKEND_URL = "http://127.0.0.1:8080";

const pageInfo = {
  ringkasan: ["Grafik Konsentrasi Gas", "Hasil pembacaan inferensi real-time dari ESP32-S3 (Dataset D3) yang masuk lewat MQTT."],
  overview: ["Grafik Konsentrasi Gas", "Hasil pembacaan inferensi real-time dari ESP32-S3 (Dataset D3) yang masuk lewat MQTT."],
  perangkat: ["Perangkat & Firmware", "Status koneksi board ESP32-S3 dan versi firmware yang sedang berjalan."],
  devices: ["Perangkat & Firmware", "Status koneksi board ESP32-S3 dan versi firmware yang sedang berjalan."],
  ota: ["Update Firmware (OTA)", "Upload file .bin ke Azure Blob Storage lalu dorong pembaruan lewat MQTT."],
  alarm: ["Alarm & Log Error", "Daftar alarm konsentrasi gas, hilang kontak, dan pesan gagal validasi (dead-letter)."],
  alarms: ["Alarm & Log Error", "Daftar alarm konsentrasi gas, hilang kontak, dan pesan gagal validasi (dead-letter)."]
};

const getApiKey = () => localStorage.getItem("ota_api_key") || "";
const apiKeyInput = document.getElementById("apiKeyInput");
const apiKeyStatus = document.getElementById("apiKeyStatus");
if (apiKeyInput) apiKeyInput.value = getApiKey();
if (apiKeyStatus && getApiKey()) apiKeyStatus.textContent = "Key tersimpan di browser";

const saveApiKeyBtn = document.getElementById("saveApiKeyBtn");
if (saveApiKeyBtn) {
  saveApiKeyBtn.addEventListener("click", () => {
    const val = apiKeyInput ? apiKeyInput.value.trim() : "";
    localStorage.setItem("ota_api_key", val);
    if (apiKeyStatus) apiKeyStatus.textContent = val ? "Key tersimpan" : "Key dihapus";
    loadAll();
  });
}

const closeBannerBtn = document.getElementById("closeBannerBtn") || document.getElementById("closeWelcome");
if (closeBannerBtn) {
  closeBannerBtn.addEventListener("click", () => {
    const banner = document.getElementById("introBanner") || document.getElementById("welcomeStrip");
    if (banner) banner.classList.add("hidden");
  });
}

const fwFileInput = document.getElementById("fwFile");
if (fwFileInput) {
  fwFileInput.addEventListener("change", (e) => {
    const f = e.target.files[0];
    const fileLabel = document.getElementById("fileLabel");
    if (fileLabel) {
      fileLabel.innerHTML = f
        ? `File dipilih: <strong>${esc(f.name)}</strong> (${(f.size / 1024).toFixed(1)} KB)`
        : `Pilih file biner firmware (<strong>.bin</strong>)`;
    }
  });
}

// Navigasi antar tab (mendukung data-tab/tab-panel & data-page/page)
const pageAliases = {
  ringkasan: ["ringkasan", "overview"],
  overview: ["ringkasan", "overview"],
  perangkat: ["perangkat", "devices"],
  devices: ["perangkat", "devices"],
  ota: ["ota"],
  alarm: ["alarm", "alarms"],
  alarms: ["alarm", "alarms"],
};

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const id = btn.dataset.tab || btn.dataset.page;
    if (!id) return;

    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel, .page").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");

    const candidates = pageAliases[id] || [id];
    let target = null;
    for (const name of candidates) {
      target =
        document.getElementById(`tab-${name}`) ||
        document.getElementById(`page-${name}`);
      if (target) break;
    }
    if (target) target.classList.add("active");

    const titleEl = document.getElementById("pageTitle");
    const subEl = document.getElementById("pageSub") || document.getElementById("pageDesc");
    const info = pageInfo[id] || pageInfo[candidates[0]] || pageInfo[candidates[1]];
    if (info && titleEl) titleEl.textContent = info[0];
    if (info && subEl) subEl.textContent = info[1];
  });
});

// ============================================================
// Helper Functions
// ============================================================
function esc(s) {
  return String(s ?? "-").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function emptyRow(cols, msg) {
  return `<tr><td colspan="${cols}" class="empty-cell">${msg}</td></tr>`;
}

function isDeviceOnline(d) {
  return d.status === "online";
}

function deviceBadge(d) {
  if (isDeviceOnline(d)) return `<span class="badge badge-green">Online</span>`;
  if (d.alasan === "shutdown") return `<span class="badge badge-blue">Shutdown</span>`;
  return `<span class="badge badge-red">Hilang Kontak</span>`;
}

function otaBadge(state) {
  const s = state || "IDLE";
  if (s === "CONFIRMED") return `<span class="badge badge-green">${esc(s)}</span>`;
  if (s === "FAILED" || s === "ROLLED_BACK") return `<span class="badge badge-red">${esc(s)}</span>`;
  if (["DOWNLOADING", "VERIFYING", "SELF_TEST", "REBOOTING"].includes(s)) {
    return `<span class="badge badge-amber">${esc(s)}</span>`;
  }
  return `<span class="badge badge-blue">${esc(s)}</span>`;
}

async function apiFetch(path, opts = {}) {
  const headers = Object.assign({}, opts.headers || {});
  const key = getApiKey();
  if (key) headers["X-API-Key"] = key;
  const res = await fetch(`${BACKEND_URL}${path}`, { ...opts, headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

// ============================================================
// Grafik Chart.js
// ============================================================
const ctx = document.getElementById("gasChart").getContext("2d");
const tealGrad = ctx.createLinearGradient(0, 0, 0, 320);
tealGrad.addColorStop(0, "rgba(45, 212, 191, 0.24)");
tealGrad.addColorStop(1, "rgba(45, 212, 191, 0)");

const amberGrad = ctx.createLinearGradient(0, 0, 0, 320);
amberGrad.addColorStop(0, "rgba(245, 158, 11, 0.20)");
amberGrad.addColorStop(1, "rgba(245, 158, 11, 0)");

const gasChart = new Chart(ctx, {
  type: "line",
  data: {
    labels: [],
    datasets: [
      {
        label: "Ethylene (ppm)",
        data: [],
        borderColor: "#2dd4bf",
        backgroundColor: tealGrad,
        borderWidth: 2,
        fill: true,
        tension: 0.35,
        pointRadius: 2
      },
      {
        label: "CO / CH4 (ppm)",
        data: [],
        borderColor: "#f59e0b",
        backgroundColor: amberGrad,
        borderWidth: 2,
        fill: true,
        tension: 0.35,
        pointRadius: 2
      }
    ]
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: { legend: { display: false } },
    scales: {
      x: { ticks: { color: "#8b9bb4", font: { size: 11 } }, grid: { color: "rgba(148,163,184,0.08)" } },
      y: { ticks: { color: "#8b9bb4", font: { size: 11 } }, grid: { color: "rgba(148,163,184,0.08)" } }
    }
  }
});

// ============================================================
// Muat Semua Data Dashboard
// ============================================================
async function loadAll() {
  const connStatus = document.getElementById("connStatus") || document.getElementById("connPill");
  const lastUpdateEl = document.getElementById("lastUpdate") || document.getElementById("syncTime");
  const now = new Date().toLocaleTimeString("id-ID");
  const setHtml = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };
  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  // D5 Health
  try {
    const h = await apiFetch("/health");
    setText("kpiReceived", h.received ?? 0);
    setText("kpiRejected", h.rejected ?? 0);
    setText("kpiDuplicate", h.duplicate ?? 0);
    if (connStatus) connStatus.innerHTML = `<span class="dot ok"></span><span>Backend terhubung</span>`;
    if (lastUpdateEl) lastUpdateEl.textContent = `Diperbarui ${now}`;
  } catch {
    if (connStatus) connStatus.innerHTML = `<span class="dot err"></span><span>Backend belum terhubung</span>`;
    if (lastUpdateEl) lastUpdateEl.textContent = `Offline (${now})`;
    const chartEmpty = document.getElementById("chartEmpty");
    if (chartEmpty) chartEmpty.classList.remove("hidden");
    setHtml("devicesBody", emptyRow(7, "Backend belum menyala. Jalankan <code>cargo run</code> di folder <code>backend/</code>."));
    setHtml("firmwareBody", emptyRow(6, "Menunggu koneksi ke backend..."));
    setHtml("otaProgressBody", emptyRow(6, "Menunggu koneksi ke backend..."));
    setHtml("alarmsBody", emptyRow(5, "Menunggu koneksi ke backend..."));
    setHtml("deadLettersBody", emptyRow(4, "Menunggu koneksi ke backend..."));
    return;
  }

  // D3 Inference History
  try {
    const rows = await apiFetch("/api/inference/history?limit=150");
    const chartEmpty = document.getElementById("chartEmpty");
    if (!rows.length) {
      if (chartEmpty) chartEmpty.classList.remove("hidden");
    } else {
      if (chartEmpty) chartEmpty.classList.add("hidden");
      gasChart.data.labels = rows.map((r) => (r.ts || "").slice(11, 19));
      gasChart.data.datasets[0].data = rows.map((r) => r.nilai?.ethylene_ppm ?? null);
      gasChart.data.datasets[1].data = rows.map((r) => r.nilai?.gas_companion_ppm ?? null);
      gasChart.update();
    }
  } catch {
    const chartEmpty = document.getElementById("chartEmpty");
    if (chartEmpty) chartEmpty.classList.remove("hidden");
  }

  // D6 Alarms & Dead-Letters
  try {
    const alarms = await apiFetch("/api/alarms");
    setText("kpiAlarms", alarms.filter((a) => a.active).length);
    setHtml(
      "alarmsBody",
      alarms.length
        ? alarms.map((a) => `
            <tr>
              <td>${esc(a.ts)}</td>
              <td><code>${esc(a.device_id)}</code></td>
              <td><span class="badge ${a.level === "kritis" ? "badge-red" : "badge-amber"}">${esc(a.level)}</span></td>
              <td>${esc(a.alarm_type)}</td>
              <td>${esc(a.message)}</td>
            </tr>
          `).join("")
        : emptyRow(5, "Belum ada alarm tercatat.")
    );

    const dls = await apiFetch("/api/dead-letters");
    const kpiRejEl = document.getElementById("kpiRejected");
    if (kpiRejEl && dls.length > Number(kpiRejEl.textContent || 0)) {
      kpiRejEl.textContent = dls.length;
    }
    setHtml(
      "deadLettersBody",
      dls.length
        ? dls.map((d) => `
            <tr>
              <td>${esc(d.ts)}</td>
              <td><code>${esc(d.topic)}</code></td>
              <td><span class="badge badge-amber">${esc(d.reason)}</span></td>
              <td><code>${esc((d.payload || "").slice(0, 90))}</code></td>
            </tr>
          `).join("")
        : emptyRow(4, "Tidak ada pesan yang ditolak.")
    );
  } catch {}

  // D1, D2, D4 (butuh X-API-Key)
  if (!getApiKey()) {
    const msg = "Masukkan <strong>OTA Admin API Key</strong> di pojok kiri bawah untuk memuat data ini.";
    setHtml("devicesBody", emptyRow(7, msg));
    setHtml("firmwareBody", emptyRow(6, msg));
    setHtml("otaProgressBody", emptyRow(6, msg));
    return;
  }

  try {
    const devices = await apiFetch("/api/ota/devices");
    setText("devOnline", devices.filter((d) => isDeviceOnline(d)).length);
    setText("devShutdown", devices.filter((d) => !isDeviceOnline(d) && d.alasan === "shutdown").length);
    setText("devWill", devices.filter((d) => !isDeviceOnline(d) && d.alasan !== "shutdown").length);

    setHtml(
      "devicesBody",
      devices.length
        ? devices.map((d) => `
            <tr>
              <td><code>${esc(d.device_id)}</code></td>
              <td>${deviceBadge(d)}</td>
              <td>${esc(d.alasan)}</td>
              <td><strong>${esc(d.fw_version)}</strong></td>
              <td>${esc(d.slot_aktif)}</td>
              <td><span class="badge badge-muted">${esc(d.mode)}</span></td>
              <td>${esc(d.last_seen)}</td>
            </tr>
          `).join("")
        : emptyRow(7, "Belum ada perangkat yang mengirim data.")
    );

    setHtml(
      "otaProgressBody",
      devices.length
        ? devices.map((d) => {
            const recv = d.ota_chunk_diterima ?? 0;
            const total = d.ota_chunk_total ?? 0;
            const pct = total > 0 ? Math.min(100, Math.round((recv / total) * 100)) : 0;
            return `
              <tr>
                <td><code>${esc(d.device_id)}</code></td>
                <td><code>${esc(d.ota_campaign_id)}</code></td>
                <td>${otaBadge(d.ota_state)}</td>
                <td>
                  <div class="prog">
                    <div class="prog-track"><div class="prog-bar" style="width:${pct}%"></div></div>
                    <span>${recv}/${total}</span>
                  </div>
                </td>
                <td>${esc(d.ota_target_fw)}</td>
                <td>${esc(d.ota_alasan)}</td>
              </tr>
            `;
          }).join("")
        : emptyRow(6, "Belum ada kampanye OTA yang berjalan.")
    );
  } catch {
    setHtml("devicesBody", emptyRow(7, "API Key tidak cocok atau gagal memuat data perangkat."));
  }

  try {
    const fws = await apiFetch("/api/ota/firmware");
    setHtml(
      "firmwareBody",
      fws.length
        ? fws.map((f) => `
            <tr>
              <td><strong>${esc(f.version)}</strong></td>
              <td>${esc(f.version_code)}</td>
              <td>${(f.size_bytes / 1024).toFixed(1)} KB</td>
              <td><code>${esc((f.sha256 || "").slice(0, 12))}...</code></td>
              <td>${f.is_active ? `<span class="badge badge-green">Aktif</span>` : `<span class="badge badge-muted">Arsip</span>`}</td>
              <td>
                <div class="row-actions">
                  <button class="btn btn-primary btn-sm" onclick="activateFw('${esc(f.firmware_id)}')">Kirim OTA</button>
                  <button class="btn btn-danger btn-sm" onclick="deleteFw('${esc(f.firmware_id)}')">Hapus</button>
                </div>
              </td>
            </tr>
          `).join("")
        : emptyRow(6, "Belum ada firmware di cloud. Upload file <code>.bin</code> melalui form di atas.")
    );
  } catch {}
}

window.activateFw = async (id) => {
  const device_id = document.getElementById("targetDeviceId").value.trim();
  const allow_downgrade = document.getElementById("allowDowngrade").checked;
  if (!device_id) return alert("Isi Device ID target terlebih dahulu.");
  try {
    const res = await apiFetch(`/api/ota/firmware/${id}/activate`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_id, allow_downgrade })
    });
    alert(`OTA dimulai: ${res.campaign_id} (${res.chunk_count} chunk) ke ${res.device_id}`);
    loadAll();
  } catch (e) {
    alert(`Gagal mengirim OTA: ${e.message}`);
  }
};

window.deleteFw = async (id) => {
  if (!confirm("Hapus firmware ini dari Azure Blob Storage dan database?")) return;
  try {
    await apiFetch(`/api/ota/firmware/${id}`, { method: "DELETE" });
    loadAll();
  } catch (e) {
    alert(`Gagal menghapus: ${e.message}`);
  }
};

const uploadForm = document.getElementById("uploadForm");
if (uploadForm) {
  uploadForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const file = document.getElementById("fwFile").files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("version", document.getElementById("fwVersion").value.trim());
    fd.append("version_code", document.getElementById("fwVersionCode").value.trim());
    fd.append("changelog", document.getElementById("fwChangelog").value.trim());

    try {
      await apiFetch("/api/ota/upload", { method: "POST", body: fd });
      alert("Firmware berhasil di-upload ke Azure Blob Storage.");
      e.target.reset();
      const fileLabel = document.getElementById("fileLabel");
      if (fileLabel) fileLabel.innerHTML = `Pilih file biner firmware (<strong>.bin</strong>)`;
      loadAll();
    } catch (err) {
      alert(`Gagal upload: ${err.message}`);
    }
  });
}

// ============================================================
// 1. TOMBOL LAMA: Export PDF (Ringkas)
// ============================================================
async function exportLaporanPdf() {
  const btn = document.getElementById("btnExportPdf");
  const originalText = btn ? btn.textContent : "Export PDF";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Membuat PDF...";
  }

  try {
    const [resHistory, resHealth] = await Promise.all([
      fetch(`${BACKEND_URL}/api/inference/history?limit=100`),
      fetch(`${BACKEND_URL}/health`).catch(() => null),
    ]);

    if (!resHistory.ok) {
      throw new Error(`Gagal mengambil data (${resHistory.status})`);
    }

    const rows = await resHistory.json();
    const dbStatus = resHealth && resHealth.ok ? "Connected" : "Disconnected";

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

    const tanggalCetak = new Date().toLocaleString("id-ID");
    const hasSynthetic = rows.some((r) => r.synthetic === true);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("LAPORAN TELEMETRI E-NOSE KELAS 5C (P3 / DATASET D3)", 14, 15);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`Tanggal Cetak: ${tanggalCetak} | Mode: all | Synthetic: ${hasSynthetic}`, 14, 22);
    doc.text(`Total Data: ${rows.length} | Cosmos DB: ${dbStatus}`, 14, 27);

    const tableBody = rows.map((row) => {
      const waktu = row.ts
        ? new Date(row.ts).toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        : "-";
      const device = row.device_id || "-";
      const eth =
        row.nilai && typeof row.nilai.ethylene_ppm === "number"
          ? `${row.nilai.ethylene_ppm.toFixed(2)} ppm`
          : "-";
      const co =
        row.nilai && typeof row.nilai.gas_companion_ppm === "number"
          ? `${row.nilai.gas_companion_ppm.toFixed(2)} ppm`
          : "-";
      const mode = row.synthetic
        ? `${row.mode || "replay"} (syn)`
        : row.mode || "replay";
      const latensi =
        typeof row.latensi_inferensi_us === "number"
          ? `${row.latensi_inferensi_us} us`
          : "-";

      return [waktu, device, eth, co, mode, latensi];
    });

    doc.autoTable({
      startY: 32,
      head: [["Waktu", "Device", "Ethylene", "Gas Companion", "Mode", "Latensi"]],
      body: tableBody,
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59], textColor: 255 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 14, right: 14 },
    });

    doc.save("enose-5c-d3-laporan.pdf");
  } catch (err) {
    console.error("Gagal export PDF:", err);
    alert("Gagal membuat PDF: " + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }
}

// ============================================================
// 2. TOMBOL BARU: Laporan Lengkap (PDF) sesuai Tabel 12.1
// ============================================================
async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hitungStatDasar(arr) {
  if (!arr.length) return { mean: 0, std: 0, min: 0, max: 0 };
  const n = arr.length;
  const mean = arr.reduce((a, b) => a + b, 0) / n;
  const variance = arr.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / n;
  return {
    mean,
    std: Math.sqrt(variance),
    min: Math.min(...arr),
    max: Math.max(...arr),
  };
}

function hitungPersentil(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = (p / 100) * (sortedArr.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedArr[lo];
  return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
}

function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

function hitungWelchTTest(g1, g2) {
  if (g1.length < 2 || g2.length < 2) return null;
  const n1 = g1.length;
  const n2 = g2.length;
  const m1 = g1.reduce((a, b) => a + b, 0) / n1;
  const m2 = g2.reduce((a, b) => a + b, 0) / n2;
  const v1 = g1.reduce((a, b) => a + Math.pow(b - m1, 2), 0) / (n1 - 1);
  const v2 = g2.reduce((a, b) => a + Math.pow(b - m2, 2), 0) / (n2 - 1);
  const se = Math.sqrt(v1 / n1 + v2 / n2);
  if (se === 0) return { t: 0, p: 1, cohenD: 0 };
  const t = (m1 - m2) / se;
  const p = 2 * (1 - normalCdf(Math.abs(t)));
  const pooledStd = Math.sqrt((v1 + v2) / 2);
  const cohenD = pooledStd > 0 ? (m1 - m2) / pooledStd : 0;
  return { t, p, cohenD };
}

async function exportLaporanOtomatisPdf() {
  const btn = document.getElementById("btnLaporanOtomatis");
  const originalText = btn ? btn.textContent : "Laporan Lengkap (PDF)";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Menyusun...";
  }

  try {
    const savedKey = getApiKey();
    const headersAdmin = savedKey ? { "X-API-Key": savedKey } : {};

    const [resInf, resHealth, resAlarms, resDl, resDev, resFw] =
      await Promise.all([
        fetch(`${BACKEND_URL}/api/inference/history?limit=300`),
        fetch(`${BACKEND_URL}/health`).catch(() => null),
        fetch(`${BACKEND_URL}/api/alarms`).catch(() => null),
        fetch(`${BACKEND_URL}/api/dead-letters`).catch(() => null),
        fetch(`${BACKEND_URL}/api/ota/devices`, { headers: headersAdmin }).catch(() => null),
        fetch(`${BACKEND_URL}/api/ota/firmware`, { headers: headersAdmin }).catch(() => null),
      ]);

    if (!resInf.ok) {
      throw new Error(`Gagal mengambil data inferensi (${resInf.status})`);
    }

    const allInf = await resInf.json();
    const health = resHealth && resHealth.ok ? await resHealth.json() : {};
    const alarms = resAlarms && resAlarms.ok ? await resAlarms.json() : [];
    const deadLetters = resDl && resDl.ok ? await resDl.json() : [];
    const devices = resDev && resDev.ok ? await resDev.json() : [];
    const firmwares = resFw && resFw.ok ? await resFw.json() : [];

    // Wajib saring hanya non-sintetis (synthetic: false)
    const validInf = allInf.filter((r) => r.synthetic === false);

    // Periode data
    const timestamps = validInf.map((r) => r.ts).filter(Boolean).sort();
    const periodeAwal = timestamps.length
      ? timestamps[0].slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    const periodeAkhir = timestamps.length
      ? timestamps[timestamps.length - 1].slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    const waktuBangkit = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";

    // 1. Kesehatan penerimaan
    const pesanDiterima = validInf.length;
    const pesanDitolak = deadLetters.length;
    const pesanDuplikat = Number(health.duplicate || 0);
    const totalMasuk = pesanDiterima + pesanDitolak + pesanDuplikat;
    const lajuPenolakan =
      totalMasuk > 0 ? ((pesanDitolak / totalMasuk) * 100).toFixed(2) : "0.00";

    // 2. Ketersediaan perangkat
    const devOnline = devices.filter((d) => isDeviceOnline(d)).length;
    const devShutdown = devices.filter((d) => !isDeviceOnline(d) && d.alasan === "shutdown").length;
    const devWill = devices.filter((d) => !isDeviceOnline(d) && d.alasan !== "shutdown").length;
    const proporsiDaring =
      devices.length > 0 ? ((devOnline / devices.length) * 100).toFixed(1) : "0.0";

    // 3. Sebaran inferensi D3 & 4. Kelatenan ujung ke ujung
    const ethVals = [];
    const coVals = [];
    const ethByDev = {};
    const latValsMs = [];

    validInf.forEach((r) => {
      const did = r.device_id || "unknown";
      if (r.nilai) {
        if (typeof r.nilai.ethylene_ppm === "number") {
          ethVals.push(r.nilai.ethylene_ppm);
          if (!ethByDev[did]) ethByDev[did] = [];
          ethByDev[did].push(r.nilai.ethylene_ppm);
        }
        if (typeof r.nilai.gas_companion_ppm === "number") {
          coVals.push(r.nilai.gas_companion_ppm);
        }
      }
      if (r.ts && r.received_at) {
        const diffMs = Date.parse(r.received_at) - Date.parse(r.ts);
        if (diffMs >= 0 && diffMs <= 60000) latValsMs.push(diffMs);
      } else if (typeof r.latensi_inferensi_us === "number") {
        latValsMs.push(r.latensi_inferensi_us / 1000);
      }
    });

    const ethStat = hitungStatDasar(ethVals);
    const coStat = hitungStatDasar(coVals);
    latValsMs.sort((a, b) => a - b);
    const latMedian = hitungPersentil(latValsMs, 50).toFixed(2);
    const latP95 = hitungPersentil(latValsMs, 95).toFixed(2);
    const latMax = latValsMs.length ? latValsMs[latValsMs.length - 1].toFixed(2) : "0.00";

    // 5. Kampanye OTA
    const otaDevices = devices.filter((d) => d.ota_campaign_id);
    const otaSasaran = otaDevices.length;
    const otaBerhasil = otaDevices.filter((d) => d.ota_state === "CONFIRMED").length;
    const otaGagal = otaDevices.filter((d) => d.ota_state === "FAILED").length;
    const otaRollback = otaDevices.filter((d) => d.ota_state === "ROLLED_BACK").length;

    // 6. Pembandingan antarperangkat (Welch's t-test)
    const devKeys = Object.keys(ethByDev).filter((k) => ethByDev[k].length >= 2);
    let ujiTeks = "Tidak cukup perangkat/sampel (butuh >= 2 perangkat)";
    if (devKeys.length >= 2) {
      const resT = hitungWelchTTest(ethByDev[devKeys[0]], ethByDev[devKeys[1]]);
      if (resT) {
        ujiTeks = `Welch's t-test (${devKeys[0]} vs ${devKeys[1]}): t = ${resT.t.toFixed(3)}, p = ${resT.p.toFixed(4)}, Cohen's d = ${resT.cohenD.toFixed(3)}`;
      }
    }

    // Ringkasan stat.json untuk SHA-256 integritas
    const statObj = {
      periode_awal: periodeAwal,
      periode_akhir: periodeAkhir,
      waktu_bangkit: waktuBangkit,
      versi_pembangkit: "1.0.0-dashboard",
      baris_dihitung: pesanDiterima + pesanDitolak,
      jumlah_perangkat: devices.length || devKeys.length,
      pesan_diterima: pesanDiterima,
      pesan_ditolak: pesanDitolak,
      pesan_duplikat: pesanDuplikat,
      laju_penolakan: lajuPenolakan,
      proporsi_daring: proporsiDaring,
      eth_mean: Number(ethStat.mean.toFixed(2)),
      co_mean: Number(coStat.mean.toFixed(2)),
      lat_median: Number(latMedian),
      lat_p95: Number(latP95),
      lat_max: Number(latMax),
      ota_sasaran: otaSasaran,
      ota_berhasil: otaBerhasil,
      ota_gagal: otaGagal,
      ota_rollback: otaRollback,
    };
    const statHash = await sha256Hex(JSON.stringify(statObj));

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    let y = 16;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("LAPORAN OTOMATIS PLATFORM IoT 5C (DATASET D3)", 14, y);
    y += 6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text("E-Nose Ops 5C — Sesuai 6 Kelompok Statistik Wajib (Tabel 12.1)", 14, y);
    y += 6;

    // Metadata Laporan
    doc.autoTable({
      startY: y,
      head: [["Metadata Laporan", "Nilai"]],
      body: [
        ["Periode Data", `${periodeAwal} s.d. ${periodeAkhir}`],
        ["Waktu Pembangkitan", waktuBangkit],
        ["Versi Pembangkit", "1.0.0-dashboard"],
        ["Jumlah Baris Dihitung (synthetic: false)", String(pesanDiterima + pesanDitolak)],
        ["Jumlah Perangkat", String(statObj.jumlah_perangkat)],
        ["SHA-256 stat.json (ringkas)", statHash.slice(0, 32) + "..."],
      ],
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [15, 23, 42] },
      margin: { left: 14, right: 14 },
    });
    y = doc.lastAutoTable.finalY + 7;

    // 1. Kesehatan Penerimaan
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("1. Kesehatan Penerimaan (D5)", 14, y);
    y += 3;
    doc.autoTable({
      startY: y,
      head: [["Diterima (Valid)", "Ditolak (Dead-Letter)", "Duplikat Dibuang", "Laju Penolakan"]],
      body: [[pesanDiterima, pesanDitolak, pesanDuplikat, `${lajuPenolakan}%`]],
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });
    y = doc.lastAutoTable.finalY + 7;

    // 2. Ketersediaan Perangkat
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(
      `2. Ketersediaan Perangkat (D1-D2) — Daring: ${proporsiDaring}% | Shutdown: ${devShutdown} | LWT/Will: ${devWill}`,
      14,
      y
    );
    y += 3;
    doc.autoTable({
      startY: y,
      head: [["Device ID", "Status", "FW Berjalan", "Slot", "Mode", "Terakhir Terlihat"]],
      body: devices.length
        ? devices.map((d) => [
            d.device_id || "-",
            isDeviceOnline(d) ? "Online" : d.alasan === "shutdown" ? "Shutdown" : "Hilang Kontak",
            d.fw_version || "-",
            d.slot_aktif || "-",
            d.mode || "-",
            d.last_seen ? String(d.last_seen).replace("T", " ").slice(0, 19) : "-",
          ])
        : [["-", "Data perangkat butuh X-API-Key admin", "-", "-", "-", "-"]],
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });
    y = doc.lastAutoTable.finalY + 7;

    // 3. Sebaran Hasil Inferensi
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("3. Sebaran Hasil Inferensi Gas — Dataset D3 (synthetic: false)", 14, y);
    y += 3;
    doc.autoTable({
      startY: y,
      head: [["Variabel", "Rata-rata", "Simp. Baku", "Minimum", "Maksimum"]],
      body: [
        [
          "Ethylene (ppm)",
          ethStat.mean.toFixed(2),
          ethStat.std.toFixed(2),
          ethStat.min.toFixed(2),
          ethStat.max.toFixed(2),
        ],
        [
          "CO / Gas Pendamping (ppm)",
          coStat.mean.toFixed(2),
          coStat.std.toFixed(2),
          coStat.min.toFixed(2),
          coStat.max.toFixed(2),
        ],
      ],
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });
    y = doc.lastAutoTable.finalY + 7;

    // 4. Kelatenan Ujung ke Ujung
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("4. Kelatenan Ujung ke Ujung (ms)", 14, y);
    y += 3;
    doc.autoTable({
      startY: y,
      head: [["Sampel Dihitung", "Median (ms)", "P95 (ms)", "Maksimum (ms)"]],
      body: [[latValsMs.length, latMedian, latP95, latMax]],
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });
    y = doc.lastAutoTable.finalY + 7;

    // 5. Kampanye OTA
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(
      `5. Kampanye OTA (D4) — Sasaran: ${otaSasaran} | CONFIRMED: ${otaBerhasil} | FAILED: ${otaGagal} | ROLLED_BACK: ${otaRollback}`,
      14,
      y
    );
    y += 3;
    doc.autoTable({
      startY: y,
      head: [["Device ID", "Campaign", "State", "Chunk", "Target FW", "Alasan"]],
      body: devices.length
        ? devices.map((d) => [
            d.device_id || "-",
            d.ota_campaign_id || "-",
            d.ota_state || "IDLE",
            `${d.ota_chunk_diterima || 0}/${d.ota_chunk_total || 0}`,
            d.ota_target_fw || "-",
            d.ota_alasan || "-",
          ])
        : [["-", "Data OTA butuh X-API-Key admin", "-", "-", "-", "-"]],
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });
    y = doc.lastAutoTable.finalY + 7;

    if (firmwares.length) {
      doc.autoTable({
        startY: y,
        head: [["Versi FW", "Code", "Ukuran (KB)", "SHA-256", "Status"]],
        body: firmwares.map((f) => [
          f.version || "-",
          String(f.version_code ?? "-"),
          f.size_bytes ? (f.size_bytes / 1024).toFixed(1) : "-",
          f.sha256 ? `${f.sha256.slice(0, 16)}...` : "-",
          f.is_active ? "Aktif" : "Arsip",
        ]),
        styles: { fontSize: 7.5, cellPadding: 2 },
        headStyles: { fillColor: [51, 65, 85] },
        margin: { left: 14, right: 14 },
      });
      y = doc.lastAutoTable.finalY + 7;
    }

    // 6. Pembandingan Antarperangkat
    if (y > 245) {
      doc.addPage();
      y = 16;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("6. Pembandingan Antarperangkat", 14, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(ujiTeks, 14, y);
    y += 8;

    // 7. Ringkasan Alarm & Dead-Letter
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(`7. Ringkasan Alarm (${alarms.length}) & Dead-Letter (${deadLetters.length})`, 14, y);
    y += 3;
    doc.autoTable({
      startY: y,
      head: [["Waktu", "Device", "Level", "Tipe", "Pesan"]],
      body: alarms.length
        ? alarms.slice(0, 15).map((a) => [
            a.ts ? String(a.ts).replace("T", " ").slice(0, 19) : "-",
            a.device_id || "-",
            a.level || "-",
            a.alarm_type || "-",
            a.message || "-",
          ])
        : [["-", "-", "-", "-", "Tidak ada alarm tercatat"]],
      styles: { fontSize: 7.2, cellPadding: 1.8 },
      headStyles: { fillColor: [127, 29, 29] },
      margin: { left: 14, right: 14 },
    });
    y = doc.lastAutoTable.finalY + 5;

    doc.autoTable({
      startY: y,
      head: [["Waktu", "Topik MQTT", "Alasan Ditolak"]],
      body: deadLetters.length
        ? deadLetters.slice(0, 10).map((d) => [
            d.ts ? String(d.ts).replace("T", " ").slice(0, 19) : "-",
            d.topic || "-",
            d.reason || "-",
          ])
        : [["-", "-", "Tidak ada pesan dead-letter"]],
      styles: { fontSize: 7.2, cellPadding: 1.8 },
      headStyles: { fillColor: [120, 53, 15] },
      margin: { left: 14, right: 14 },
    });

    const tglFile = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    doc.save(`laporan-otomatis-5c-d3-${tglFile}.pdf`);
  } catch (err) {
    console.error("Gagal menyusun laporan otomatis:", err);
    alert("Gagal membuat Laporan Lengkap PDF: " + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }
}

const refreshBtn = document.getElementById("refreshBtn");
if (refreshBtn) refreshBtn.addEventListener("click", loadAll);
loadAll();
setInterval(loadAll, 10000);