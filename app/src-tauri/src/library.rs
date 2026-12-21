use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use notify::event::{ModifyKind, RenameMode};
use notify::{EventKind, RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{DebounceEventResult, Debouncer, RecommendedCache, new_debouncer};
use rusqlite::Connection;
use walkdir::WalkDir;

use crate::db::{self, Folder};
use crate::error::{Error, Result};
use crate::import::{self, ImportOutcome};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    LibraryChanged,
    ImportError { path: String, message: String },
}

enum Job {
    ScanAll,
    ScanFolder(i64),
    Import(i64, PathBuf),
    Remove(PathBuf),
    Shutdown,
}

type SharedFolders = Arc<Mutex<Vec<(i64, PathBuf)>>>;
type PendingScans = Arc<Mutex<HashSet<i64>>>;
type OnChange = Arc<dyn Fn(Event) + Send + Sync + 'static>;

pub struct Library {
    tx: Option<Sender<Job>>,
    worker: Option<JoinHandle<()>>,
    debouncer: Mutex<Option<Debouncer<RecommendedWatcher, RecommendedCache>>>,
    watched: SharedFolders,
    pending_scans: PendingScans,
    on_change: OnChange,
}

impl Library {
    pub fn start(
        db_path: PathBuf,
        data_dir: PathBuf,
        on_change: impl Fn(Event) + Send + Sync + 'static,
    ) -> Result<Self> {
        let mut conn = db::open(&db_path)?;
        let initial_folders = db::list_folders(&conn)?;

        let watched: SharedFolders = Arc::new(Mutex::new(Vec::new()));
        let pending_scans: PendingScans = Arc::new(Mutex::new(HashSet::new()));
        let on_change: OnChange = Arc::new(on_change);
        let (tx, rx) = mpsc::channel::<Job>();

        let debouncer_tx = tx.clone();
        let debouncer_watched = Arc::clone(&watched);
        let debouncer_pending = Arc::clone(&pending_scans);
        let mut debouncer = new_debouncer(
            Duration::from_secs(2),
            Some(Duration::from_secs(2)),
            move |result: DebounceEventResult| {
                handle_debounce_result(result, &debouncer_watched, &debouncer_pending, &debouncer_tx);
            },
        )?;

        {
            let mut guard = watched.lock().expect("watched folders mutex poisoned");
            for folder in &initial_folders {
                let path = PathBuf::from(&folder.path);
                if path.is_dir() && debouncer.watch(&path, RecursiveMode::Recursive).is_ok() {
                    guard.push((folder.id, path));
                }
            }
        }

        let worker_cb = Arc::clone(&on_change);
        let worker_pending = Arc::clone(&pending_scans);
        let worker = thread::Builder::new()
            .name("lampwick-importer".to_string())
            .spawn(move || {
                while let Ok(job) = rx.recv() {
                    if matches!(job, Job::Shutdown) {
                        break;
                    }
                    if let Job::ScanFolder(fid) = job {
                        worker_pending
                            .lock()
                            .expect("pending scans mutex poisoned")
                            .remove(&fid);
                    }
                    process_job(&mut conn, &data_dir, job, worker_cb.as_ref());
                }
            })?;

        let _ = tx.send(Job::ScanAll);

        Ok(Self {
            tx: Some(tx),
            worker: Some(worker),
            debouncer: Mutex::new(Some(debouncer)),
            watched,
            pending_scans,
            on_change,
        })
    }

    pub fn add_folder(&self, conn: &Connection, path: &Path) -> Result<Folder> {
        if !path.exists() || !path.is_dir() {
            return Err(Error::InvalidFolder(path.display().to_string()));
        }
        let canonical = fs::canonicalize(path)?;
        let canonical_str = canonical.to_string_lossy().into_owned();

        let existing = db::list_folders(conn)?;
        for folder in existing {
            let existing_path = PathBuf::from(&folder.path);
            if canonical == existing_path
                || canonical.starts_with(&existing_path)
                || existing_path.starts_with(&canonical)
            {
                return Err(Error::FolderOverlap(canonical_str));
            }
        }

        let folder = db::insert_folder(conn, &canonical_str, db::now_unix())?;

        {
            let mut debouncer = self.debouncer.lock().expect("debouncer mutex poisoned");
            if let Some(ref mut d) = *debouncer {
                d.watch(&canonical, RecursiveMode::Recursive)?;
            }
        }
        {
            let mut watched = self.watched.lock().expect("watched folders mutex poisoned");
            watched.push((folder.id, canonical));
        }

        if let Some(ref tx) = self.tx {
            queue_folder_scan(&self.pending_scans, tx, folder.id);
        }

        Ok(folder)
    }

