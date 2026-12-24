use crate::models::{now_iso, ActivateOtaRequest, FirmwareRecord, OtaChunkPayload, OtaOfferManifest};
use crate::AppState;
use actix_multipart::Multipart;
use actix_web::{delete, get, post, put, web, HttpRequest, HttpResponse, Responder};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use futures_util::StreamExt;
use mongodb::bson::doc;
use rumqttc::QoS;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::time::Duration;
use uuid::Uuid;

const CHUNK_SIZE_BYTE: usize = 2048;
const CHUNK_DELAY_MS: u64 = 150;
const MAX_RETRY_ROUNDS: usize = 5;

fn check_api_key(req: &HttpRequest, expected: &str) -> bool {
    req.headers()
        .get("X-API-Key")
        .and_then(|v| v.to_str().ok())
        .map(|k| k == expected)
        .unwrap_or(false)
}

fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    format!("{:x}", hasher.finalize())
}

/// POST /api/ota/upload (multipart: file, version, version_code, min_fw_version_code, changelog)
#[post("/api/ota/upload")]
pub async fn upload_firmware(
    req: HttpRequest,
    state: web::Data<AppState>,
    mut payload: Multipart,
) -> impl Responder {
    if !check_api_key(&req, &state.api_key) {
        return HttpResponse::Unauthorized().json(serde_json::json!({"error": "Invalid X-API-Key"}));
    }

    let mut file_bytes: Vec<u8> = Vec::new();
    let mut version = String::from("0.1.0");
    let mut version_code: u32 = 100;
    let mut min_fw_version_code: u32 = 0;
    let mut changelog = String::new();

    while let Some(Ok(mut field)) = payload.next().await {
        let name = field.name().to_string();
        let mut buf = Vec::new();
        while let Some(Ok(chunk)) = field.next().await {
            buf.extend_from_slice(&chunk);
        }
        match name.as_str() {
            "file" => file_bytes = buf,
            "version" => version = String::from_utf8_lossy(&buf).trim().to_string(),
            "version_code" => version_code = String::from_utf8_lossy(&buf).trim().parse().unwrap_or(100),
            "min_fw_version_code" => min_fw_version_code = String::from_utf8_lossy(&buf).trim().parse().unwrap_or(0),
            "changelog" => changelog = String::from_utf8_lossy(&buf).trim().to_string(),
            _ => {}
        }
    }

    if file_bytes.is_empty() {
        return HttpResponse::BadRequest().json(serde_json::json!({"error": "File .bin kosong"}));
    }

    let firmware_id = Uuid::new_v4().to_string();
    let blob_name = format!("{}-{}.bin", version, firmware_id);
    let sha256 = sha256_hex(&file_bytes);

    if let Err(e) = state
        .blob_container
        .blob_client(&blob_name)
        .put_block_blob(file_bytes.clone())
        .content_type("application/octet-stream")
        .await
    {
        return HttpResponse::InternalServerError().json(serde_json::json!({"error": e.to_string()}));
    }

    let rec = FirmwareRecord {
        firmware_id: firmware_id.clone(),
        version,
        version_code,
        min_fw_version_code,
        size_bytes: file_bytes.len(),
        sha256,
        blob_name,
        is_active: false,
        allow_downgrade: false,
        changelog,
        uploaded_at: now_iso(),
    };

    let col = state.db.collection::<FirmwareRecord>("firmwares");
    if let Err(e) = col.insert_one(&rec, None).await {
        return HttpResponse::InternalServerError().json(serde_json::json!({"error": e.to_string()}));
    }

    HttpResponse::Ok().json(rec)
}

/// GET /api/ota/firmware
#[get("/api/ota/firmware")]
pub async fn list_firmware(req: HttpRequest, state: web::Data<AppState>) -> impl Responder {
    if !check_api_key(&req, &state.api_key) {
        return HttpResponse::Unauthorized().json(serde_json::json!({"error": "Invalid X-API-Key"}));
    }
    let col = state.db.collection::<FirmwareRecord>("firmwares");
    let mut cursor = match col.find(None, None).await {
        Ok(c) => c,
        Err(e) => return HttpResponse::InternalServerError().json(serde_json::json!({"error": e.to_string()})),
    };
    let mut items = Vec::new();
    while let Some(Ok(doc)) = cursor.next().await {
        items.push(doc);
    }
    HttpResponse::Ok().json(items)
}

