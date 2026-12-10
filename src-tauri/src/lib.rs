use std::{fs::{self, File}, io::{self, copy, Write}, path::{Path, PathBuf}, process::{Command, Stdio}};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

const MODEL_URL: &str = "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf";
const MODEL_FILE: &str = "Qwen3-4B-Q4_K_M.gguf";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalAiPaths { server_path: String, model_path: String }

fn progress(app: &AppHandle, message: impl Into<String>) {
    let _ = app.emit("ai-setup-progress", message.into());
}

fn download_file(app: &AppHandle, url: &str, destination: &Path, label: &str) -> Result<(), String> {
    if destination.exists() && fs::metadata(destination).map(|m| m.len() > 0).unwrap_or(false) { return Ok(()); }
    if let Some(parent) = destination.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let client = reqwest::blocking::Client::builder().user_agent("Qiqi-Companion/0.2").build().map_err(|e| e.to_string())?;
    let mut response = client.get(url).send().map_err(|e| format!("Download konnte nicht gestartet werden ({label}): {e}"))?;
    if !response.status().is_success() { return Err(format!("Download fehlgeschlagen ({label}): HTTP {}", response.status())); }
    let total = response.content_length().unwrap_or(0);
    let partial = destination.with_extension(format!("{}.part", destination.extension().and_then(|s| s.to_str()).unwrap_or("bin")));
    let mut output = File::create(&partial).map_err(|e| e.to_string())?;
    let mut downloaded: u64 = 0;
    let mut buffer = [0u8; 1024 * 1024];
    loop {
        use std::io::Read;
        let count = response.read(&mut buffer).map_err(|e| format!("Download unterbrochen ({label}): {e}"))?;
        if count == 0 { break; }
        io::Write::write_all(&mut output, &buffer[..count]).map_err(|e| e.to_string())?;
        downloaded += count as u64;
        if total > 0 {
            let percent = downloaded.saturating_mul(100) / total;
            progress(app, format!("{label}: {percent}% ({:.2} / {:.2} GB)", downloaded as f64 / 1e9, total as f64 / 1e9));
        } else {
            progress(app, format!("{label}: {:.2} GB heruntergeladen", downloaded as f64 / 1e9));
        }
    }
    output.flush().map_err(|e| e.to_string())?;
    if total > 0 && downloaded != total { let _ = fs::remove_file(&partial); return Err(format!("Download unvollständig ({label}): {downloaded} von {total} Bytes.")); }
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
async fn install_local_ai(app: AppHandle) -> Result<LocalAiPaths, String> {
    tauri::async_runtime::spawn_blocking(move || install_local_ai_blocking(app)).await.map_err(|e| format!("Setup-Task fehlgeschlagen: {e}"))?
}

fn install_local_ai_blocking(app: AppHandle) -> Result<LocalAiPaths, String> {
    #[cfg(not(target_os = "windows"))]
    return Err("Der automatische Installer ist derzeit für Windows x64 eingerichtet.".into());
    #[cfg(target_os = "windows")]
    {
        let root = app.path().app_data_dir().map_err(|e| e.to_string())?.join("local-ai");
        let runtime = root.join("runtime");
        let models = root.join("models");
        fs::create_dir_all(&runtime).map_err(|e| e.to_string())?;
        fs::create_dir_all(&models).map_err(|e| e.to_string())?;
        let model_path = models.join(MODEL_FILE);
        let server_existing = find_file(&runtime, "llama-server.exe");
        if server_existing.is_none() {
            progress(&app, "Suche eine passende offizielle llama.cpp Windows-CUDA-Laufzeit …");
            let client = reqwest::blocking::Client::builder().user_agent("Qiqi-Companion/0.2").build().map_err(|e| e.to_string())?;
            let release: serde_json::Value = client.get("https://api.github.com/repos/ggml-org/llama.cpp/releases/latest").send().map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?.json().map_err(|e| e.to_string())?;
            let assets = release["assets"].as_array().ok_or("GitHub hat keine Release-Dateien geliefert.")?;
            let cuda_asset = assets.iter().find(|a| {
                let n = a["name"].as_str().unwrap_or("").to_ascii_lowercase();
                n.contains("win-cuda-12") && n.contains("bin") && n.ends_with("x64.zip") && !n.starts_with("cudart")
            });
            let cuda_runtime = cuda_asset.and_then(|main| {
                let n = main["name"].as_str().unwrap_or("");
                let version = n.split("win-cuda-").nth(1)?.split('-').next()?.to_ascii_lowercase();
                assets.iter().find(|a| {
                    let candidate = a["name"].as_str().unwrap_or("").to_ascii_lowercase();
                    candidate.starts_with("cudart-llama-bin-win-cuda-") && candidate.contains(&version) && candidate.ends_with("x64.zip")
                })
            });
            let (main_asset, runtime_asset) = if let (Some(main), Some(cuda)) = (cuda_asset, cuda_runtime) {
                (main, Some(cuda))
            } else {
                let cpu = assets.iter().find(|a| {
                    let n = a["name"].as_str().unwrap_or("").to_ascii_lowercase();
                    n.contains("win-cpu") && n.contains("bin") && n.ends_with("x64.zip")
                }).ok_or("Weder ein vollständiges CUDA-12- noch ein CPU-Windows-x64-Paket wurde im llama.cpp-Release gefunden.")?;
                (cpu, None)
            };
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
            progress(&app, "Lade Qwen3 4B Q4_K_M herunter (ca. 2,5 GB) …");
            download_file(&app, MODEL_URL, &model_path, "GGUF-Modell")?;
        }
        let server = find_file(&runtime, "llama-server.exe").ok_or("llama-server.exe wurde nach dem Entpacken nicht gefunden.")?;
        progress(&app, "Lokale KI ist eingerichtet.");
        Ok(LocalAiPaths { server_path: server.to_string_lossy().to_string(), model_path: model_path.to_string_lossy().to_string() })
    }
}

#[tauri::command]
fn start_llama_server(server_path: String, model_path: String) -> Result<String, String> {
    if !Path::new(&server_path).is_file() { return Err("llama-server.exe wurde nicht gefunden. Bitte zuerst die lokale KI einrichten.".into()); }
    if !Path::new(&model_path).is_file() { return Err("GGUF-Modell wurde nicht gefunden. Bitte zuerst die lokale KI einrichten.".into()); }
    let mut command = Command::new(&server_path);
    command.args(["-m", model_path.as_str(), "--host", "127.0.0.1", "--port", "8080", "-ngl", "20", "--ctx-size", "4096", "--jinja"])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    command.spawn().map_err(|e| format!("llama-server konnte nicht gestartet werden: {e}"))?;
    Ok("llama-server wurde gestartet. Die Verbindung wird in wenigen Sekunden geprüft.".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![install_local_ai, start_llama_server])
        .run(tauri::generate_context!())
        .expect("Qiqi Companion failed");
}
