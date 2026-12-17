use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use rusqlite::{Connection, params};

use crate::db;
use crate::epub::Epub;
use crate::error::Result;
use crate::normalize::{self, Chapter};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImportOutcome {
    Imported(i64),
    Unchanged(i64),
}

impl ImportOutcome {
    pub fn book_id(self) -> i64 {
        match self {
            Self::Imported(id) | Self::Unchanged(id) => id,
        }
    }
}

pub fn mark_missing(conn: &Connection, id: i64) -> Result<()> {
    db::mark_book_missing(conn, id, db::now_unix())
}

pub fn import_book(
    conn: &mut Connection,
    data_dir: &Path,
    folder_id: Option<i64>,
    epub_path: &Path,
) -> Result<ImportOutcome> {
    let meta = fs::metadata(epub_path)?;
    let file_size = meta.len() as i64;
    let file_mtime = meta
        .modified()?
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let path_str = epub_path.to_string_lossy().into_owned();

    let existing = db::find_book_by_path(conn, &path_str)?;
    if let Some(ref row) = existing
        && row.file_size == file_size
        && row.file_mtime == file_mtime
    {
        if row.missing_at.is_some() || (folder_id.is_some() && row.folder_id != folder_id) {
            db::clear_missing(conn, row.id, folder_id)?;
        }
        return Ok(ImportOutcome::Unchanged(row.id));
    }

    let hash = hash_file(epub_path)?;
    if let Some(ref row) = existing
        && row.hash == hash
    {
        db::update_book_stat(conn, row.id, folder_id, file_size, file_mtime)?;
        return Ok(ImportOutcome::Unchanged(row.id));
    }

    if existing.is_none() {
        let same_hash_rows = db::find_books_by_hash(conn, &hash)?;
        if let Some(row) = same_hash_rows
            .into_iter()
            .find(|r| r.missing_at.is_some() || !Path::new(&r.path).exists())
        {
            db::repoint_book_path(conn, row.id, &path_str, folder_id, file_size, file_mtime)?;
            return Ok(ImportOutcome::Unchanged(row.id));
        }
    }

    let mut epub = Epub::open(epub_path)?;
    let pkg = epub.package.clone();
    let title = if pkg.title.trim().is_empty() {
        epub_path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Untitled".to_string())
    } else {
        pkg.title.clone()
    };

    let now = db::now_unix();
    let tx = conn.transaction()?;

    let book_id = if let Some(ref row) = existing {
        row.id
    } else {
        tx.execute(
            "INSERT INTO books (
                folder_id, path, file_size, file_mtime, hash,
                title, author, publisher, has_cover, epub_version,
                word_count, added_at, imported_at, missing_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9, 0, ?10, ?10, NULL)",
            params![
                folder_id,
                path_str,
                file_size,
                file_mtime,
                hash,
                title,
                pkg.author,
                pkg.publisher,
                pkg.version,
                now,
            ],
        )?;
        tx.last_insert_rowid()
    };

    let books_dir = data_dir.join("books");
    let tmp_dir = books_dir.join(format!("{book_id}.tmp"));
    let final_dir = books_dir.join(book_id.to_string());

    if tmp_dir.exists() {
        fs::remove_dir_all(&tmp_dir)?;
    }
    fs::create_dir_all(&tmp_dir)?;
    let mut tmp_guard = TempDirGuard::new(tmp_dir.clone());

    for item in pkg.manifest.values() {
        if item.media_type.starts_with("image/")
            && let Some(dest) = safe_join(&tmp_dir, &item.href)
            && let Ok(bytes) = epub.read_entry(&item.href)
        {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(&dest, &bytes)?;
        }
    }

    let has_cover = pkg
        .cover_href
        .as_deref()
        .and_then(|href| epub.read_entry(href).ok())
        .is_some_and(|bytes| make_cover_thumb(&bytes, &tmp_dir.join("cover.jpg")));

    let mut href_to_spine_idx: HashMap<&str, usize> = HashMap::with_capacity(pkg.spine.len());
    for (idx, item) in pkg.spine.iter().enumerate() {
        href_to_spine_idx.entry(item.href.as_str()).or_insert(idx);
    }

    let mut toc_title_by_href: HashMap<&str, &str> = HashMap::new();
    for entry in &pkg.toc {
        if entry.anchor.is_none() && !entry.label.is_empty() {
            toc_title_by_href
                .entry(entry.href.as_str())
                .or_insert(entry.label.as_str());
        }
    }

    struct PreparedChapter {
        idx: i64,
        href: String,
        title: Option<String>,
        linear: bool,
        chapter: Chapter,
    }

    let mut chapters = Vec::with_capacity(pkg.spine.len());
    let mut total_words: i64 = 0;

    for (idx, spine_item) in pkg.spine.iter().enumerate() {
        let bytes = epub.read_entry(&spine_item.href).unwrap_or_default();
        let chapter = normalize::normalize_chapter(&bytes, &spine_item.href, book_id, idx);

        if let Some(dest) = safe_join(&tmp_dir, &spine_item.href) {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(&dest, chapter.html.as_bytes())?;
        }

        let ch_title = toc_title_by_href
            .get(spine_item.href.as_str())
            .map(|s| (*s).to_string())
            .or_else(|| chapter.title.clone().filter(|t| !t.is_empty()))
            .or_else(|| {
                Path::new(&spine_item.href)
                    .file_stem()
                    .map(|s| s.to_string_lossy().into_owned())
            });

        total_words += chapter.words as i64;
        chapters.push(PreparedChapter {
            idx: idx as i64,
            href: spine_item.href.clone(),
            title: ch_title,
            linear: spine_item.linear,
            chapter,
        });
    }

    if existing.is_some() {
        tx.execute(
            "UPDATE books
             SET folder_id = COALESCE(?2, folder_id),
                 file_size = ?3,
                 file_mtime = ?4,
                 hash = ?5,
                 title = ?6,
                 author = ?7,
                 publisher = ?8,
                 has_cover = ?9,
                 epub_version = ?10,
                 word_count = ?11,
                 imported_at = ?12,
                 missing_at = NULL
             WHERE id = ?1",
            params![
                book_id,
                folder_id,
                file_size,
                file_mtime,
                hash,
                title,
                pkg.author,
                pkg.publisher,
                i64::from(has_cover),
                pkg.version,
                total_words,
                now,
            ],
        )?;
    } else {
        tx.execute(
            "UPDATE books SET has_cover = ?2, word_count = ?3 WHERE id = ?1",
            params![book_id, i64::from(has_cover), total_words],
        )?;
    }

    tx.execute("DELETE FROM chapters WHERE book_id = ?1", params![book_id])?;
    tx.execute("DELETE FROM toc WHERE book_id = ?1", params![book_id])?;
    tx.execute("DELETE FROM headings WHERE book_id = ?1", params![book_id])?;
    tx.execute("DELETE FROM fts WHERE book_id = ?1", params![book_id])?;

    {
        let mut ch_stmt = tx.prepare(
            "INSERT INTO chapters (book_id, idx, href, title, linear, word_count, block_count)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )?;
        let mut h_stmt = tx.prepare(
            "INSERT INTO headings (book_id, chapter_idx, ord, level, text, anchor, block, words_before)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        )?;
        let mut fts_stmt = tx.prepare(
            "INSERT INTO fts (text, book_id, chapter_idx, block)
             VALUES (?1, ?2, ?3, ?4)",
        )?;

        for ch in &chapters {
            ch_stmt.execute(params![
                book_id,
                ch.idx,
                ch.href,
                ch.title,
                i64::from(ch.linear),
                ch.chapter.words as i64,
                ch.chapter.blocks.len() as i64,
            ])?;

            for (ord, heading) in ch.chapter.headings.iter().enumerate() {
                h_stmt.execute(params![
                    book_id,
                    ch.idx,
                    ord as i64,
                    heading.level as i64,
                    heading.text,
                    heading.anchor,
                    heading.block as i64,
                    heading.words_before as i64,
                ])?;
            }

            for (block_idx, text) in ch.chapter.blocks.iter().enumerate() {
                if !text.is_empty() {
                    fts_stmt.execute(params![text, book_id, ch.idx, block_idx as i64])?;
                }
            }
        }
    }

    {
        let mut toc_stmt = tx.prepare(
            "INSERT INTO toc (book_id, ord, depth, label, chapter_idx, anchor)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )?;
        for (ord, entry) in pkg.toc.iter().enumerate() {
            let chapter_idx = href_to_spine_idx.get(entry.href.as_str()).map(|&i| i as i64);
            toc_stmt.execute(params![
                book_id,
                ord as i64,
                entry.depth as i64,
                entry.label,
                chapter_idx,
                entry.anchor,
            ])?;
        }
    }

    let chapter_count = chapters.len() as i64;
    if chapter_count == 0 {
        tx.execute("DELETE FROM progress WHERE book_id = ?1", params![book_id])?;
    } else {
        tx.execute(
            "UPDATE progress
             SET chapter_idx = ?2, block = 0, block_offset = 0
             WHERE book_id = ?1 AND chapter_idx >= ?3",
            params![book_id, chapter_count - 1, chapter_count],
        )?;
    }

    tx.commit()?;

    if final_dir.exists() {
        fs::remove_dir_all(&final_dir)?;
    }
    fs::rename(&tmp_dir, &final_dir)?;
    tmp_guard.disarm();

    Ok(ImportOutcome::Imported(book_id))
}

fn hash_file(path: &Path) -> Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = blake3::Hasher::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize().to_hex().to_string())
}

fn make_cover_thumb(bytes: &[u8], out_path: &Path) -> bool {
    let Ok(img) = image::load_from_memory(bytes) else {
        return false;
    };
    let resized = if img.width() > 360 {
        img.resize(360, u32::MAX, image::imageops::FilterType::Triangle)
    } else {
        img
    };
    let rgb = resized.to_rgb8();
    let Ok(mut file) = File::create(out_path) else {
        return false;
    };
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut file, 80);
    encoder.encode_image(&rgb).is_ok()
}

fn safe_join(base: &Path, rel: &str) -> Option<PathBuf> {
    let rel_path = Path::new(rel);
    let mut out = base.to_path_buf();
    let mut pushed = false;
    for comp in rel_path.components() {
        match comp {
            Component::Normal(seg) => {
                out.push(seg);
                pushed = true;
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if pushed { Some(out) } else { None }
}

struct TempDirGuard {
    path: Option<PathBuf>,
}

impl TempDirGuard {
    fn new(path: PathBuf) -> Self {
        Self { path: Some(path) }
    }

    fn disarm(&mut self) {
        self.path = None;
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        if let Some(ref path) = self.path {
            let _ = fs::remove_dir_all(path);
        }
    }
}
