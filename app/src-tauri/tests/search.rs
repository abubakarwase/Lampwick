mod common;

use std::time::Instant;

use lampwick_lib::db;
use lampwick_lib::import::{ImportOutcome, import_book};

fn import_fixture() -> (tempfile::TempDir, rusqlite::Connection, i64) {
    let dir = tempfile::tempdir().unwrap();
    let data_dir = dir.path().join("data");
    let db_path = data_dir.join("library.sqlite");
    let epub_path = dir.path().join("fixture.epub");
    common::build_fixture_epub(&epub_path);

    let mut conn = db::open(&db_path).expect("open db");
    let outcome = import_book(&mut conn, &data_dir, None, &epub_path).expect("import fixture");
    let book_id = match outcome {
        ImportOutcome::Imported(id) => id,
        other => panic!("expected Imported, got {other:?}"),
    };
    (dir, conn, book_id)
}

#[test]
fn fts_query_sanitizes_and_formats_tokens() {
    assert_eq!(
        db::fts_query("rust  async").as_deref(),
        Some("\"rust\" \"async\"*")
    );
    assert_eq!(db::fts_query("\"; DROP").as_deref(), Some("\"DROP\"*"));
    assert_eq!(db::fts_query("  "), None);
    assert_eq!(db::fts_query("!!! --- '' ..."), None);
    assert_eq!(
        db::fts_query("O'Brien well-known").as_deref(),
        Some("\"O'Brien\" \"well-known\"*")
    );
    assert_eq!(
        db::fts_query("café résumé").as_deref(),
        Some("\"café\" \"résumé\"*")
    );
}

#[test]
fn search_book_finds_note_with_snippet_markers() {
    let (_dir, conn, book_id) = import_fixture();

    let start = Instant::now();
    let hits = db::search_book(&conn, book_id, "note").expect("search_book");
    let elapsed = start.elapsed();

    assert!(
        elapsed.as_millis() < 50,
        "search_book took {} ms (>= 50 ms)",
        elapsed.as_millis()
    );
    assert!(!hits.is_empty(), "expected hits for 'note'");
    assert!(
        hits.iter()
            .all(|h| h.book_id == book_id && h.snippet.contains('\u{2}') && h.snippet.contains('\u{3}')),
        "expected snippet markers in all hits: {hits:?}"
    );
}

#[test]
fn search_book_punctuation_only_returns_empty_without_error() {
    let (_dir, conn, book_id) = import_fixture();

    let start = Instant::now();
    let hits = db::search_book(&conn, book_id, "!!! \"\" ;;; ---").expect("search_book");
    let elapsed = start.elapsed();

    assert!(
        elapsed.as_millis() < 50,
        "search_book punctuation took {} ms (>= 50 ms)",
        elapsed.as_millis()
    );
    assert!(hits.is_empty());

    let empty_hits = db::search_book(&conn, book_id, "   ").expect("empty query");
    assert!(empty_hits.is_empty());
}

#[test]
fn search_all_returns_book_hits_and_highlights_matched_by_note() {
    let (_dir, conn, book_id) = import_fixture();

    let hl = db::add_highlight(
        &conn,
        book_id,
        0,
        0,
        0,
        0,
        10,
        "Foundations",
        "yellow",
        Some("Important note about architecture"),
    )
    .expect("add highlight");

    let start = Instant::now();
    let result = db::search_all(&conn, "note").expect("search_all");
    let elapsed = start.elapsed();

    assert!(
        elapsed.as_millis() < 50,
        "search_all took {} ms (>= 50 ms)",
        elapsed.as_millis()
    );
    assert!(!result.hits.is_empty(), "expected book hits for 'note'");
    assert!(
        result
            .hits
            .iter()
            .all(|h| h.book_title == "Fixture Handbook" && !h.book_missing),
        "unexpected hit metadata: {:?}",
        result.hits
    );
    assert_eq!(result.highlights.len(), 1);
    assert_eq!(result.highlights[0].highlight.id, hl.id);
    assert_eq!(result.highlights[0].book_title, "Fixture Handbook");
}

#[test]
fn search_all_escapes_like_wildcards_in_highlights() {
    let (_dir, conn, book_id) = import_fixture();

    db::add_highlight(
        &conn,
        book_id,
        0,
        0,
        0,
        0,
        10,
        "Plain text",
        "yellow",
        Some("100% ready_now"),
    )
    .expect("add highlight with wildcards");
    db::add_highlight(
        &conn,
        book_id,
        0,
        1,
        0,
        1,
        10,
        "Other text",
        "blue",
        Some("1000 readyXnow"),
    )
    .expect("add non-matching highlight");

    let start = Instant::now();
    let res = db::search_all(&conn, "100%").expect("search_all literal percent");
    let elapsed = start.elapsed();
    assert!(elapsed.as_millis() < 50);
    assert_eq!(res.highlights.len(), 1);
    assert_eq!(res.highlights[0].highlight.note.as_deref(), Some("100% ready_now"));
}

#[test]
fn migrate_v2_rebuilds_fts_and_adds_indexes() {
    let (_dir, conn, book_id) = import_fixture();

    conn.execute_batch(
        "BEGIN;
         DROP INDEX IF EXISTS books_folder;
         DROP INDEX IF EXISTS bookmarks_book;
         CREATE VIRTUAL TABLE fts_old USING fts5(
           text, book_id UNINDEXED, chapter_idx UNINDEXED, block UNINDEXED,
           tokenize = 'unicode61 remove_diacritics 2'
         );
         INSERT INTO fts_old (text, book_id, chapter_idx, block)
           SELECT text, book_id, chapter_idx, block FROM fts;
         DROP TABLE fts;
         ALTER TABLE fts_old RENAME TO fts;
         PRAGMA user_version = 2;
         COMMIT;",
    )
    .expect("downgrade to v2");

    db::migrate(&conn).expect("migrate v2 to v3");

    let version: i64 = conn
        .query_row("PRAGMA user_version;", [], |r| r.get(0))
        .unwrap();
    assert_eq!(version, 3);

    let hits = db::search_book(&conn, book_id, "note").expect("search_book after migration");
    assert!(!hits.is_empty());

    let all = db::search_all(&conn, &book_id.to_string()).expect("search_all numeric query");
    assert!(all.hits.iter().all(|h| h.hit.snippet.contains('\u{2}')));

    let idx_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('books_folder', 'bookmarks_book')",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(idx_count, 2);
}
