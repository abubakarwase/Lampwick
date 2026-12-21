use std::path::Path;
use std::sync::Arc;

use tauri::State;

use crate::AppState;
use crate::db::{
    self, BookDetail, BookSummary, Bookmark, Folder, GlobalSearch, Highlight, LibraryHighlight,
    Progress, SearchHit, TocEntry,
};
use crate::error::{Error, Result};

async fn run_blocking<T, F>(f: F) -> Result<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|err| Error::Invalid(err.to_string()))?
}

#[tauri::command]
pub async fn list_folders(state: State<'_, AppState>) -> Result<Vec<Folder>> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::list_folders(&conn)
    })
    .await
}

#[tauri::command]
pub async fn add_folder(state: State<'_, AppState>, path: String) -> Result<Folder> {
    let db = Arc::clone(&state.db);
    let library = Arc::clone(&state.library);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        library.add_folder(&conn, Path::new(&path))
    })
    .await
}

#[tauri::command]
pub async fn remove_folder(state: State<'_, AppState>, id: i64) -> Result<()> {
    let db = Arc::clone(&state.db);
    let library = Arc::clone(&state.library);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        library.remove_folder(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn refresh_library(state: State<'_, AppState>) -> Result<usize> {
    let db = Arc::clone(&state.db);
    let library = Arc::clone(&state.library);
    let data_dir = state.data_dir.clone();
    run_blocking(move || {
        let mut conn = db.lock().expect("db mutex poisoned");
        library.refresh(&mut conn, &data_dir)
    })
    .await
}

#[tauri::command]
pub async fn list_books(state: State<'_, AppState>) -> Result<Vec<BookSummary>> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::list_books(&conn)
    })
    .await
}

#[tauri::command]
pub async fn get_book(state: State<'_, AppState>, id: i64) -> Result<BookDetail> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::get_book(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn get_toc(state: State<'_, AppState>, book_id: i64) -> Result<Vec<TocEntry>> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::get_toc(&conn, book_id)
    })
    .await
}

#[tauri::command]
pub async fn get_progress(state: State<'_, AppState>, book_id: i64) -> Result<Option<Progress>> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::get_progress(&conn, book_id)
    })
    .await
}

#[tauri::command]
pub async fn set_progress(
    state: State<'_, AppState>,
    book_id: i64,
    chapter_idx: i64,
    block: i64,
    block_offset: f64,
    percent: f64,
) -> Result<()> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let mut conn = db.lock().expect("db mutex poisoned");
        db::set_progress(&mut conn, book_id, chapter_idx, block, block_offset, percent)
    })
    .await
}

#[tauri::command]
pub async fn list_bookmarks(state: State<'_, AppState>, book_id: i64) -> Result<Vec<Bookmark>> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::list_bookmarks(&conn, book_id)
    })
    .await
}

#[tauri::command]
pub async fn add_bookmark(
    state: State<'_, AppState>,
    book_id: i64,
    chapter_idx: i64,
    block: i64,
    label: Option<String>,
) -> Result<Bookmark> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::add_bookmark(&conn, book_id, chapter_idx, block, label.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn delete_bookmark(state: State<'_, AppState>, id: i64) -> Result<()> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::delete_bookmark(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn set_finished(
    state: State<'_, AppState>,
    book_id: i64,
    finished: bool,
) -> Result<()> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::set_finished(&conn, book_id, finished)
    })
    .await
}

#[tauri::command]
pub async fn list_highlights(state: State<'_, AppState>, book_id: i64) -> Result<Vec<Highlight>> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::list_highlights(&conn, book_id)
    })
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn add_highlight(
    state: State<'_, AppState>,
    book_id: i64,
    chapter_idx: i64,
    start_block: i64,
    start_offset: i64,
    end_block: i64,
    end_offset: i64,
    text: String,
    color: String,
    note: Option<String>,
) -> Result<Highlight> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::add_highlight(
            &conn,
            book_id,
            chapter_idx,
            start_block,
            start_offset,
            end_block,
            end_offset,
            &text,
            &color,
            note.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn update_highlight(
    state: State<'_, AppState>,
    id: i64,
    color: String,
    note: Option<String>,
) -> Result<Highlight> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::update_highlight(&conn, id, &color, note.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn reanchor_highlight(
    state: State<'_, AppState>,
    id: i64,
    chapter_idx: i64,
    start_block: i64,
    start_offset: i64,
    end_block: i64,
    end_offset: i64,
) -> Result<()> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::reanchor_highlight(
            &conn,
            id,
            chapter_idx,
            start_block,
            start_offset,
            end_block,
            end_offset,
        )
    })
    .await
}

#[tauri::command]
pub async fn delete_highlight(state: State<'_, AppState>, id: i64) -> Result<()> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::delete_highlight(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn list_all_highlights(state: State<'_, AppState>) -> Result<Vec<LibraryHighlight>> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::list_all_highlights(&conn)
    })
    .await
}

#[tauri::command]
pub async fn search_book(
    state: State<'_, AppState>,
    book_id: i64,
    query: String,
) -> Result<Vec<SearchHit>> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::search_book(&conn, book_id, &query)
    })
    .await
}

#[tauri::command]
pub async fn search_all(state: State<'_, AppState>, query: String) -> Result<GlobalSearch> {
    let db = Arc::clone(&state.db);
    run_blocking(move || {
        let conn = db.lock().expect("db mutex poisoned");
        db::search_all(&conn, &query)
    })
    .await
}

#[tauri::command]
pub fn perf_mark(label: String, ms: Option<f64>) {
    if std::env::var_os("LAMPWICK_PERF").is_none() {
        return;
    }
    let elapsed = crate::elapsed_ms();
    let extra = ms.map(|v| format!(" ms={v:.1}")).unwrap_or_default();
    eprintln!("[perf] {label} t={elapsed:.1}ms{extra}");
}
