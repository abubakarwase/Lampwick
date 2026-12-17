use lampwick_lib::db;
use lampwick_lib::error::Error;
use rusqlite::{Connection, params};

fn open_test_db() -> (tempfile::TempDir, Connection) {
    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("library.sqlite");
    let conn = db::open(&db_path).expect("open db");
    (dir, conn)
}

fn insert_book(conn: &Connection, path: &str) -> i64 {
    let now = db::now_unix();
    conn.execute(
        "INSERT INTO books (path, file_size, file_mtime, hash, title, word_count, added_at, imported_at)
         VALUES (?1, 1024, ?2, 'deadbeef', 'Test Book', 10000, ?2, ?2)",
        params![path, now],
    )
    .expect("insert book");
    conn.last_insert_rowid()
}

#[test]
fn bookmarks_add_list_order_and_delete() {
    let (_dir, conn) = open_test_db();
    let book_id = insert_book(&conn, "/tmp/test-book.epub");

    let b_late = db::add_bookmark(&conn, book_id, 2, 5, Some("Later")).unwrap();
    let b_mid = db::add_bookmark(&conn, book_id, 0, 10, Some("Mid")).unwrap();
    let b_first = db::add_bookmark(&conn, book_id, 0, 2, None).unwrap();
    let b_tie = db::add_bookmark(&conn, book_id, 0, 2, Some("Tie")).unwrap();

    assert_eq!(b_first.label, None);
    assert_eq!(b_tie.label.as_deref(), Some("Tie"));

    let listed = db::list_bookmarks(&conn, book_id).unwrap();
    let ids: Vec<i64> = listed.iter().map(|b| b.id).collect();
    assert_eq!(ids, vec![b_first.id, b_tie.id, b_mid.id, b_late.id]);

    db::delete_bookmark(&conn, b_mid.id).unwrap();
    let after_delete = db::list_bookmarks(&conn, book_id).unwrap();
    let ids_after: Vec<i64> = after_delete.iter().map(|b| b.id).collect();
    assert_eq!(ids_after, vec![b_first.id, b_tie.id, b_late.id]);

    // Deleting a non-existent bookmark still succeeds.
    db::delete_bookmark(&conn, b_mid.id).unwrap();
}

#[test]
fn add_bookmark_unknown_book_returns_not_found() {
    let (_dir, conn) = open_test_db();
    let err = db::add_bookmark(&conn, 9999, 0, 0, Some("Missing")).unwrap_err();
    assert!(
        matches!(err, Error::NotFound(_)),
        "expected Error::NotFound, got {err:?}"
    );
}

#[test]
fn set_finished_sets_and_clears_finished_at() {
    let (_dir, conn) = open_test_db();
    let book_id = insert_book(&conn, "/tmp/finish-book.epub");

    let initial = db::get_book(&conn, book_id).unwrap();
    assert!(initial.summary.finished_at.is_none());

    db::set_finished(&conn, book_id, true).unwrap();
    let finished = db::get_book(&conn, book_id).unwrap();
    assert!(finished.summary.finished_at.is_some());

    db::set_finished(&conn, book_id, false).unwrap();
    let cleared = db::get_book(&conn, book_id).unwrap();
    assert!(cleared.summary.finished_at.is_none());

    let err = db::set_finished(&conn, 9999, true).unwrap_err();
    assert!(
        matches!(err, Error::NotFound(_)),
        "expected Error::NotFound, got {err:?}"
    );
}
