use lampwick_lib::db;
use lampwick_lib::error::Error;
use rusqlite::{Connection, params};

fn open_test_db() -> (tempfile::TempDir, Connection) {
    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("library.sqlite");
    let conn = db::open(&db_path).expect("open db");
    (dir, conn)
}

fn insert_book_with_chapters(conn: &Connection, path: &str, title: &str) -> i64 {
    let now = db::now_unix();
    conn.execute(
        "INSERT INTO books (path, file_size, file_mtime, hash, title, author, word_count, added_at, imported_at)
         VALUES (?1, 1024, ?2, 'deadbeef', ?3, 'Ada Lovelace', 10000, ?2, ?2)",
        params![path, now, title],
    )
    .expect("insert book");
    let book_id = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO chapters (book_id, idx, href, title, linear, word_count, block_count)
         VALUES (?1, 0, 'OEBPS/ch1.xhtml', 'Chapter One', 1, 500, 10)",
        params![book_id],
    )
    .expect("insert ch0");
    conn.execute(
        "INSERT INTO chapters (book_id, idx, href, title, linear, word_count, block_count)
         VALUES (?1, 1, 'OEBPS/ch2.xhtml', 'Chapter Two', 1, 500, 10)",
        params![book_id],
    )
    .expect("insert ch1");
    book_id
}

#[test]
fn highlights_crud_order_update_reanchor_and_delete() {
    let (_dir, conn) = open_test_db();
    let book_id = insert_book_with_chapters(&conn, "/tmp/hl-book.epub", "Highlight Book");

    let h_ch1 = db::add_highlight(&conn, book_id, 1, 2, 0, 2, 10, "Chapter two quote", "blue", None)
        .expect("add h_ch1");
    assert_eq!(h_ch1.chapter_href.as_deref(), Some("OEBPS/ch2.xhtml"));

    let h_late = db::add_highlight(
        &conn,
        book_id,
        0,
        5,
        4,
        5,
        12,
        "Later in ch1",
        "green",
        Some("initial note"),
    )
    .expect("add h_late");
    assert_eq!(h_late.chapter_href.as_deref(), Some("OEBPS/ch1.xhtml"));
    assert_eq!(h_late.note.as_deref(), Some("initial note"));

    let h_early = db::add_highlight(&conn, book_id, 0, 1, 0, 1, 8, "First quote", "yellow", None)
        .expect("add h_early");

    let h_same_block = db::add_highlight(
        &conn,
        book_id,
        0,
        1,
        10,
        1,
        20,
        "Second in block",
        "pink",
        None,
    )
    .expect("add h_same_block");

    let listed = db::list_highlights(&conn, book_id).expect("list highlights");
    let ids: Vec<i64> = listed.iter().map(|h| h.id).collect();
    assert_eq!(ids, vec![h_early.id, h_same_block.id, h_late.id, h_ch1.id]);

    // Update color and note
    let updated = db::update_highlight(&conn, h_early.id, "pink", Some("Keep this")).unwrap();
    assert_eq!(updated.color, "pink");
    assert_eq!(updated.note.as_deref(), Some("Keep this"));

    // Empty/whitespace note clears note to None
    let cleared = db::update_highlight(&conn, h_early.id, "blue", Some("   \n\t  ")).unwrap();
    assert_eq!(cleared.color, "blue");
    assert_eq!(cleared.note, None);

    // Reanchor updates chapter_idx, chapter_href, offsets, and preserves updated_at
    let before_reanchor = cleared.updated_at;
    db::reanchor_highlight(&conn, h_early.id, 1, 3, 2, 4, 9).expect("reanchor");
    let after_reanchor = db::list_highlights(&conn, book_id)
        .unwrap()
        .into_iter()
        .find(|h| h.id == h_early.id)
        .expect("reanchored highlight exists");
    assert_eq!(after_reanchor.chapter_idx, 1);
    assert_eq!(after_reanchor.chapter_href.as_deref(), Some("OEBPS/ch2.xhtml"));
    assert_eq!(after_reanchor.start_block, 3);
    assert_eq!(after_reanchor.start_offset, 2);
    assert_eq!(after_reanchor.end_block, 4);
    assert_eq!(after_reanchor.end_offset, 9);
    assert_eq!(after_reanchor.updated_at, before_reanchor);

    // Delete works and is idempotent
    db::delete_highlight(&conn, h_late.id).expect("delete");
    db::delete_highlight(&conn, h_late.id).expect("delete again is ok");
    let remaining = db::list_highlights(&conn, book_id).unwrap();
    assert_eq!(remaining.len(), 3);
    assert!(remaining.iter().all(|h| h.id != h_late.id));
}

#[test]
fn add_highlight_unknown_chapter_returns_not_found() {
    let (_dir, conn) = open_test_db();
    let book_id = insert_book_with_chapters(&conn, "/tmp/unknown-ch.epub", "Book");

    let err = db::add_highlight(&conn, book_id, 99, 0, 0, 0, 5, "hello", "yellow", None)
        .unwrap_err();
    assert!(
        matches!(err, Error::NotFound(_)),
        "expected Error::NotFound, got {err:?}"
    );
}

