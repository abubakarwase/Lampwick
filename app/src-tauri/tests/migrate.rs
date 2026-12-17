use lampwick_lib::migrate::{copy_legacy_data, legacy_dir};
use std::fs;

#[test]
fn copies_old_data_when_new_has_no_db() {
    let tmp = tempfile::tempdir().unwrap();
    let old = tmp.path().join("old");
    let new = tmp.path().join("new");
    fs::create_dir_all(old.join("books/x")).unwrap();
    fs::write(old.join("library.sqlite"), b"db-bytes").unwrap();
    fs::write(old.join("books/x/ch.html"), b"<p>hi</p>").unwrap();
    fs::write(old.join("books/x/cover.jpg"), b"cover").unwrap();

    assert!(copy_legacy_data(&old, &new).unwrap());
    assert_eq!(fs::read(new.join("library.sqlite")).unwrap(), b"db-bytes");
    assert_eq!(fs::read(new.join("books/x/ch.html")).unwrap(), b"<p>hi</p>");
    assert_eq!(fs::read(new.join("books/x/cover.jpg")).unwrap(), b"cover");
    assert_eq!(fs::read(old.join("library.sqlite")).unwrap(), b"db-bytes");
    assert_eq!(fs::read(old.join("books/x/ch.html")).unwrap(), b"<p>hi</p>");
}

#[test]
fn leaves_new_data_untouched_when_db_exists() {
    let tmp = tempfile::tempdir().unwrap();
    let old = tmp.path().join("old");
    let new = tmp.path().join("new");
    fs::create_dir_all(&old).unwrap();
    fs::create_dir_all(&new).unwrap();
    fs::write(old.join("library.sqlite"), b"old").unwrap();
    fs::write(old.join("extra.txt"), b"extra").unwrap();
    fs::write(new.join("library.sqlite"), b"new").unwrap();

    assert!(!copy_legacy_data(&old, &new).unwrap());
    assert_eq!(fs::read(new.join("library.sqlite")).unwrap(), b"new");
    assert!(!new.join("extra.txt").exists());
}

#[test]
fn does_nothing_when_old_is_missing() {
    let tmp = tempfile::tempdir().unwrap();
    let old = tmp.path().join("old");
    let new = tmp.path().join("new");

    assert!(!copy_legacy_data(&old, &new).unwrap());
    assert!(!new.exists());
}

#[test]
fn legacy_dir_is_sibling_with_old_name() {
    let new = std::path::Path::new("/a/b/com.abubakarwase.lampwick");
    assert_eq!(
        legacy_dir(new).unwrap(),
        std::path::Path::new("/a/b/com.readings.desktop")
    );
}

#[test]
fn partial_copy_without_db_is_retried() {
    let tmp = tempfile::tempdir().unwrap();
    let old = tmp.path().join("old");
    let new = tmp.path().join("new");
    fs::create_dir_all(old.join("books/x")).unwrap();
    fs::create_dir_all(new.join("books/x")).unwrap();
    fs::write(old.join("library.sqlite"), b"db").unwrap();
    fs::write(old.join("library.sqlite-wal"), b"wal").unwrap();
    fs::write(old.join("books/x/ch.html"), b"ch").unwrap();
    fs::write(old.join("books/x/b.html"), b"b").unwrap();
    fs::write(new.join("books/x/ch.html"), b"c").unwrap();

    assert!(copy_legacy_data(&old, &new).unwrap());
    assert_eq!(fs::read(new.join("books/x/ch.html")).unwrap(), b"ch");
    assert_eq!(fs::read(new.join("books/x/b.html")).unwrap(), b"b");
    assert_eq!(fs::read(new.join("library.sqlite-wal")).unwrap(), b"wal");
    assert_eq!(fs::read(new.join("library.sqlite")).unwrap(), b"db");
}
