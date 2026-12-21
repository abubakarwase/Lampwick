use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::error::{Error, Result};

const SCHEMA_SQL: &str = include_str!("schema.sql");
const CURRENT_SCHEMA_VERSION: i64 = 3;

#[derive(Debug, Clone)]
pub struct BookFileRow {
    pub id: i64,
    pub folder_id: Option<i64>,
    pub path: String,
    pub file_size: i64,
    pub file_mtime: i64,
    pub hash: String,
    pub missing_at: Option<i64>,
}

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn open(path: &Path) -> Result<Connection> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }

    let conn = Connection::open(path)?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )?;
    migrate(&conn)?;
    Ok(conn)
}

pub fn migrate(conn: &Connection) -> Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version;", [], |row| row.get(0))?;
    if version == 0 {
        conn.execute_batch(SCHEMA_SQL)?;
        conn.execute_batch(&format!("PRAGMA user_version = {CURRENT_SCHEMA_VERSION};"))?;
        return Ok(());
    }
    if version == 1 {
        conn.execute_batch(
            "BEGIN;
             ALTER TABLE highlights ADD COLUMN chapter_href TEXT;
             PRAGMA user_version = 2;
             COMMIT;",
        )?;
    }
    if version < 3 {
        let has_folder_id: bool = conn
            .prepare("PRAGMA table_info(books)")?
            .query_map([], |row| row.get::<_, String>(1))?
            .any(|name| matches!(name, Ok(ref col) if col == "folder_id"));
        let has_bookmarks: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'bookmarks')",
                [],
                |row| row.get(0),
            )?;
        let has_fts: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'fts')",
                [],
                |row| row.get(0),
            )?;

        conn.execute_batch("BEGIN;")?;
        let step = (|| -> Result<()> {
            if has_folder_id {
                conn.execute_batch(
                    "CREATE INDEX IF NOT EXISTS books_folder ON books(folder_id);",
                )?;
            }
            if has_bookmarks {
                conn.execute_batch(
                    "CREATE INDEX IF NOT EXISTS bookmarks_book ON bookmarks(book_id, chapter_idx, block);",
                )?;
            }
            if has_fts {
                conn.execute_batch(
                    "CREATE VIRTUAL TABLE fts_v3 USING fts5(
                       text, book_id, chapter_idx UNINDEXED, block UNINDEXED,
                       tokenize = 'unicode61 remove_diacritics 2'
                     );
                     INSERT INTO fts_v3 (text, book_id, chapter_idx, block)
                       SELECT text, book_id, chapter_idx, block FROM fts;
                     DROP TABLE fts;
                     ALTER TABLE fts_v3 RENAME TO fts;",
                )?;
            }
            conn.execute_batch(&format!(
                "PRAGMA user_version = {CURRENT_SCHEMA_VERSION};"
            ))?;
            Ok(())
        })();
        match step {
            Ok(()) => conn.execute_batch("COMMIT;")?,
            Err(err) => {
                let _ = conn.execute_batch("ROLLBACK;");
                return Err(err);
            }
        }
    }
    Ok(())
}

pub fn find_book_by_path(conn: &Connection, path: &str) -> Result<Option<BookFileRow>> {
    let row = conn
        .query_row(
            "SELECT id, folder_id, path, file_size, file_mtime, hash, missing_at
             FROM books
             WHERE path = ?1",
            params![path],
            map_book_file_row,
        )
        .optional()?;
    Ok(row)
}

