pub mod commands;
pub mod db;
pub mod epub;
pub mod error;
pub mod import;
pub mod library;
pub mod migrate;
pub mod normalize;
pub mod protocol;

use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use rusqlite::Connection;
use serde::Serialize;
use tauri::{Emitter, Manager};

use crate::library::{Event, Library};

pub struct AppState {
    pub db: Arc<Mutex<Connection>>,
    pub data_dir: PathBuf,
    pub books_root: Arc<PathBuf>,
    pub library: Arc<Library>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportErrorPayload {
    path: String,
    message: String,
}

static START: OnceLock<Instant> = OnceLock::new();

pub(crate) fn elapsed_ms() -> f64 {
    START
        .get()
        .map(|start| start.elapsed().as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = START.set(Instant::now());
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            if let Some(old) = migrate::legacy_dir(&data_dir)
                && let Err(e) = migrate::copy_legacy_data(&old, &data_dir)
            {
                eprintln!("legacy data copy failed: {e}");
            }
            std::fs::create_dir_all(&data_dir)?;
            let books_dir = data_dir.join("books");
            std::fs::create_dir_all(&books_dir)?;
            let books_root = std::fs::canonicalize(&books_dir).unwrap_or(books_dir);
            let db_path = data_dir.join("library.sqlite");
            let conn = db::open(&db_path)?;

            let handle = app.handle().clone();
            let library = Library::start(db_path, data_dir.clone(), move |event| match event {
                Event::LibraryChanged => {
                    let _ = handle.emit("library-changed", ());
                }
                Event::ImportError { path, message } => {
                    let _ = handle.emit("import-error", ImportErrorPayload { path, message });
                }
            })?;

            #[cfg(target_os = "macos")]
            for window in app.webview_windows().values() {
                if let Ok(ns_window) = window.ns_window() {
                    let ns_window = ns_window.cast::<objc2::runtime::AnyObject>();
                    unsafe {
                        let _: () = objc2::msg_send![ns_window, disableCursorRects];
                    }
                }
            }

            app.manage(AppState {
                db: Arc::new(Mutex::new(conn)),
                data_dir,
                books_root: Arc::new(books_root),
                library: Arc::new(library),
            });
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("book", |ctx, request, responder| {
            let books_root = Arc::clone(&ctx.app_handle().state::<AppState>().books_root);
            let uri_path = request.uri().path().to_string();
            tauri::async_runtime::spawn_blocking(move || {
                let served = protocol::serve_from_books_root(&books_root, &uri_path);
                let cache_control = if served.status == 200 {
                    "public, max-age=3600"
                } else {
                    "no-store"
                };
                let response = tauri::http::Response::builder()
                    .status(served.status)
                    .header("Content-Type", served.content_type)
                    .header("Cache-Control", cache_control)
                    .header("Access-Control-Allow-Origin", "*")
                    .body(served.body)
                    .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()));
                responder.respond(response);
            });
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_folders,
            commands::add_folder,
            commands::remove_folder,
            commands::refresh_library,
            commands::list_books,
            commands::get_book,
            commands::get_toc,
            commands::get_progress,
            commands::set_progress,
            commands::list_bookmarks,
            commands::add_bookmark,
            commands::delete_bookmark,
            commands::set_finished,
            commands::list_highlights,
            commands::add_highlight,
            commands::update_highlight,
            commands::reanchor_highlight,
            commands::delete_highlight,
            commands::list_all_highlights,
            commands::search_book,
            commands::search_all,
            commands::perf_mark,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