    pub fn remove_folder(&self, conn: &Connection, id: i64) -> Result<()> {
        let folder = db::get_folder(conn, id)?
            .ok_or_else(|| Error::NotFound(format!("folder {id}")))?;
        let folder_path = PathBuf::from(&folder.path);

        {
            let mut debouncer = self.debouncer.lock().expect("debouncer mutex poisoned");
            if let Some(ref mut d) = *debouncer {
                let _ = d.unwatch(&folder_path);
            }
        }
        {
            let mut watched = self.watched.lock().expect("watched folders mutex poisoned");
            watched.retain(|(fid, _)| *fid != id);
        }

        db::mark_folder_books_missing(conn, id, db::now_unix())?;
        db::delete_folder(conn, id)?;
        (self.on_change)(Event::LibraryChanged);

        Ok(())
    }

    pub fn refresh(&self, conn: &mut Connection, data_dir: &Path) -> Result<usize> {
        for folder in db::list_folders(conn)? {
            scan_folder_inner(
                conn,
                data_dir,
                folder.id,
                Path::new(&folder.path),
                &*self.on_change,
            );
        }
        let ids = db::delete_gone_books(conn)?;
        let books = data_dir.join("books");
        for id in &ids {
            let _ = fs::remove_dir_all(books.join(id.to_string()));
            let _ = fs::remove_dir_all(books.join(format!("{id}.tmp")));
        }
        (self.on_change)(Event::LibraryChanged);
        Ok(ids.len())
    }

    pub fn queue_scan_all(&self) {
        if let Some(ref tx) = self.tx {
            let _ = tx.send(Job::ScanAll);
        }
    }
}