pub fn find_books_by_hash(conn: &Connection, hash: &str) -> Result<Vec<BookFileRow>> {
    let mut stmt = conn.prepare(
        "SELECT id, folder_id, path, file_size, file_mtime, hash, missing_at
         FROM books
         WHERE hash = ?1
         ORDER BY (missing_at IS NOT NULL) DESC, id ASC",
    )?;
    let rows = stmt
        .query_map(params![hash], map_book_file_row)?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn clear_missing(conn: &Connection, id: i64, folder_id: Option<i64>) -> Result<()> {
    conn.execute(
        "UPDATE books
         SET missing_at = NULL,
             folder_id = COALESCE(?2, folder_id)
         WHERE id = ?1",
        params![id, folder_id],
    )?;
    Ok(())
}

pub fn update_book_stat(
    conn: &Connection,
    id: i64,
    folder_id: Option<i64>,
    file_size: i64,
    file_mtime: i64,
) -> Result<()> {
    conn.execute(
        "UPDATE books
         SET file_size = ?2,
             file_mtime = ?3,
             missing_at = NULL,
             folder_id = COALESCE(?4, folder_id)
         WHERE id = ?1",
        params![id, file_size, file_mtime, folder_id],
    )?;
    Ok(())
}

pub fn repoint_book_path(
    conn: &Connection,
    id: i64,
    path: &str,
    folder_id: Option<i64>,
    file_size: i64,
    file_mtime: i64,
) -> Result<()> {
    conn.execute(
        "UPDATE books
         SET path = ?2,
             folder_id = ?3,
             file_size = ?4,
             file_mtime = ?5,
             missing_at = NULL
         WHERE id = ?1",
        params![id, path, folder_id, file_size, file_mtime],
    )?;
    Ok(())
}

pub fn mark_book_missing(conn: &Connection, id: i64, now: i64) -> Result<()> {
    conn.execute(
        "UPDATE books
         SET missing_at = COALESCE(missing_at, ?2)
         WHERE id = ?1",
        params![id, now],
    )?;
    Ok(())
}

pub fn mark_book_missing_by_path(conn: &Connection, path: &str, now: i64) -> Result<bool> {
    let changed = conn.execute(
        "UPDATE books
         SET missing_at = COALESCE(missing_at, ?2)
         WHERE path = ?1 AND missing_at IS NULL",
        params![path, now],
    )?;
    Ok(changed > 0)
}

pub fn mark_folder_books_missing(conn: &Connection, folder_id: i64, now: i64) -> Result<usize> {
    let changed = conn.execute(
        "UPDATE books
         SET missing_at = COALESCE(missing_at, ?2)
         WHERE folder_id = ?1 AND missing_at IS NULL",
        params![folder_id, now],
    )?;
    Ok(changed)
}

pub fn count_missing_books(conn: &Connection) -> Result<i64> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM books WHERE missing_at IS NOT NULL",
        [],
        |r| r.get(0),
    )?;
    Ok(count)
}

pub fn delete_gone_books(conn: &mut Connection) -> Result<Vec<i64>> {
    let rows: Vec<(i64, String, Option<i64>, Option<String>)> = {
        let mut stmt = conn.prepare(
            "SELECT b.id, b.path, b.missing_at, f.path FROM books b \
             LEFT JOIN folders f ON f.id = b.folder_id",
        )?;
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<std::result::Result<_, _>>()?
    };
    let ids: Vec<i64> = rows
        .into_iter()
        .filter(|(_, _, _, folder)| folder.as_ref().is_none_or(|f| Path::new(f).is_dir()))
        .filter(|(_, path, missing_at, _)| missing_at.is_some() || !Path::new(path).is_file())
        .map(|(id, _, _, _)| id)
        .collect();
    let tx = conn.transaction()?;
    for id in &ids {
        tx.execute("DELETE FROM fts WHERE book_id = ?1", params![id])?;
        tx.execute("DELETE FROM books WHERE id = ?1", params![id])?;
    }
    tx.commit()?;
    Ok(ids)
}