/// PUT /api/ota/firmware/{id}/activate — kirim `ota/offer`, `ota/chunk`, dan retry berdasarkan `ota/ack`
#[put("/api/ota/firmware/{id}/activate")]
pub async fn activate_firmware(
    req: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<String>,
    body: web::Json<ActivateOtaRequest>,
) -> impl Responder {
    if !check_api_key(&req, &state.api_key) {
        return HttpResponse::Unauthorized().json(serde_json::json!({"error": "Invalid X-API-Key"}));
    }

    let fw_id = path.into_inner();
    let col = state.db.collection::<FirmwareRecord>("firmwares");
    let fw = match col.find_one(doc! { "firmware_id": &fw_id }, None).await {
        Ok(Some(f)) => f,
        Ok(None) => return HttpResponse::NotFound().json(serde_json::json!({"error": "Firmware tidak ditemukan"})),
        Err(e) => return HttpResponse::InternalServerError().json(serde_json::json!({"error": e.to_string()})),
    };

    let _ = col.update_many(doc! {}, doc! { "$set": { "is_active": false } }, None).await;
    let _ = col.update_one(doc! { "firmware_id": &fw_id }, doc! { "$set": { "is_active": true } }, None).await;

    let bin_bytes = match state.blob_container.blob_client(&fw.blob_name).get_content().await {
        Ok(b) => b,
        Err(e) => return HttpResponse::InternalServerError().json(serde_json::json!({"error": e.to_string()})),
    };

    let campaign_id = format!("ota-{}", &Uuid::new_v4().to_string()[..8]);
    let device_id = body.device_id.clone();
    let allow_downgrade = body.allow_downgrade;
    let chunk_count = (bin_bytes.len() + CHUNK_SIZE_BYTE - 1) / CHUNK_SIZE_BYTE;

    let offer = OtaOfferManifest {
        schema_version: "1.0".into(),
        campaign_id: campaign_id.clone(),
        device_id: device_id.clone(),
        ts: now_iso(),
        fw_version: fw.version.clone(),
        fw_version_code: fw.version_code,
        fw_sha256: fw.sha256.clone(),
        fw_size_byte: bin_bytes.len(),
        chunk_size_byte: CHUNK_SIZE_BYTE,
        chunk_count,
        chunk_encoding: "base64".into(),
        min_fw_version_code: fw.min_fw_version_code,
        allow_downgrade,
        timeout_unduh_s: 120,
        timeout_self_test_s: 30,
    };

    let offer_topic = format!("iot5/{}/{}/ota/offer", state.mqtt_tenant, device_id);
    let chunk_topic = format!("iot5/{}/{}/ota/chunk", state.mqtt_tenant, device_id);
    let offer_json = serde_json::to_string(&offer).unwrap();

    if let Err(e) = state.mqtt_client.publish(offer_topic, QoS::AtLeastOnce, false, offer_json).await {
        return HttpResponse::InternalServerError().json(serde_json::json!({"error": format!("Gagal publish ota/offer: {}", e)}));
    }

    let mqtt = state.mqtt_client.clone();
    let acks = state.ota_acks.clone();
    let cid = campaign_id.clone();
    let did = device_id.clone();
    let chunks: Vec<Vec<u8>> = bin_bytes
        .chunks(CHUNK_SIZE_BYTE)
        .map(|c| c.to_vec())
        .collect();

    tokio::spawn(async move {
        // Siapkan set ACK kosong untuk campaign ini
        {
            let mut map = acks.lock().await;
            map.insert(cid.clone(), HashSet::new());
        }

        // Beri waktu ESP32-S3 masuk state DOWNLOADING
        tokio::time::sleep(Duration::from_millis(2000)).await;

        // 1. Kirim semua chunk awal (0..chunk_count-1)
        for (seq, part) in chunks.iter().enumerate() {
            let chunk_msg = OtaChunkPayload {
                schema_version: "1.0".into(),
                campaign_id: cid.clone(),
                device_id: did.clone(),
                seq,
                total: chunk_count,
                data: B64.encode(part),
                chunk_sha256: sha256_hex(part),
            };
            if let Ok(json) = serde_json::to_string(&chunk_msg) {
                let _ = mqtt
                    .publish(chunk_topic.clone(), QoS::AtLeastOnce, false, json)
                    .await;
            }
            tokio::time::sleep(Duration::from_millis(CHUNK_DELAY_MS)).await;
        }

        // 2. Loop kirim ulang (retry) untuk seq yang belum mendapat ota/ack
        for putaran in 1..=MAX_RETRY_ROUNDS {
            tokio::time::sleep(Duration::from_millis(2000)).await;

            let hilang: Vec<usize> = {
                let map = acks.lock().await;
                let acked = map.get(&cid);
                (0..chunk_count)
                    .filter(|s| acked.map_or(true, |set| !set.contains(s)))
                    .collect()
            };

            if hilang.is_empty() {
                log::info!(
                    "Kampanye OTA {} lengkap ({}/{}) semua ACK diterima!",
                    cid,
                    chunk_count,
                    chunk_count
                );
                break;
            }

            log::info!(
                "Kampanye OTA {} putaran retry {}/{}: kirim ulang {} chunk yang hilang",
                cid,
                putaran,
                MAX_RETRY_ROUNDS,
                hilang.len()
            );

            for seq in hilang {
                if let Some(part) = chunks.get(seq) {
                    let chunk_msg = OtaChunkPayload {
                        schema_version: "1.0".into(),
                        campaign_id: cid.clone(),
                        device_id: did.clone(),
                        seq,
                        total: chunk_count,
                        data: B64.encode(part),
                        chunk_sha256: sha256_hex(part),
                    };
                    if let Ok(json) = serde_json::to_string(&chunk_msg) {
                        let _ = mqtt
                            .publish(chunk_topic.clone(), QoS::AtLeastOnce, false, json)
                            .await;
                    }
                    tokio::time::sleep(Duration::from_millis(CHUNK_DELAY_MS)).await;
                }
            }
        }

        acks.lock().await.remove(&cid);
        log::info!("Kampanye OTA {} selesai diproses untuk {}", cid, did);
    });

    HttpResponse::Ok().json(serde_json::json!({
        "status": "offering",
        "campaign_id": campaign_id,
        "device_id": device_id,
        "chunk_count": chunk_count,
        "fw_version": fw.version,
    }))
}

