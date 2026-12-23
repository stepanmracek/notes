mod notes;

use notes::{Node, NoteText, Res};
use notify_debouncer_mini::{
    new_debouncer, notify::RecursiveMode, DebounceEventResult, DebouncedEventBatch, Debouncer,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

type Watcher = Debouncer<notify_debouncer_mini::notify::RecommendedWatcher>;

#[derive(Default)]
struct AppState {
    root: Option<PathBuf>,
    watcher: Option<Watcher>,
}

type Shared = Mutex<AppState>;

#[derive(Serialize, Deserialize, Default)]
struct Config {
    workspace: Option<PathBuf>,
}

fn config_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("config.json"))
}

fn load_config(app: &AppHandle) -> Config {
    config_path(app)
        .and_then(|p| fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_config(app: &AppHandle, cfg: &Config) -> Res<()> {
    let p = config_path(app).ok_or("No config directory")?;
    if let Some(d) = p.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let data = serde_json::to_vec_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(p, data).map_err(|e| e.to_string())
}

fn start_watcher(app: &AppHandle, root: &PathBuf) -> Option<Watcher> {
    let handle = app.clone();
    let mut deb = new_debouncer(Duration::from_millis(250), move |res: DebounceEventResult| {
        let relevant = match res {
            // Ignore our own temp files from atomic writes.
            Ok(DebouncedEventBatch::Events(events)) => events.iter().any(|e| {
                !e.path
                    .file_name()
                    .map(|n| n.to_string_lossy().ends_with(".tmp"))
                    .unwrap_or(false)
            }),
            Ok(_) => true,
            Err(_) => false,
        };
        if relevant {
            let _ = handle.emit("fs-changed", ());
        }
    })
    .ok()?;
    deb.watcher().watch(root, RecursiveMode::Recursive).ok()?;
    Some(deb)
}

fn open_workspace(app: &AppHandle, state: &Shared, root: PathBuf) {
    let watcher = start_watcher(app, &root);
    // Let the webview load images from the notes folder (asset:// URLs).
    let _ = app.asset_protocol_scope().allow_directory(&root, true);
    let mut s = state.lock().unwrap();
    s.watcher = None; // drop old watcher first
    s.root = Some(root);
    s.watcher = watcher;
}

fn root(state: &State<Shared>) -> Res<PathBuf> {
    state.lock().unwrap().root.clone().ok_or_else(|| "No workspace selected".into())
}

#[tauri::command]
fn get_workspace(state: State<Shared>) -> Option<String> {
    state.lock().unwrap().root.as_ref().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn set_workspace(app: AppHandle, state: State<Shared>, path: String) -> Res<()> {
    let p = PathBuf::from(&path);
    if !p.is_dir() {
        return Err(format!("Not a directory: {path}"));
    }
    let p = p.canonicalize().unwrap_or(p);
    save_config(&app, &Config { workspace: Some(p.clone()) })?;
    open_workspace(&app, &state, p);
    Ok(())
}

#[tauri::command]
fn list_tree(state: State<Shared>) -> Res<Vec<Node>> {
    notes::list(&root(&state)?)
}

#[tauri::command]
fn read_note(state: State<Shared>, id: String) -> Res<String> {
    notes::read(&root(&state)?, &id)
}

#[tauri::command]
fn read_all_notes(state: State<Shared>) -> Res<Vec<NoteText>> {
    notes::read_all(&root(&state)?)
}

#[tauri::command]
fn write_note(state: State<Shared>, id: String, content: String) -> Res<()> {
    notes::write(&root(&state)?, &id, &content)
}

#[tauri::command]
fn create_note(state: State<Shared>, parent: String, name: String) -> Res<String> {
    notes::create(&root(&state)?, &parent, &name)
}

#[tauri::command]
fn rename_note(state: State<Shared>, id: String, name: String) -> Res<String> {
    notes::rename(&root(&state)?, &id, &name)
}

#[tauri::command]
fn move_note(state: State<Shared>, id: String, parent: String) -> Res<String> {
    notes::move_to(&root(&state)?, &id, &parent)
}

#[tauri::command]
fn note_dir(state: State<Shared>, id: String) -> Res<String> {
    Ok(notes::note_dir(&root(&state)?, &id)?.to_string_lossy().into_owned())
}

fn header(request: &tauri::ipc::Request, name: &str) -> Res<String> {
    let v = request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("Missing {name} header"))?;
    Ok(percent_encoding::percent_decode_str(v).decode_utf8_lossy().into_owned())
}

/// Body: the raw image bytes. Headers: x-note-id, x-file-name (URI-encoded).
#[tauri::command]
fn save_attachment(state: State<Shared>, request: tauri::ipc::Request) -> Res<String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("Expected raw image data".into());
    };
    let id = header(&request, "x-note-id")?;
    let name = header(&request, "x-file-name")?;
    notes::save_attachment(&root(&state)?, &id, &name, data)
}

#[tauri::command]
fn delete_note(state: State<Shared>, id: String) -> Res<()> {
    notes::delete(&root(&state)?, &id)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage::<Shared>(Mutex::new(AppState::default()))
        .setup(|app| {
            let handle = app.handle().clone();
            if let Some(ws) = load_config(&handle).workspace {
                if ws.is_dir() {
                    open_workspace(&handle, &app.state::<Shared>(), ws);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_workspace,
            set_workspace,
            list_tree,
            read_note,
            read_all_notes,
            write_note,
            create_note,
            rename_note,
            move_note,
            delete_note,
            note_dir,
            save_attachment
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