#[test]
fn add_and_update_highlight_validation_errors() {
    let (_dir, conn) = open_test_db();
    let book_id = insert_book_with_chapters(&conn, "/tmp/validate.epub", "Book");

    // Bad color
    let err = db::add_highlight(&conn, book_id, 0, 0, 0, 0, 5, "hello", "purple", None)
        .unwrap_err();
    assert!(
        matches!(err, Error::Invalid(_)),
        "expected Error::Invalid for bad color, got {err:?}"
    );

    // Empty text
    let err = db::add_highlight(&conn, book_id, 0, 0, 0, 0, 5, "   ", "yellow", None).unwrap_err();
    assert!(
        matches!(err, Error::Invalid(_)),
        "expected Error::Invalid for empty text, got {err:?}"
    );

    // Negative offset
    let err = db::add_highlight(&conn, book_id, 0, 0, -1, 0, 5, "hello", "yellow", None)
        .unwrap_err();
    assert!(
        matches!(err, Error::Invalid(_)),
        "expected Error::Invalid for negative offset, got {err:?}"
    );

    // End before start
    let err = db::add_highlight(&conn, book_id, 0, 2, 5, 1, 10, "hello", "yellow", None)
        .unwrap_err();
    assert!(
        matches!(err, Error::Invalid(_)),
        "expected Error::Invalid for end before start, got {err:?}"
    );

    // Update unknown id -> NotFound
    let err = db::update_highlight(&conn, 99999, "yellow", None).unwrap_err();
    assert!(
        matches!(err, Error::NotFound(_)),
        "expected Error::NotFound for unknown id, got {err:?}"
    );
}

#[test]
fn missing_book_keeps_highlights_in_list_all() {
    let (_dir, conn) = open_test_db();
    let book_id = insert_book_with_chapters(&conn, "/tmp/missing-hl.epub", "Missing Book");
    let hl = db::add_highlight(&conn, book_id, 0, 1, 0, 1, 12, "Saved quote", "yellow", None)
        .expect("add highlight");

    db::mark_book_missing(&conn, book_id, db::now_unix()).expect("mark missing");

    let all = db::list_all_highlights(&conn).expect("list all highlights");
    assert_eq!(all.len(), 1);
    assert_eq!(all[0].highlight.id, hl.id);
    assert_eq!(all[0].book_title, "Missing Book");
    assert_eq!(all[0].book_author.as_deref(), Some("Ada Lovelace"));
    assert_eq!(all[0].chapter_title.as_deref(), Some("Chapter One"));
    assert!(all[0].book_missing);
}

#[test]
fn list_all_highlights_orders_books_by_latest_highlight_then_position() {
    let (_dir, conn) = open_test_db();
    let book_a = insert_book_with_chapters(&conn, "/tmp/a.epub", "Book A");
    let book_b = insert_book_with_chapters(&conn, "/tmp/b.epub", "Book B");

    let a1 = db::add_highlight(&conn, book_a, 1, 0, 0, 0, 5, "A ch1", "yellow", None).unwrap();
    let a0 = db::add_highlight(&conn, book_a, 0, 0, 0, 0, 5, "A ch0", "yellow", None).unwrap();
    let b0 = db::add_highlight(&conn, book_b, 0, 0, 0, 0, 5, "B ch0", "blue", None).unwrap();

    // Make book_b strictly newer than book_a
    conn.execute(
        "UPDATE highlights SET created_at = 100 WHERE book_id = ?1",
        params![book_a],
    )
    .unwrap();
    conn.execute(
        "UPDATE highlights SET created_at = 200 WHERE book_id = ?1",
        params![book_b],
    )
    .unwrap();

    let all = db::list_all_highlights(&conn).unwrap();
    let ids: Vec<i64> = all.iter().map(|h| h.highlight.id).collect();
    assert_eq!(ids, vec![b0.id, a0.id, a1.id]);
}

#[test]
fn migrate_v1_to_v2_adds_chapter_href_column() {
    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("v1.sqlite");
    let conn = Connection::open(&db_path).expect("open raw sqlite");

    // Create v1 schema (highlights without chapter_href) and user_version = 1
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         CREATE TABLE books (
           id INTEGER PRIMARY KEY,
           path TEXT NOT NULL UNIQUE,
           file_size INTEGER NOT NULL,
           file_mtime INTEGER NOT NULL,
           hash TEXT NOT NULL,
           title TEXT NOT NULL,
           author TEXT,
           word_count INTEGER NOT NULL,
           added_at INTEGER NOT NULL,
           imported_at INTEGER NOT NULL,
           missing_at INTEGER
         );
         CREATE TABLE chapters (
           book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
           idx INTEGER NOT NULL,
           href TEXT NOT NULL,
           title TEXT,
           linear INTEGER NOT NULL DEFAULT 1,
           word_count INTEGER NOT NULL,
           block_count INTEGER NOT NULL,
           PRIMARY KEY (book_id, idx)
         ) WITHOUT ROWID;
         CREATE TABLE highlights (
           id INTEGER PRIMARY KEY,
           book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
           chapter_idx INTEGER NOT NULL,
           start_block INTEGER NOT NULL,
           start_offset INTEGER NOT NULL,
           end_block INTEGER NOT NULL,
           end_offset INTEGER NOT NULL,
           text TEXT NOT NULL,
           color TEXT NOT NULL CHECK (color IN ('yellow','blue','green','pink')),
           note TEXT,
           created_at INTEGER NOT NULL,
           updated_at INTEGER NOT NULL
         );
         PRAGMA user_version = 1;",
    )
    .expect("create v1 schema");

    db::migrate(&conn).expect("migrate v1 to v2");

    let version: i64 = conn
        .query_row("PRAGMA user_version;", [], |r| r.get(0))
        .unwrap();
    assert_eq!(version, 3);

    let book_id = insert_book_with_chapters(&conn, "/tmp/migrated.epub", "Migrated");
    let hl = db::add_highlight(&conn, book_id, 0, 0, 0, 0, 5, "Hello", "yellow", None)
        .expect("add_highlight works after migration");
    assert_eq!(hl.chapter_href.as_deref(), Some("OEBPS/ch1.xhtml"));
}