/// DELETE /api/ota/firmware/{id}
#[delete("/api/ota/firmware/{id}")]
pub async fn delete_firmware(
    req: HttpRequest,
    state: web::Data<AppState>,
    path: web::Path<String>,
) -> impl Responder {
    if !check_api_key(&req, &state.api_key) {
        return HttpResponse::Unauthorized().json(serde_json::json!({"error": "Invalid X-API-Key"}));
    }
    let fw_id = path.into_inner();
    let col = state.db.collection::<FirmwareRecord>("firmwares");
    if let Ok(Some(fw)) = col.find_one(doc! { "firmware_id": &fw_id }, None).await {
        let _ = state.blob_container.blob_client(&fw.blob_name).delete().await;
        let _ = col.delete_one(doc! { "firmware_id": &fw_id }, None).await;
        HttpResponse::Ok().json(serde_json::json!({"deleted": fw_id}))
    } else {
        HttpResponse::NotFound().json(serde_json::json!({"error": "Firmware tidak ditemukan"}))
    }
}

/// GET /api/ota/devices (D1, D2, D4)
#[get("/api/ota/devices")]
pub async fn list_devices(req: HttpRequest, state: web::Data<AppState>) -> impl Responder {
    if !check_api_key(&req, &state.api_key) {
        return HttpResponse::Unauthorized().json(serde_json::json!({"error": "Invalid X-API-Key"}));
    }
    let col = state.db.collection::<mongodb::bson::Document>("devices");
    let mut cursor = match col.find(None, None).await {
        Ok(c) => c,
        Err(e) => return HttpResponse::InternalServerError().json(serde_json::json!({"error": e.to_string()})),
    };
    let mut items = Vec::new();
    while let Some(Ok(d)) = cursor.next().await {
        items.push(d);
    }
    HttpResponse::Ok().json(items)
}