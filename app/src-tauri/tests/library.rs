mod common;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use lampwick_lib::db;
use lampwick_lib::error::Error;
use lampwick_lib::import::{ImportOutcome, import_book};
use lampwick_lib::library::{Event, Library};
use lampwick_lib::protocol;
use common::{build_fixture_epub, build_fixture_epub_with_ch2_text};

fn wait_until<F>(timeout: Duration, mut cond: F) -> bool
where
    F: FnMut() -> bool,
{
    let start = Instant::now();
    while start.elapsed() < timeout {
        if cond() {
            return true;
        }
        thread::sleep(Duration::from_millis(50));
    }
    cond()
}

#[test]
fn library_watcher_lifecycle_and_overlap() {
    let tmp = tempfile::tempdir().unwrap();
    let data_dir = tmp.path().join("data");
    let db_path = data_dir.join("library.sqlite");
    let watch_root = tmp.path().join("books_folder");
    fs::create_dir_all(&watch_root).unwrap();

    let conn = db::open(&db_path).expect("open db");
    let changes = Arc::new(AtomicUsize::new(0));
    let changes_cb = Arc::clone(&changes);

    let library = Library::start(db_path.clone(), data_dir.clone(), move |ev| {
        if matches!(ev, Event::LibraryChanged) {
            changes_cb.fetch_add(1, Ordering::SeqCst);
        }
    })
    .expect("start library");

    // Add folder
    let folder = library.add_folder(&conn, &watch_root).expect("add folder");
    assert_eq!(db::list_folders(&conn).unwrap().len(), 1);

    // Nested folder overlap is rejected (same, child, parent)
    let nested = watch_root.join("sub");
    fs::create_dir_all(&nested).unwrap();
    assert!(matches!(
        library.add_folder(&conn, &watch_root),
        Err(Error::FolderOverlap(_))
    ));
    assert!(matches!(
        library.add_folder(&conn, &nested),
        Err(Error::FolderOverlap(_))
    ));
    assert!(matches!(
        library.add_folder(&conn, tmp.path()),
        Err(Error::FolderOverlap(_))
    ));

    // Copy fixture EPUB into a subfolder
    let epub_path = nested.join("fixture.epub");
    let src_epub = tmp.path().join("source.epub");
    build_fixture_epub(&src_epub);
    fs::copy(&src_epub, &epub_path).unwrap();

    // Poll DB (max 10s) until book row appears
    let appeared = wait_until(Duration::from_secs(10), || {
        db::list_books(&conn).unwrap().len() == 1
    });
    assert!(appeared, "book did not appear in DB within 10s");

    let books = db::list_books(&conn).unwrap();
    assert_eq!(books.len(), 1);
    let book_id = books[0].id;
    assert!(!books[0].missing);
    assert_eq!(books[0].title, "Fixture Handbook");
    assert_eq!(
        books[0].cover_url.as_deref(),
        Some(format!("book://localhost/{book_id}/cover.jpg").as_str())
    );

    let initial_imported_at: i64 = conn
        .query_row(
            "SELECT imported_at FROM books WHERE id = ?1",
            [book_id],
            |r| r.get(0),
        )
        .unwrap();

    // Ensure unix second advances before overwrite
    while db::now_unix() <= initial_imported_at {
        thread::sleep(Duration::from_millis(100));
    }

    // Overwrite with a changed fixture -> same id, new imported_at
    let updated_src = tmp.path().join("source_v2.epub");
    build_fixture_epub_with_ch2_text(&updated_src, "Updated text in chapter two.");
    fs::copy(&updated_src, &epub_path).unwrap();

    let reimported = wait_until(Duration::from_secs(10), || {
        let imported_at: i64 = conn
            .query_row(
                "SELECT imported_at FROM books WHERE id = ?1",
                [book_id],
                |r| r.get(0),
            )
            .unwrap();
        imported_at > initial_imported_at
    });
    assert!(reimported, "book was not re-imported with new imported_at");
    assert_eq!(db::list_books(&conn).unwrap().len(), 1);
    assert_eq!(db::list_books(&conn).unwrap()[0].id, book_id);

    // Delete the file -> row stays with missing_at set and books/<id>/ kept
    let book_dir = data_dir.join("books").join(book_id.to_string());
    assert!(book_dir.is_dir());
    fs::remove_file(&epub_path).unwrap();

    let marked_missing = wait_until(Duration::from_secs(10), || {
        let b = db::list_books(&conn).unwrap();
        b.len() == 1 && b[0].missing
    });
    assert!(marked_missing, "book was not marked missing after delete");
    assert!(book_dir.is_dir(), "books/<id>/ must be kept when missing");

    let missing_at: Option<i64> = conn
        .query_row(
            "SELECT missing_at FROM books WHERE id = ?1",
            [book_id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(missing_at.is_some());

    // Copy it back -> same id, missing_at NULL
    fs::copy(&updated_src, &epub_path).unwrap();

    let restored = wait_until(Duration::from_secs(10), || {
        let b = db::list_books(&conn).unwrap();
        b.len() == 1 && !b[0].missing
    });
    assert!(restored, "book was not restored when copied back");
    let books_after = db::list_books(&conn).unwrap();
    assert_eq!(books_after.len(), 1);
    assert_eq!(books_after[0].id, book_id);
    let missing_at_after: Option<i64> = conn
        .query_row(
            "SELECT missing_at FROM books WHERE id = ?1",
            [book_id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(missing_at_after.is_none());

    // remove_folder marks its books missing and removes folder row
    library.remove_folder(&conn, folder.id).expect("remove folder");
    assert!(db::list_folders(&conn).unwrap().is_empty());
    let books_after_rm = db::list_books(&conn).unwrap();
    assert_eq!(books_after_rm.len(), 1);
    assert_eq!(books_after_rm[0].id, book_id);
    assert!(books_after_rm[0].missing);
    assert!(book_dir.is_dir());

    assert!(changes.load(Ordering::SeqCst) > 0);
}

#[test]
fn protocol_serve_valid_and_traversal_rejected() {
    let tmp = tempfile::tempdir().unwrap();
    let data_dir = tmp.path().join("data");
    let db_path = data_dir.join("library.sqlite");
    let mut conn = db::open(&db_path).expect("open db");

    let epub_path = tmp.path().join("fixture.epub");
    build_fixture_epub(&epub_path);
    let book_id = match import_book(&mut conn, &data_dir, None, &epub_path).expect("import") {
        ImportOutcome::Imported(id) => id,
        other => panic!("expected Imported, got {other:?}"),
    };

    // Chapter -> 200 + text/html
    let ch = protocol::serve(&data_dir, &format!("/{book_id}/OEBPS/ch1.xhtml"));
    assert_eq!(ch.status, 200);
    assert!(ch.content_type.starts_with("text/html"));
    let html = String::from_utf8(ch.body).unwrap();
    assert!(html.contains(r#"class="rd-chapter""#));

    // Cover -> 200 + image/jpeg
    let cover = protocol::serve(&data_dir, &format!("/{book_id}/cover.jpg"));
    assert_eq!(cover.status, 200);
    assert_eq!(cover.content_type, "image/jpeg");
    assert!(!cover.body.is_empty());

    // Traversal attempts -> 404
    let trav1 = protocol::serve(&data_dir, &format!("/{book_id}/../../library.sqlite"));
    assert_eq!(trav1.status, 404);

    let trav2 = protocol::serve(&data_dir, &format!("/{book_id}/%2e%2e/%2e%2e/library.sqlite"));
    assert_eq!(trav2.status, 404);

    // Unknown book id -> 404
    let unknown = protocol::serve(&data_dir, "/99999/cover.jpg");
    assert_eq!(unknown.status, 404);

    // Missing file -> 404
    let missing = protocol::serve(&data_dir, &format!("/{book_id}/nope.html"));
    assert_eq!(missing.status, 404);

    // Ensure library.sqlite actually exists so traversal test is meaningful
    assert!(Path::new(&db_path).is_file());
}
