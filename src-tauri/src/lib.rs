use std::{fs::{self, File, OpenOptions}, io::{copy, Read, Write}, path::{Path, PathBuf}, process::{Child, Command, Stdio}, net::TcpListener, sync::{Arc, Mutex, OnceLock, atomic::{AtomicU64, Ordering}}, thread};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Copy)]
struct ModelSpec { id: &'static str, name: &'static str, url: &'static str, file: &'static str, description: &'static str }

const MODELS: &[ModelSpec] = &[
    ModelSpec {
        id: "qwen3-4b",
        name: "Qwen3-4B Q4_K_M",
        url: "https://huggingface.co/ggml-org/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
        file: "Qwen3-4B-Q4_K_M.gguf",
        description: "Qwen3 4B · Q4_K_M · Standardmodell",
    },
    ModelSpec {
        id: "qwen3-4b-uncensored",
        name: "Qwen3-4B-Instruct-Uncensored IQ4_NL",
        url: "https://huggingface.co/PJRM/Qwen3-4B-Instruct-Uncensored-IQ4_NL-GGUF/resolve/main/qwen3-4b-instruct-uncensored-iq4_nl-imat.gguf",
        file: "Qwen3-4B-Instruct-Uncensored-IQ4_NL.gguf",
        description: "Qwen3 4B · IQ4_NL · Uncensored-Ableitung von backpropSukuna",
    },
];

fn model_spec(model_id: &str) -> Result<ModelSpec, String> {
    MODELS.iter().copied().find(|model| model.id == model_id)
        .ok_or_else(|| format!("Unbekannte Modell-Auswahl: {model_id}"))
}

static LLAMA_PROCESS: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
static ACTIVE_MODEL_PATH: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalAiPaths { server_path: String, model_path: String, model_id: String, model_name: String }

fn progress(app: &AppHandle, message: impl Into<String>) {
    let _ = app.emit("ai-setup-progress", message.into());
}

fn download_file(app: &AppHandle, url: &str, destination: &Path, label: &str) -> Result<(), String> {
    if destination.exists() && fs::metadata(destination).map(|m| m.len() > 0).unwrap_or(false) { return Ok(()); }
    if let Some(parent) = destination.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let client = reqwest::blocking::Client::builder()
        .user_agent("Qiqi-Companion/0.4")
        .connect_timeout(std::time::Duration::from_secs(30))
        .timeout(std::time::Duration::from_secs(1800))
        .pool_max_idle_per_host(8)
        .build().map_err(|e| e.to_string())?;

    // Hugging Face supports byte ranges for large GGUF assets. Use four independent
    // ranges when advertised; otherwise fall back to a resumable single stream.
    let head = client.head(url).send().ok();
    let total = head.as_ref().and_then(|r| r.content_length());
    let ranges = head.as_ref().and_then(|r| r.headers().get(reqwest::header::ACCEPT_RANGES))
        .and_then(|v| v.to_str().ok()).map(|v| v.to_ascii_lowercase().contains("bytes")).unwrap_or(false);

    if ranges {
        if let Some(total) = total.filter(|n| *n > 64 * 1024 * 1024) {
            let chunks = 4u64;
            let shared = Arc::new(AtomicU64::new(0));
            let started = Arc::new(std::time::Instant::now());
            let mut jobs = Vec::new();
            for index in 0..chunks {
                let start = total * index / chunks;
                let end = (total * (index + 1) / chunks).saturating_sub(1);
                let part = destination.with_extension(format!("part{index}"));
                let c = client.clone();
                let u = url.to_string();
                let a = app.clone();
                let l = label.to_string();
                let counter = shared.clone();
                let clock = started.clone();
                jobs.push(thread::spawn(move || -> Result<(), String> {
                    let mut response = c.get(&u).header(reqwest::header::RANGE, format!("bytes={start}-{end}"))
                        .send().map_err(|e| format!("Download-Abschnitt {index} fehlgeschlagen: {e}"))?;
                    if response.status() != reqwest::StatusCode::PARTIAL_CONTENT {
                        return Err(format!("Server unterstützt Range-Download nicht zuverlässig (HTTP {}).", response.status()));
                    }
                    let mut out = File::create(&part).map_err(|e| e.to_string())?;
                    let mut buffer = vec![0u8; 2 * 1024 * 1024];
                    loop {
                        let n = response.read(&mut buffer).map_err(|e| e.to_string())?;
                        if n == 0 { break; }
                        out.write_all(&buffer[..n]).map_err(|e| e.to_string())?;
                        let done = counter.fetch_add(n as u64, Ordering::Relaxed) + n as u64;
                        let pct = done.saturating_mul(100) / total;
                        let seconds = clock.elapsed().as_secs_f64().max(0.1);
                        let speed = done as f64 / seconds / 1_000_000.0;
                        progress(&a, format!("{l}: {pct}% · {:.1}/{:.1} GB · {:.1} MB/s", done as f64/1e9, total as f64/1e9, speed));
                    }
                    out.flush().map_err(|e| e.to_string())?;
                    let expected = end - start + 1;
                    let actual = fs::metadata(&part).map_err(|e| e.to_string())?.len();
                    if actual != expected { return Err(format!("Download-Abschnitt {index} unvollständig ({actual}/{expected} Bytes).")); }
                    Ok(())
                }));
            }
            let mut all_ok = true;
            for job in jobs {
                match job.join() { Ok(Ok(())) => {}, Ok(Err(_)) | Err(_) => all_ok = false }
            }
            if all_ok {
                let mut output = File::create(destination).map_err(|e| e.to_string())?;
                for index in 0..chunks {
                    let part = destination.with_extension(format!("part{index}"));
                    let mut input = File::open(&part).map_err(|e| e.to_string())?;
                    copy(&mut input, &mut output).map_err(|e| e.to_string())?;
                    let _ = fs::remove_file(part);
                }
                output.flush().map_err(|e| e.to_string())?;
                if fs::metadata(destination).map_err(|e| e.to_string())?.len() == total { return Ok(()); }
                let _ = fs::remove_file(destination);
            }
            for index in 0..chunks { let _ = fs::remove_file(destination.with_extension(format!("part{index}"))); }
            progress(app, format!("{label}: paralleler Download nicht verfügbar, wechsle auf fortsetzbaren Einzel-Download …"));
        }
    }

    let partial = destination.with_extension("download.part");
    let mut existing = fs::metadata(&partial).map(|m| m.len()).unwrap_or(0);
    let mut request = client.get(url);
    if existing > 0 { request = request.header(reqwest::header::RANGE, format!("bytes={existing}-")); }
    let mut response = request.send().map_err(|e| format!("Download konnte nicht gestartet werden ({label}): {e}"))?;
    if existing > 0 && response.status() != reqwest::StatusCode::PARTIAL_CONTENT {
        let _ = fs::remove_file(&partial);
        existing = 0;
        response = client.get(url).send().map_err(|e| format!("Download konnte nicht neu gestartet werden ({label}): {e}"))?;
    }
    if !response.status().is_success() && response.status() != reqwest::StatusCode::PARTIAL_CONTENT {
        return Err(format!("Download fehlgeschlagen ({label}): HTTP {}", response.status()));
    }
    let total = response.content_length().unwrap_or(0) + existing;
    let mut output = OpenOptions::new().create(true).append(existing > 0).write(true).open(&partial).map_err(|e| e.to_string())?;
    let mut downloaded = existing;
    let download_started = std::time::Instant::now();
    let mut last_report = std::time::Instant::now();
    let mut buffer = vec![0u8; 4 * 1024 * 1024];
    loop {
        let count = response.read(&mut buffer).map_err(|e| format!("Download unterbrochen ({label}); Teil-Datei bleibt für Fortsetzung erhalten: {e}"))?;
        if count == 0 { break; }
        output.write_all(&buffer[..count]).map_err(|e| e.to_string())?;
        downloaded += count as u64;
        if last_report.elapsed() >= std::time::Duration::from_millis(500) {
            let percent = if total > 0 { downloaded.saturating_mul(100) / total } else { 0 };
            let speed = downloaded.saturating_sub(existing) as f64 / download_started.elapsed().as_secs_f64().max(0.1) / 1_000_000.0;
            progress(app, format!("{label}: {percent}% · {:.1}/{:.1} GB · {:.1} MB/s", downloaded as f64/1e9, total as f64/1e9, speed));
            last_report = std::time::Instant::now();
        }
    }
    output.flush().map_err(|e| e.to_string())?;
    if total > 0 && downloaded != total { return Err(format!("Download unvollständig ({label}): {downloaded} von {total} Bytes. Beim nächsten Versuch wird fortgesetzt.")); }
    fs::rename(&partial, destination).map_err(|e| e.to_string())?;
    Ok(())
}

fn extract_zip(zip_path: &Path, destination: &Path) -> Result<(), String> {
    let file = File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("ZIP-Archiv ungültig: {e}"))?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(relative) = entry.enclosed_name().map(PathBuf::from) else { continue; };
        let out = destination.join(relative);
        if entry.is_dir() { fs::create_dir_all(&out).map_err(|e| e.to_string())?; }
        else {
            if let Some(parent) = out.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
            let mut target = File::create(&out).map_err(|e| e.to_string())?;
            copy(&mut entry, &mut target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn find_file(root: &Path, name: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(root).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() && path.file_name().and_then(|n| n.to_str()).map(|n| n.eq_ignore_ascii_case(name)).unwrap_or(false) { return Some(path); }
        if path.is_dir() { if let Some(found) = find_file(&path, name) { return Some(found); } }
    }
    None
}

#[tauri::command]
async fn install_local_ai(app: AppHandle, model_id: String) -> Result<LocalAiPaths, String> {
    tauri::async_runtime::spawn_blocking(move || install_local_ai_blocking(app, model_id)).await.map_err(|e| format!("Setup-Task fehlgeschlagen: {e}"))?
}

fn install_local_ai_blocking(app: AppHandle, model_id: String) -> Result<LocalAiPaths, String> {
    let selected_model = model_spec(&model_id)?;
    #[cfg(not(target_os = "windows"))]
    return Err("Der automatische Installer ist derzeit für Windows x64 eingerichtet.".into());
    #[cfg(target_os = "windows")]
    {
        let root = app.path().app_data_dir().map_err(|e| e.to_string())?.join("local-ai");
        let runtime = root.join("runtime");
        let models = root.join("models");
        fs::create_dir_all(&runtime).map_err(|e| e.to_string())?;
        fs::create_dir_all(&models).map_err(|e| e.to_string())?;
        let model_path = models.join(selected_model.file);
        let server_existing = find_file(&runtime, "llama-server.exe");
        if server_existing.is_none() {
            progress(&app, "Suche offizielle llama.cpp Windows-x64-Pakete …");
            let client = reqwest::blocking::Client::builder()
                .user_agent("Qiqi-Companion/0.3")
                .build().map_err(|e| e.to_string())?;

            // Prüfe mehrere Releases. GitHub benennt die Assets gelegentlich um;
            // deshalb werden nur stabile Merkmale der Windows-x64-Dateien verwendet.
            let releases: serde_json::Value = client
                .get("https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10")
                .send().map_err(|e| format!("GitHub-Releases konnten nicht geladen werden: {e}"))?
                .error_for_status().map_err(|e| format!("GitHub antwortete mit einem Fehler: {e}"))?
                .json().map_err(|e| format!("GitHub-Release-Antwort ist ungültig: {e}"))?;
            let release_list = releases.as_array().ok_or("GitHub hat keine gültige Release-Liste geliefert.")?;

            let mut selected: Option<(serde_json::Value, Option<serde_json::Value>)> = None;
            // Bevorzuge CUDA 12.4, wenn Hauptpaket und passende Runtime vorhanden sind.
            for release in release_list {
                let Some(assets) = release["assets"].as_array() else { continue; };
                let cuda = assets.iter().find(|a| {
                    let n = a["name"].as_str().unwrap_or("").to_ascii_lowercase();
                    n.contains("win-cuda-12.4") && n.contains("x64") && n.ends_with(".zip") && !n.starts_with("cudart")
                });
                if let Some(main) = cuda {
                    let runtime = assets.iter().find(|a| {
                        let n = a["name"].as_str().unwrap_or("").to_ascii_lowercase();
                        n.starts_with("cudart-") && n.contains("win-cuda-12.4") && n.contains("x64") && n.ends_with(".zip")
                    });
                    if let Some(cuda_runtime) = runtime {
                        selected = Some((main.clone(), Some(cuda_runtime.clone())));
                        break;
                    }
                }
            }
            // Falls kein vollständiges CUDA-Paar verfügbar ist, nimm ein offizielles CPU-Paket.
            if selected.is_none() {
                for release in release_list {
                    let Some(assets) = release["assets"].as_array() else { continue; };
                    if let Some(cpu) = assets.iter().find(|a| {
                        let n = a["name"].as_str().unwrap_or("").to_ascii_lowercase();
                        n.contains("win-cpu") && n.contains("x64") && n.ends_with(".zip")
                    }) {
                        selected = Some((cpu.clone(), None));
                        break;
                    }
                }
            }
            let (main_asset, runtime_asset) = selected.ok_or(
                "In den letzten 10 offiziellen llama.cpp-Releases wurde weder ein Windows-x64-CUDA-12.4-Paket mit Runtime noch ein Windows-x64-CPU-Paket gefunden. Bitte später erneut versuchen."
            )?;
            let asset_name = main_asset["name"].as_str().ok_or("Release-Dateiname fehlt.")?;
            let asset_url = main_asset["browser_download_url"].as_str().ok_or("Release-Download-URL fehlt.")?;
            let archive_path = root.join(asset_name);
            download_file(&app, asset_url, &archive_path, "llama.cpp Engine")?;
            progress(&app, "Entpacke llama.cpp …");
            extract_zip(&archive_path, &runtime)?;
            let _ = fs::remove_file(&archive_path);
            if let Some(cuda) = runtime_asset {
                let name = cuda["name"].as_str().unwrap_or("cudart.zip");
                let url = cuda["browser_download_url"].as_str().ok_or("CUDA-Laufzeit-URL fehlt.")?;
                let path = root.join(name);
                download_file(&app, url, &path, "NVIDIA CUDA Laufzeit")?;
                extract_zip(&path, &runtime)?;
                let _ = fs::remove_file(path);
            }
        }
        if !model_path.exists() {
            progress(&app, format!("Lade {} herunter …", selected_model.description));
            download_file(&app, selected_model.url, &model_path, selected_model.name)?;
        }
        let server = find_file(&runtime, "llama-server.exe").ok_or("llama-server.exe wurde nach dem Entpacken nicht gefunden.")?;
        progress(&app, format!("{} ist bereit.", selected_model.name));
        Ok(LocalAiPaths {
            server_path: server.to_string_lossy().to_string(),
            model_path: model_path.to_string_lossy().to_string(),
            model_id: selected_model.id.to_string(),
            model_name: selected_model.name.to_string(),
        })
    }
}

#[tauri::command]
fn delete_local_model(app: AppHandle, model_id: String) -> Result<String, String> {
    let selected_model = model_spec(&model_id)?;
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?.join("local-ai").join("models");
    let model_path = root.join(selected_model.file);
    if !model_path.exists() { return Err(format!("{} ist nicht installiert.", selected_model.name)); }

    // Falls genau dieses Modell durch Qiqi läuft, den eigenen Server zuerst sauber stoppen.
    let process_slot = LLAMA_PROCESS.get_or_init(|| Mutex::new(None));
    let mut process = process_slot.lock().map_err(|_| "Server-Prozessstatus ist nicht verfügbar.")?;
    let active_slot = ACTIVE_MODEL_PATH.get_or_init(|| Mutex::new(None));
    let mut active = active_slot.lock().map_err(|_| "Aktiver Modellstatus ist nicht verfügbar.")?;
    if active.as_ref().map(|p| p == &model_path).unwrap_or(false) {
        if let Some(mut child) = process.take() { let _ = child.kill(); let _ = child.wait(); }
        *active = None;
    }

    fs::remove_file(&model_path).map_err(|e| format!("Modell konnte nicht gelöscht werden: {e}"))?;
    let _ = fs::remove_file(model_path.with_extension("download.part"));
    for index in 0..4 { let _ = fs::remove_file(model_path.with_extension(format!("part{index}"))); }
    Ok(format!("{} wurde vom Gerät gelöscht. Die llama.cpp-Engine bleibt installiert.", selected_model.name))
}

#[tauri::command]
fn start_llama_server(server_path: String, model_path: String) -> Result<String, String> {
    if !Path::new(&server_path).is_file() { return Err("llama-server.exe wurde nicht gefunden. Bitte zuerst die lokale KI einrichten.".into()); }
    if !Path::new(&model_path).is_file() { return Err("GGUF-Modell wurde nicht gefunden. Bitte zuerst die lokale KI einrichten.".into()); }
    let process_slot = LLAMA_PROCESS.get_or_init(|| Mutex::new(None));
    let mut process = process_slot.lock().map_err(|_| "Interner Server-Prozessstatus ist nicht verfügbar.")?;
    if let Some(mut previous) = process.take() {
        let _ = previous.kill();
        let _ = previous.wait();
    }
    if let Some(active) = ACTIVE_MODEL_PATH.get() { if let Ok(mut path) = active.lock() { *path = None; } }
    if let Err(error) = TcpListener::bind(("127.0.0.1", 8080)) {
        return Err(format!("Port 8080 ist bereits belegt. Beende einen alten llama-server.exe-Prozess und versuche es erneut. Details: {error}"));
    }
    let mut command = Command::new(&server_path);
    command.args(["-m", model_path.as_str(), "--host", "127.0.0.1", "--port", "8080", "-ngl", "20", "--ctx-size", "4096", "--jinja", "--temp", "0.72", "--top-p", "0.9", "--repeat-penalty", "1.12"])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    let child = command.spawn().map_err(|e| format!("llama-server konnte nicht gestartet werden: {e}"))?;
    *process = Some(child);
    if let Some(active) = ACTIVE_MODEL_PATH.get() { if let Ok(mut path) = active.lock() { *path = Some(PathBuf::from(&model_path)); } }
    else { let _ = ACTIVE_MODEL_PATH.set(Mutex::new(Some(PathBuf::from(&model_path)))); }
    Ok("llama-server wurde gestartet. Die Verbindung wird in wenigen Sekunden geprüft.".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![install_local_ai, start_llama_server, delete_local_model])
        .build(tauri::generate_context!())
        .expect("Qiqi Companion failed to build");

    app.run(|_app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            if let Some(slot) = LLAMA_PROCESS.get() {
                if let Ok(mut process) = slot.lock() {
                    if let Some(mut child) = process.take() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
            }
            if let Some(active) = ACTIVE_MODEL_PATH.get() { if let Ok(mut path) = active.lock() { *path = None; } }
        }
    });
}