pub fn list_folder_book_paths(
    conn: &Connection,
    folder_id: i64,
) -> Result<Vec<(i64, String, Option<i64>)>> {
    let mut stmt = conn.prepare(
        "SELECT id, path, missing_at
         FROM books
         WHERE folder_id = ?1",
    )?;
    let rows = stmt
        .query_map(params![folder_id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: i64,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSummary {
    pub id: i64,
    pub title: String,
    pub author: Option<String>,
    pub publisher: Option<String>,
    pub path: String,
    pub cover_url: Option<String>,
    pub word_count: i64,
    pub percent: f64,
    pub chapter_idx: Option<i64>,
    pub chapter_title: Option<String>,
    pub added_at: i64,
    pub opened_at: Option<i64>,
    pub finished_at: Option<i64>,
    pub missing: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Section {
    pub level: i64,
    pub text: String,
    pub anchor: String,
    pub block: i64,
    pub words_before: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterInfo {
    pub idx: i64,
    pub href: String,
    pub title: Option<String>,
    pub url: String,
    pub word_count: i64,
    pub linear: bool,
    pub sections: Vec<Section>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookDetail {
    #[serde(flatten)]
    pub summary: BookSummary,
    pub chapters: Vec<ChapterInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TocEntry {
    pub depth: i64,
    pub label: String,
    pub chapter_idx: Option<i64>,
    pub anchor: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub chapter_idx: i64,
    pub block: i64,
    pub block_offset: f64,
    pub percent: f64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: i64,
    pub chapter_idx: i64,
    pub block: i64,
    pub label: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Highlight {
    pub id: i64,
    pub book_id: i64,
    pub chapter_idx: i64,
    pub chapter_href: Option<String>,
    pub start_block: i64,
    pub start_offset: i64,
    pub end_block: i64,
    pub end_offset: i64,
    pub text: String,
    pub color: String,
    pub note: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryHighlight {
    #[serde(flatten)]
    pub highlight: Highlight,
    pub book_title: String,
    pub book_author: Option<String>,
    pub book_missing: bool,
    pub chapter_title: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub book_id: i64,
    pub chapter_idx: i64,
    pub block: i64,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSearchHit {
    #[serde(flatten)]
    pub hit: SearchHit,
    pub book_title: String,
    pub book_missing: bool,
    pub chapter_title: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearch {
    pub highlights: Vec<LibraryHighlight>,
    pub hits: Vec<BookSearchHit>,
}

pub fn list_folders(conn: &Connection) -> Result<Vec<Folder>> {
    let mut stmt = conn.prepare("SELECT id, path FROM folders ORDER BY id ASC")?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Folder {
                id: row.get(0)?,
                path: row.get(1)?,
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get_folder(conn: &Connection, id: i64) -> Result<Option<Folder>> {
    let row = conn
        .query_row(
            "SELECT id, path FROM folders WHERE id = ?1",
            params![id],
            |row| {
                Ok(Folder {
                    id: row.get(0)?,
                    path: row.get(1)?,
                })
            },
        )
        .optional()?;
    Ok(row)
}

pub fn insert_folder(conn: &Connection, path: &str, added_at: i64) -> Result<Folder> {
    conn.execute(
        "INSERT INTO folders (path, added_at) VALUES (?1, ?2)",
        params![path, added_at],
    )?;
    let id = conn.last_insert_rowid();
    Ok(Folder {
        id,
        path: path.to_string(),
    })
}

pub fn delete_folder(conn: &Connection, id: i64) -> Result<bool> {
    let changed = conn.execute("DELETE FROM folders WHERE id = ?1", params![id])?;
    Ok(changed > 0)
}

pub fn list_books(conn: &Connection) -> Result<Vec<BookSummary>> {
    let mut stmt = conn.prepare(
        "SELECT b.id, b.title, b.author, b.publisher, b.path, b.has_cover, b.word_count,
                COALESCE(p.percent, 0.0), p.chapter_idx, c.title, b.added_at, b.opened_at, b.finished_at,
                b.missing_at
         FROM books b
         LEFT JOIN progress p ON p.book_id = b.id
         LEFT JOIN chapters c ON c.book_id = b.id AND c.idx = p.chapter_idx
         ORDER BY COALESCE(b.opened_at, b.added_at) DESC, b.id DESC",
    )?;
    let rows = stmt
        .query_map([], map_book_summary)?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get_book(conn: &Connection, id: i64) -> Result<BookDetail> {
    let summary = conn
        .query_row(
            "SELECT b.id, b.title, b.author, b.publisher, b.path, b.has_cover, b.word_count,
                    COALESCE(p.percent, 0.0), p.chapter_idx, c.title, b.added_at, b.opened_at, b.finished_at,
                    b.missing_at
             FROM books b
             LEFT JOIN progress p ON p.book_id = b.id
             LEFT JOIN chapters c ON c.book_id = b.id AND c.idx = p.chapter_idx
             WHERE b.id = ?1",
            params![id],
            map_book_summary,
        )
        .optional()?
        .ok_or_else(|| Error::NotFound(format!("book {id}")))?;

    let mut h_stmt = conn.prepare(
        "SELECT chapter_idx, level, text, anchor, block, words_before
         FROM headings
         WHERE book_id = ?1
         ORDER BY chapter_idx ASC, ord ASC",
    )?;
    let mut sections_by_chapter: std::collections::HashMap<i64, Vec<Section>> =
        std::collections::HashMap::new();
    let heading_rows = h_stmt.query_map(params![id], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            Section {
                level: row.get(1)?,
                text: row.get(2)?,
                anchor: row.get(3)?,
                block: row.get(4)?,
                words_before: row.get(5)?,
            },
        ))
    })?;
    for row in heading_rows {
        let (ch_idx, section) = row?;
        sections_by_chapter.entry(ch_idx).or_default().push(section);
    }

    let mut c_stmt = conn.prepare(
        "SELECT idx, href, title, word_count, linear
         FROM chapters
         WHERE book_id = ?1
         ORDER BY idx ASC",
    )?;
    let chapters = c_stmt
        .query_map(params![id], |row| {
            let idx: i64 = row.get(0)?;
            let href: String = row.get(1)?;
            let title: Option<String> = row.get(2)?;
            let word_count: i64 = row.get(3)?;
            let linear_int: i64 = row.get(4)?;
            let url = format!("book://localhost/{id}/{href}");
            Ok(ChapterInfo {
                idx,
                href,
                title,
                url,
                word_count,
                linear: linear_int != 0,
                sections: Vec::new(),
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?
        .into_iter()
        .map(|mut ch| {
            if let Some(secs) = sections_by_chapter.remove(&ch.idx) {
                ch.sections = secs;
            }
            ch
        })
        .collect();

    Ok(BookDetail { summary, chapters })
}

pub fn get_toc(conn: &Connection, book_id: i64) -> Result<Vec<TocEntry>> {
    let mut stmt = conn.prepare(
        "SELECT depth, label, chapter_idx, anchor
         FROM toc
         WHERE book_id = ?1
         ORDER BY ord ASC",
    )?;
    let rows = stmt
        .query_map(params![book_id], |row| {
            Ok(TocEntry {
                depth: row.get(0)?,
                label: row.get(1)?,
                chapter_idx: row.get(2)?,
                anchor: row.get(3)?,
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get_progress(conn: &Connection, book_id: i64) -> Result<Option<Progress>> {
    let row = conn
        .query_row(
            "SELECT chapter_idx, block, block_offset, percent, updated_at
             FROM progress
             WHERE book_id = ?1",
            params![book_id],
            |row| {
                Ok(Progress {
                    chapter_idx: row.get(0)?,
                    block: row.get(1)?,
                    block_offset: row.get(2)?,
                    percent: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            },
        )
        .optional()?;
    Ok(row)
}

pub fn set_progress(
    conn: &mut Connection,
    book_id: i64,
    chapter_idx: i64,
    block: i64,
    block_offset: f64,
    percent: f64,
) -> Result<()> {
    let now = now_unix();
    let tx = conn.transaction()?;
    let updated = tx.execute(
        "UPDATE books SET opened_at = ?2 WHERE id = ?1",
        params![book_id, now],
    )?;
    if updated == 0 {
        return Err(Error::NotFound(format!("book {book_id}")));
    }
    tx.execute(
        "INSERT INTO progress (book_id, chapter_idx, block, block_offset, percent, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(book_id) DO UPDATE SET
           chapter_idx = excluded.chapter_idx,
           block = excluded.block,
           block_offset = excluded.block_offset,
           percent = excluded.percent,
           updated_at = excluded.updated_at",
        params![book_id, chapter_idx, block, block_offset, percent, now],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn list_bookmarks(conn: &Connection, book_id: i64) -> Result<Vec<Bookmark>> {
    let mut stmt = conn.prepare(
        "SELECT id, chapter_idx, block, label, created_at
         FROM bookmarks
         WHERE book_id = ?1
         ORDER BY chapter_idx ASC, block ASC, id ASC",
    )?;
    let rows = stmt
        .query_map(params![book_id], |row| {
            Ok(Bookmark {
                id: row.get(0)?,
                chapter_idx: row.get(1)?,
                block: row.get(2)?,
                label: row.get(3)?,
                created_at: row.get(4)?,
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn add_bookmark(
    conn: &Connection,
    book_id: i64,
    chapter_idx: i64,
    block: i64,
    label: Option<&str>,
) -> Result<Bookmark> {
    let exists: Option<i64> = conn
        .query_row("SELECT id FROM books WHERE id = ?1", params![book_id], |r| {
            r.get(0)
        })
        .optional()?;
    if exists.is_none() {
        return Err(Error::NotFound(format!("book {book_id}")));
    }
    let created_at = now_unix();
    conn.execute(
        "INSERT INTO bookmarks (book_id, chapter_idx, block, label, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![book_id, chapter_idx, block, label, created_at],
    )?;
    let id = conn.last_insert_rowid();
    Ok(Bookmark {
        id,
        chapter_idx,
        block,
        label: label.map(str::to_string),
        created_at,
    })
}

pub fn delete_bookmark(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM bookmarks WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn set_finished(conn: &Connection, book_id: i64, finished: bool) -> Result<()> {
    let finished_at = finished.then(now_unix);
    let updated = conn.execute(
        "UPDATE books SET finished_at = ?2 WHERE id = ?1",
        params![book_id, finished_at],
    )?;
    if updated == 0 {
        return Err(Error::NotFound(format!("book {book_id}")));
    }
    Ok(())
}

pub fn fts_query(input: &str) -> Option<String> {
    let mut tokens = Vec::new();
    for raw in input.split_whitespace() {
        let filtered: String = raw
            .chars()
            .filter(|c| c.is_alphanumeric() || *c == '\'' || *c == '-')
            .collect();
        let trimmed = filtered.trim_matches(|c| c == '\'' || c == '-');
        if !trimmed.is_empty() {
            tokens.push(format!("\"{trimmed}\""));
        }
    }
    if tokens.is_empty() {
        return None;
    }
    let mut query = tokens.join(" ");
    query.push('*');
    Some(query)
}

fn validate_highlight_color(color: &str) -> Result<()> {
    match color {
        "yellow" | "blue" | "green" | "pink" => Ok(()),
        _ => Err(Error::Invalid(format!("invalid highlight color: {color}"))),
    }
}

fn validate_highlight_range(
    start_block: i64,
    start_offset: i64,
    end_block: i64,
    end_offset: i64,
) -> Result<()> {
    if start_block < 0 || start_offset < 0 || end_block < 0 || end_offset < 0 {
        return Err(Error::Invalid(
            "highlight blocks and offsets must be non-negative".into(),
        ));
    }
    if end_block < start_block || (end_block == start_block && end_offset <= start_offset) {
        return Err(Error::Invalid(
            "highlight end must be after start".into(),
        ));
    }
    Ok(())
}

fn normalize_note(note: Option<&str>) -> Option<String> {
    note.and_then(|s| (!s.trim().is_empty()).then(|| s.to_string()))
}

fn escape_like(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 2);
    out.push('%');
    for ch in input.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out.push('%');
    out
}

fn is_fts_syntax_error(err: &rusqlite::Error) -> bool {
    matches!(
        err,
        rusqlite::Error::SqliteFailure(_, Some(msg))
            if msg.contains("fts5:") || msg.contains("unterminated string")
    )
}

pub fn list_highlights(conn: &Connection, book_id: i64) -> Result<Vec<Highlight>> {
    let mut stmt = conn.prepare(
        "SELECT id, book_id, chapter_idx, chapter_href, start_block, start_offset,
                end_block, end_offset, text, color, note, created_at, updated_at
         FROM highlights
         WHERE book_id = ?1
         ORDER BY chapter_idx ASC, start_block ASC, start_offset ASC, id ASC",
    )?;
    let rows = stmt
        .query_map(params![book_id], map_highlight)?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[allow(clippy::too_many_arguments)]
pub fn add_highlight(
    conn: &Connection,
    book_id: i64,
    chapter_idx: i64,
    start_block: i64,
    start_offset: i64,
    end_block: i64,
    end_offset: i64,
    text: &str,
    color: &str,
    note: Option<&str>,
) -> Result<Highlight> {
    if text.trim().is_empty() {
        return Err(Error::Invalid("highlight text must not be empty".into()));
    }
    validate_highlight_range(start_block, start_offset, end_block, end_offset)?;
    validate_highlight_color(color)?;

    let chapter_href: String = conn
        .query_row(
            "SELECT href FROM chapters WHERE book_id = ?1 AND idx = ?2",
            params![book_id, chapter_idx],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| Error::NotFound(format!("chapter ({book_id}, {chapter_idx})")))?;

    let normalized_note = normalize_note(note);
    let now = now_unix();
    conn.execute(
        "INSERT INTO highlights (
            book_id, chapter_idx, chapter_href, start_block, start_offset,
            end_block, end_offset, text, color, note, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
        params![
            book_id,
            chapter_idx,
            chapter_href,
            start_block,
            start_offset,
            end_block,
            end_offset,
            text,
            color,
            normalized_note,
            now,
        ],
    )?;
    let id = conn.last_insert_rowid();
    Ok(Highlight {
        id,
        book_id,
        chapter_idx,
        chapter_href: Some(chapter_href),
        start_block,
        start_offset,
        end_block,
        end_offset,
        text: text.to_string(),
        color: color.to_string(),
        note: normalized_note,
        created_at: now,
        updated_at: now,
    })
}

pub fn update_highlight(
    conn: &Connection,
    id: i64,
    color: &str,
    note: Option<&str>,
) -> Result<Highlight> {
    validate_highlight_color(color)?;
    let normalized_note = normalize_note(note);
    let now = now_unix();
    let updated = conn.execute(
        "UPDATE highlights
         SET color = ?2, note = ?3, updated_at = ?4
         WHERE id = ?1",
        params![id, color, normalized_note, now],
    )?;
    if updated == 0 {
        return Err(Error::NotFound(format!("highlight {id}")));
    }
    let row = conn.query_row(
        "SELECT id, book_id, chapter_idx, chapter_href, start_block, start_offset,
                end_block, end_offset, text, color, note, created_at, updated_at
         FROM highlights
         WHERE id = ?1",
        params![id],
        map_highlight,
    )?;
    Ok(row)
}

pub fn reanchor_highlight(
    conn: &Connection,
    id: i64,
    chapter_idx: i64,
    start_block: i64,
    start_offset: i64,
    end_block: i64,
    end_offset: i64,
) -> Result<()> {
    validate_highlight_range(start_block, start_offset, end_block, end_offset)?;
    let book_id: i64 = conn
        .query_row(
            "SELECT book_id FROM highlights WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| Error::NotFound(format!("highlight {id}")))?;
    let chapter_href: String = conn
        .query_row(
            "SELECT href FROM chapters WHERE book_id = ?1 AND idx = ?2",
            params![book_id, chapter_idx],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| Error::NotFound(format!("chapter ({book_id}, {chapter_idx})")))?;
    conn.execute(
        "UPDATE highlights
         SET chapter_idx = ?2,
             chapter_href = ?3,
             start_block = ?4,
             start_offset = ?5,
             end_block = ?6,
             end_offset = ?7
         WHERE id = ?1",
        params![
            id,
            chapter_idx,
            chapter_href,
            start_block,
            start_offset,
            end_block,
            end_offset,
        ],
    )?;
    Ok(())
}

pub fn delete_highlight(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM highlights WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn list_all_highlights(conn: &Connection) -> Result<Vec<LibraryHighlight>> {
    let mut stmt = conn.prepare(
        "SELECT h.id, h.book_id, h.chapter_idx, h.chapter_href, h.start_block, h.start_offset,
                h.end_block, h.end_offset, h.text, h.color, h.note, h.created_at, h.updated_at,
                b.title, b.author, b.missing_at, c.title
         FROM highlights h
         JOIN books b ON b.id = h.book_id
         LEFT JOIN chapters c ON c.book_id = h.book_id AND c.idx = h.chapter_idx
         ORDER BY
             (SELECT MAX(h2.created_at) FROM highlights h2 WHERE h2.book_id = h.book_id) DESC,
             h.book_id DESC,
             h.chapter_idx ASC,
             h.start_block ASC,
             h.start_offset ASC,
             h.id ASC",
    )?;
    let rows = stmt
        .query_map([], map_library_highlight)?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn search_book(conn: &Connection, book_id: i64, query: &str) -> Result<Vec<SearchHit>> {
    let Some(fts_q) = fts_query(query) else {
        return Ok(Vec::new());
    };
    let scoped = format!("book_id : {book_id} AND text : ({fts_q})");
    let mut stmt = conn.prepare(
        "SELECT book_id, chapter_idx, block, snippet(fts, 0, char(2), char(3), '…', 12)
         FROM fts
         WHERE fts MATCH ?1 AND book_id = ?2
         ORDER BY chapter_idx ASC, block ASC
         LIMIT 300",
    )?;
    let mapped = match stmt.query_map(params![scoped, book_id], |row| {
        Ok(SearchHit {
            book_id: row.get(0)?,
            chapter_idx: row.get(1)?,
            block: row.get(2)?,
            snippet: row.get(3)?,
        })
    }) {
        Ok(rows) => rows.collect::<std::result::Result<Vec<_>, _>>(),
        Err(err) if is_fts_syntax_error(&err) => return Ok(Vec::new()),
        Err(err) => return Err(err.into()),
    };
    match mapped {
        Ok(hits) => Ok(hits),
        Err(err) if is_fts_syntax_error(&err) => Ok(Vec::new()),
        Err(err) => Err(err.into()),
    }
}

pub fn search_all(conn: &Connection, query: &str) -> Result<GlobalSearch> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(GlobalSearch {
            highlights: Vec::new(),
            hits: Vec::new(),
        });
    }

    let like_pattern = escape_like(trimmed);
    let mut hl_stmt = conn.prepare(
        "SELECT h.id, h.book_id, h.chapter_idx, h.chapter_href, h.start_block, h.start_offset,
                h.end_block, h.end_offset, h.text, h.color, h.note, h.created_at, h.updated_at,
                b.title, b.author, b.missing_at, c.title
         FROM highlights h
         JOIN books b ON b.id = h.book_id
         LEFT JOIN chapters c ON c.book_id = h.book_id AND c.idx = h.chapter_idx
         WHERE h.text LIKE ?1 ESCAPE '\\' OR h.note LIKE ?1 ESCAPE '\\'
         ORDER BY h.created_at DESC, h.id DESC
         LIMIT 30",
    )?;
    let highlights = hl_stmt
        .query_map(params![like_pattern], map_library_highlight)?
        .collect::<std::result::Result<Vec<_>, _>>()?;

    let hits = if let Some(fts_q) = fts_query(trimmed) {
        let scoped = format!("text : ({fts_q})");
        let mut hit_stmt = conn.prepare(
            "SELECT fts.book_id, fts.chapter_idx, fts.block,
                    snippet(fts, 0, char(2), char(3), '…', 12),
                    b.title, b.missing_at, c.title
             FROM fts
             JOIN books b ON b.id = fts.book_id
             LEFT JOIN chapters c ON c.book_id = fts.book_id AND c.idx = fts.chapter_idx
             WHERE fts MATCH ?1
             ORDER BY rank
             LIMIT 60",
        )?;
        let mapped = match hit_stmt.query_map(params![scoped], |row| {
            let missing_at: Option<i64> = row.get(5)?;
            Ok(BookSearchHit {
                hit: SearchHit {
                    book_id: row.get(0)?,
                    chapter_idx: row.get(1)?,
                    block: row.get(2)?,
                    snippet: row.get(3)?,
                },
                book_title: row.get(4)?,
                book_missing: missing_at.is_some(),
                chapter_title: row.get(6)?,
            })
        }) {
            Ok(rows) => rows.collect::<std::result::Result<Vec<_>, _>>(),
            Err(err) if is_fts_syntax_error(&err) => Ok(Vec::new()),
            Err(err) => return Err(err.into()),
        };
        match mapped {
            Ok(rows) => rows,
            Err(err) if is_fts_syntax_error(&err) => Vec::new(),
            Err(err) => return Err(err.into()),
        }
    } else {
        Vec::new()
    };

    Ok(GlobalSearch { highlights, hits })
}

fn map_highlight(row: &rusqlite::Row<'_>) -> rusqlite::Result<Highlight> {
    Ok(Highlight {
        id: row.get(0)?,
        book_id: row.get(1)?,
        chapter_idx: row.get(2)?,
        chapter_href: row.get(3)?,
        start_block: row.get(4)?,
        start_offset: row.get(5)?,
        end_block: row.get(6)?,
        end_offset: row.get(7)?,
        text: row.get(8)?,
        color: row.get(9)?,
        note: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

fn map_library_highlight(row: &rusqlite::Row<'_>) -> rusqlite::Result<LibraryHighlight> {
    let highlight = map_highlight(row)?;
    let missing_at: Option<i64> = row.get(15)?;
    Ok(LibraryHighlight {
        highlight,
        book_title: row.get(13)?,
        book_author: row.get(14)?,
        book_missing: missing_at.is_some(),
        chapter_title: row.get(16)?,
    })
}

fn map_book_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<BookSummary> {
    let id: i64 = row.get(0)?;
    let has_cover: i64 = row.get(5)?;
    let missing_at: Option<i64> = row.get(13)?;
    Ok(BookSummary {
        id,
        title: row.get(1)?,
        author: row.get(2)?,
        publisher: row.get(3)?,
        path: row.get(4)?,
        cover_url: (has_cover != 0).then(|| format!("book://localhost/{id}/cover.jpg")),
        word_count: row.get(6)?,
        percent: row.get(7)?,
        chapter_idx: row.get(8)?,
        chapter_title: row.get(9)?,
        added_at: row.get(10)?,
        opened_at: row.get(11)?,
        finished_at: row.get(12)?,
        missing: missing_at.is_some(),
    })
}

fn map_book_file_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<BookFileRow> {
    Ok(BookFileRow {
        id: row.get(0)?,
        folder_id: row.get(1)?,
        path: row.get(2)?,
        file_size: row.get(3)?,
        file_mtime: row.get(4)?,
        hash: row.get(5)?,
        missing_at: row.get(6)?,
    })
}