impl Drop for Library {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.debouncer.lock() {
            guard.take();
        }
        if let Some(tx) = self.tx.take() {
            let _ = tx.send(Job::Shutdown);
        }
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

fn queue_folder_scan(pending_scans: &PendingScans, tx: &Sender<Job>, folder_id: i64) {
    let mut guard = pending_scans.lock().expect("pending scans mutex poisoned");
    if guard.insert(folder_id) {
        let _ = tx.send(Job::ScanFolder(folder_id));
    }
}

fn handle_debounce_result(
    result: DebounceEventResult,
    watched: &SharedFolders,
    pending_scans: &PendingScans,
    tx: &Sender<Job>,
) {
    let Ok(events) = result else {
        return;
    };

    let folders = watched.lock().expect("watched folders mutex poisoned").clone();
    if folders.is_empty() {
        return;
    }

    for debounced in events {
        let event = debounced.event;
        match event.kind {
            EventKind::Remove(_) => {
                for path in event.paths {
                    if is_epub_path(&path) && !is_hidden_under_any(&path, &folders) {
                        let _ = tx.send(Job::Remove(path));
                    } else if let Some(fid) = find_folder_id(&path, &folders)
                        && path.extension().is_none()
                    {
                        queue_folder_scan(pending_scans, tx, fid);
                    }
                }
            }
            EventKind::Create(_) => {
                for path in event.paths {
                    let Some(fid) = find_folder_id(&path, &folders) else {
                        continue;
                    };
                    if is_hidden_under(&path, &folders, fid) {
                        continue;
                    }
                    if is_epub_path(&path) && path.is_file() {
                        let _ = tx.send(Job::Import(fid, path));
                    } else if path.is_dir() {
                        queue_folder_scan(pending_scans, tx, fid);
                    }
                }
            }
            EventKind::Modify(ModifyKind::Name(RenameMode::Both)) => {
                if event.paths.len() == 2 {
                    let from = &event.paths[0];
                    let to = &event.paths[1];
                    if is_epub_path(from) {
                        let _ = tx.send(Job::Remove(from.clone()));
                    }
                    if let Some(fid) = find_folder_id(to, &folders)
                        && !is_hidden_under(to, &folders, fid)
                    {
                        if is_epub_path(to) && to.is_file() {
                            let _ = tx.send(Job::Import(fid, to.clone()));
                        } else if to.is_dir() {
                            queue_folder_scan(pending_scans, tx, fid);
                        }
                    }
                }
            }
            EventKind::Modify(ModifyKind::Name(RenameMode::From)) => {
                for path in event.paths {
                    if is_epub_path(&path) {
                        let _ = tx.send(Job::Remove(path));
                    } else if let Some(fid) = find_folder_id(&path, &folders)
                        && path.extension().is_none()
                    {
                        queue_folder_scan(pending_scans, tx, fid);
                    }
                }
            }
            EventKind::Modify(ModifyKind::Name(RenameMode::To)) => {
                for path in event.paths {
                    let Some(fid) = find_folder_id(&path, &folders) else {
                        continue;
                    };
                    if is_hidden_under(&path, &folders, fid) {
                        continue;
                    }
                    if is_epub_path(&path) && path.is_file() {
                        let _ = tx.send(Job::Import(fid, path));
                    } else if path.is_dir() {
                        queue_folder_scan(pending_scans, tx, fid);
                    }
                }
            }
            EventKind::Modify(_) | EventKind::Any | EventKind::Other => {
                for path in event.paths {
                    let Some(fid) = find_folder_id(&path, &folders) else {
                        continue;
                    };
                    if is_hidden_under(&path, &folders, fid) {
                        continue;
                    }
                    if is_epub_path(&path) {
                        if path.is_file() {
                            let _ = tx.send(Job::Import(fid, path));
                        } else if !path.exists() {
                            let _ = tx.send(Job::Remove(path));
                        }
                    }
                }
            }
            EventKind::Access(_) => {}
        }
    }
}

fn process_job(
    conn: &mut Connection,
    data_dir: &Path,
    job: Job,
    on_change: &(dyn Fn(Event) + Send + Sync),
) {
    match job {
        Job::Shutdown => {}
        Job::ScanAll => {
            let Ok(folders) = db::list_folders(conn) else {
                return;
            };
            let mut any_changed = false;
            for folder in folders {
                if scan_folder_inner(conn, data_dir, folder.id, Path::new(&folder.path), on_change)
                {
                    any_changed = true;
                }
            }
            if any_changed {
                on_change(Event::LibraryChanged);
            }
        }
        Job::ScanFolder(folder_id) => {
            let Ok(Some(folder)) = db::get_folder(conn, folder_id) else {
                return;
            };
            if scan_folder_inner(conn, data_dir, folder.id, Path::new(&folder.path), on_change) {
                on_change(Event::LibraryChanged);
            }
        }
        Job::Import(folder_id, path) => {
            if !path.is_file() {
                return;
            }
            let missing_before = db::count_missing_books(conn).unwrap_or(0);
            match import::import_book(conn, data_dir, Some(folder_id), &path) {
                Ok(outcome) => {
                    let missing_after = db::count_missing_books(conn).unwrap_or(0);
                    if matches!(outcome, ImportOutcome::Imported(_))
                        || missing_after != missing_before
                    {
                        on_change(Event::LibraryChanged);
                    }
                }
                Err(err) => {
                    on_change(Event::ImportError {
                        path: path.to_string_lossy().into_owned(),
                        message: err.to_string(),
                    });
                }
            }
        }
        Job::Remove(path) => {
            if path.exists() {
                return;
            }
            let path_str = path.to_string_lossy().into_owned();
            if let Ok(true) = db::mark_book_missing_by_path(conn, &path_str, db::now_unix()) {
                on_change(Event::LibraryChanged);
            }
        }
    }
}

fn scan_folder_inner(
    conn: &mut Connection,
    data_dir: &Path,
    folder_id: i64,
    folder_path: &Path,
    on_change: &(dyn Fn(Event) + Send + Sync),
) -> bool {
    let mut changed = false;
    let mut seen_paths = HashSet::new();
    let missing_before = db::count_missing_books(conn).unwrap_or(0);

    if folder_path.is_dir() {
        let walker = WalkDir::new(folder_path)
            .follow_links(false)
            .into_iter()
            .filter_entry(|entry| entry.depth() == 0 || !is_hidden_name(entry.file_name()));

        for entry in walker.filter_map(std::result::Result::ok) {
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            if !is_epub_path(path) {
                continue;
            }
            let path_str = path.to_string_lossy().into_owned();
            seen_paths.insert(path_str.clone());

            match import::import_book(conn, data_dir, Some(folder_id), path) {
                Ok(outcome) => {
                    if matches!(outcome, ImportOutcome::Imported(_)) {
                        changed = true;
                    }
                }
                Err(err) => {
                    on_change(Event::ImportError {
                        path: path_str,
                        message: err.to_string(),
                    });
                }
            }
        }
    }

    if !changed && db::count_missing_books(conn).unwrap_or(0) != missing_before {
        changed = true;
    }

    if let Ok(existing_books) = db::list_folder_book_paths(conn, folder_id) {
        for (book_id, book_path, missing_at) in existing_books {
            if !seen_paths.contains(&book_path)
                && missing_at.is_none()
                && import::mark_missing(conn, book_id).is_ok()
            {
                changed = true;
            }
        }
    }

    changed
}

fn find_folder_id(path: &Path, folders: &[(i64, PathBuf)]) -> Option<i64> {
    folders
        .iter()
        .find(|(_, root)| path.starts_with(root))
        .map(|(id, _)| *id)
}

fn is_hidden_under(path: &Path, folders: &[(i64, PathBuf)], folder_id: i64) -> bool {
    let Some((_, root)) = folders.iter().find(|(id, _)| *id == folder_id) else {
        return false;
    };
    let Ok(rel) = path.strip_prefix(root) else {
        return false;
    };
    rel.components().any(|c| is_hidden_name(c.as_os_str()))
}

fn is_hidden_under_any(path: &Path, folders: &[(i64, PathBuf)]) -> bool {
    if let Some(fid) = find_folder_id(path, folders) {
        is_hidden_under(path, folders, fid)
    } else {
        false
    }
}

fn is_hidden_name(name: &std::ffi::OsStr) -> bool {
    name.to_str().is_some_and(|s| s.starts_with('.'))
}

fn is_epub_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("epub"))
}
