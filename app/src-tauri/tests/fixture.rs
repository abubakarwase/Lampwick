mod common;

use lampwick_lib::db;
use lampwick_lib::epub::Epub;
use lampwick_lib::import::{ImportOutcome, import_book, mark_missing};
use lampwick_lib::normalize::normalize_chapter;
use common::assert_allowed_and_well_formed_xml;

#[test]
fn fixture_parse_and_normalize() {
    let dir = tempfile::tempdir().unwrap();
    let epub_path = dir.path().join("fixture.epub");
    common::build_fixture_epub(&epub_path);

    let mut epub = Epub::open(&epub_path).expect("open fixture epub");
    let pkg = epub.package.clone();

    // Metadata
    assert_eq!(pkg.title, "Fixture Handbook");
    assert_eq!(pkg.author.as_deref(), Some("Ada Lovelace"));
    assert_eq!(pkg.publisher.as_deref(), Some("Example Test Press"));
    assert_eq!(pkg.version.as_deref(), Some("3.0"));

    // Spine
    assert_eq!(pkg.spine.len(), 2);
    assert_eq!(pkg.spine[0].href, "OEBPS/ch1.xhtml");
    assert_eq!(pkg.spine[1].href, "OEBPS/ch2.xhtml");
    assert!(pkg.spine[0].linear);
    assert!(pkg.spine[1].linear);

    // Cover
    assert_eq!(pkg.cover_href.as_deref(), Some("OEBPS/img/cover.png"));

    // Nav TOC depth and anchors
    assert_eq!(pkg.toc.len(), 4);
    assert_eq!(pkg.toc[0].depth, 0);
    assert_eq!(pkg.toc[0].label, "Chapter 1: Foundations");
    assert_eq!(pkg.toc[0].href, "OEBPS/ch1.xhtml");
    assert_eq!(pkg.toc[0].anchor, None);

    assert_eq!(pkg.toc[1].depth, 1);
    assert_eq!(pkg.toc[1].label, "Core Concepts");
    assert_eq!(pkg.toc[1].href, "OEBPS/ch1.xhtml");
    assert_eq!(pkg.toc[1].anchor.as_deref(), Some("sec1"));

    assert_eq!(pkg.toc[2].depth, 1);
    assert_eq!(pkg.toc[2].label, "Deep Dive");
    assert_eq!(pkg.toc[2].href, "OEBPS/ch1.xhtml");
    assert_eq!(pkg.toc[2].anchor.as_deref(), Some("sec2"));

    assert_eq!(pkg.toc[3].depth, 0);
    assert_eq!(pkg.toc[3].label, "Chapter 2: Conclusion");
    assert_eq!(pkg.toc[3].href, "OEBPS/ch2.xhtml");
    assert_eq!(pkg.toc[3].anchor, None);

    // Normalize ch1
    let ch1_bytes = epub.read_entry(&pkg.spine[0].href).unwrap();
    let ch1 = normalize_chapter(&ch1_bytes, &pkg.spine[0].href, 42, 0);

    // Well-formed XML + allowed elements/classes/attributes only
    assert_allowed_and_well_formed_xml(&ch1.html);

    // Title & chapter label
    assert_eq!(ch1.title.as_deref(), Some("Foundations of Systems"));
    assert!(
        ch1.html.contains(r#"class="rd-label""#) && ch1.html.contains(">Chapter 1</p>"),
        "expected p.rd-label Chapter 1 in:\n{}",
        ch1.html
    );
    assert_eq!(
        ch1.html.matches("<h1 ").count() + ch1.html.matches("<h1>").count(),
        1,
        "expected exactly one h1 in:\n{}",
        ch1.html
    );

    // Notes with data-kind="note" and "warning"
    assert!(
        ch1.html
            .contains(r#"<aside class="rd-note" data-kind="note">"#),
        "expected aside.rd-note[data-kind=note] in:\n{}",
        ch1.html
    );
    assert!(
        ch1.html
            .contains(r#"class="rd-note-title""#)
            && ch1.html.contains(">Architecture Note</p>"),
        "expected p.rd-note-title in:\n{}",
        ch1.html
    );
    assert!(
        ch1.html
            .contains(r#"<aside class="rd-note" data-kind="warning">"#),
        "expected aside.rd-note[data-kind=warning] in:\n{}",
        ch1.html
    );

    // Code block pre > code and inline code
    assert!(
        ch1.html.contains("><code>fn main()"),
        "expected pre > code in:\n{}",
        ch1.html
    );
    assert!(
        ch1.html.contains("<code>let x = 1;</code>"),
        "expected inline code in:\n{}",
        ch1.html
    );
    assert!(
        ch1.html.contains("<code>monospaced</code>"),
        "expected tt -> inline code in:\n{}",
        ch1.html
    );

    // Figure > img + figcaption
    assert!(
        ch1.html.contains(r#"<img src="book://localhost/42/OEBPS/img/fig.png" alt="Diagram" /><figcaption>Figure 1. System overview.</figcaption></figure>"#),
        "expected figure > img + figcaption in:\n{}",
        ch1.html
    );

    // NoteRef and Footnote
    assert!(
        ch1.html.contains(r#"class="rd-noteref""#),
        "expected a.rd-noteref in:\n{}",
        ch1.html
    );
    assert!(
        ch1.html.contains(r#"class="rd-fn""#),
        "expected .rd-fn in:\n{}",
        ch1.html
    );

    // Internal link to OEBPS/ch2.xhtml#end and external link unchanged
    assert!(
        ch1.html
            .contains(r#"href="OEBPS/ch2.xhtml#end" data-internal="1""#),
        "expected data-internal link to OEBPS/ch2.xhtml#end in:\n{}",
        ch1.html
    );
    assert!(
        ch1.html.contains(r#"href="https://example.com""#),
        "expected external link unchanged in:\n{}",
        ch1.html
    );

    // Unknown div.weird-box text preserved in <p>
    assert!(
        ch1.html.contains(">Unknown container text preserved.</p>"),
        "expected div.weird-box text in <p> in:\n{}",
        ch1.html
    );

    // Entities resolved (&nbsp; -> \u{00A0}, &mdash; -> \u{2014})
    assert!(
        ch1.html.contains("Introductory\u{00A0}paragraph\u{2014}with"),
        "expected resolved HTML entities in:\n{}",
        ch1.html
    );

    // No style, no font, no link
    assert!(!ch1.html.contains("style="));
    assert!(!ch1.html.contains("<font"));
    assert!(!ch1.html.contains("<link"));

    // Headings and words
    assert!(ch1.words > 0);
    assert_eq!(ch1.headings.len(), 2);
    assert_eq!(ch1.headings[0].level, 2);
    assert_eq!(ch1.headings[0].text, "Core Concepts");
    assert_eq!(ch1.headings[0].anchor, "sec1");
    assert!(ch1.headings[0].words_before > 0);

    assert_eq!(ch1.headings[1].level, 3);
    assert_eq!(ch1.headings[1].text, "Deep Dive");
    assert_eq!(ch1.headings[1].anchor, "sec2");
    assert!(ch1.headings[1].words_before > ch1.headings[0].words_before);

    // Normalize ch2
    let ch2_bytes = epub.read_entry(&pkg.spine[1].href).unwrap();
    let ch2 = normalize_chapter(&ch2_bytes, &pkg.spine[1].href, 42, 1);
    assert_allowed_and_well_formed_xml(&ch2.html);
    assert_eq!(ch2.title.as_deref(), Some("Conclusion"));
    assert!(ch2.html.contains(r#"id="end""#));
    assert!(ch2.words > 0);
}

#[test]
fn empty_id_anchor_between_blocks_is_kept() {
    let xhtml = br#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head>
<body><p>One.</p><a id="page_5"></a><p>Two.</p></body></html>"#;
    let out = normalize_chapter(xhtml, "OEBPS/ch.xhtml", 1, 0);
    assert!(
        out.html.contains(r#"<span id="page_5"></span>"#),
        "anchor lost:\n{}",
        out.html
    );
    assert_allowed_and_well_formed_xml(&out.html);
}

#[test]
fn fixture_import_lifecycle_and_fts5() {
    let dir = tempfile::tempdir().unwrap();
    let data_dir = dir.path().join("data");
    let db_path = data_dir.join("library.sqlite");
    let epub_path = dir.path().join("fixture.epub");
    common::build_fixture_epub(&epub_path);

    let mut conn = db::open(&db_path).expect("open db");

    let user_version: i64 = conn
        .query_row("PRAGMA user_version;", [], |r| r.get(0))
        .unwrap();
    assert_eq!(user_version, 3);

    // Import book
    let outcome = import_book(&mut conn, &data_dir, None, &epub_path).expect("import fixture");
    let book_id = match outcome {
        ImportOutcome::Imported(id) => id,
        other => panic!("expected Imported, got {other:?}"),
    };

    // Check rows in books, chapters, toc, headings, fts
    let (title, author, publisher, has_cover, word_count, missing_at): (
        String,
        Option<String>,
        Option<String>,
        i64,
        i64,
        Option<i64>,
    ) = conn
        .query_row(
            "SELECT title, author, publisher, has_cover, word_count, missing_at FROM books WHERE id = ?1",
            [book_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .unwrap();
    assert_eq!(title, "Fixture Handbook");
    assert_eq!(author.as_deref(), Some("Ada Lovelace"));
    assert_eq!(publisher.as_deref(), Some("Example Test Press"));
    assert_eq!(has_cover, 1);
    assert!(word_count > 0);
    assert!(missing_at.is_none());

    let chapter_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM chapters WHERE book_id = ?1", [book_id], |r| r.get(0))
        .unwrap();
    assert_eq!(chapter_count, 2);

    let toc_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM toc WHERE book_id = ?1", [book_id], |r| r.get(0))
        .unwrap();
    assert_eq!(toc_count, 4);

    let heading_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM headings WHERE book_id = ?1", [book_id], |r| r.get(0))
        .unwrap();
    assert_eq!(heading_count, 2);

    let fts_hits: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM fts WHERE book_id = ?1 AND fts MATCH 'note'",
            [book_id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(fts_hits >= 1, "expected FTS MATCH 'note' to hit");

    // Check files on disk
    let book_dir = data_dir.join("books").join(book_id.to_string());
    assert!(book_dir.join("cover.jpg").exists());
    assert!(book_dir.join("OEBPS/ch1.xhtml").exists());
    assert!(book_dir.join("OEBPS/ch2.xhtml").exists());
    assert!(book_dir.join("OEBPS/img/fig.png").exists());
    assert!(!book_dir.join("OEBPS/style.css").exists());

    // Insert progress, bookmark, highlight to verify they survive mark_missing and re-import
    let now = db::now_unix();
    conn.execute(
        "INSERT INTO progress (book_id, chapter_idx, block, block_offset, percent, updated_at)
         VALUES (?1, 1, 0, 0.0, 0.5, ?2)",
        rusqlite::params![book_id, now],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO bookmarks (book_id, chapter_idx, block, label, created_at)
         VALUES (?1, 0, 1, 'bm', ?2)",
        rusqlite::params![book_id, now],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO highlights (book_id, chapter_idx, start_block, start_offset, end_block, end_offset, text, color, note, created_at, updated_at)
         VALUES (?1, 0, 1, 0, 1, 5, 'Intro', 'yellow', 'n', ?2, ?2)",
        rusqlite::params![book_id, now],
    )
    .unwrap();

    // Re-import of same file -> Unchanged
    let outcome2 = import_book(&mut conn, &data_dir, None, &epub_path).expect("re-import unchanged");
    assert_eq!(outcome2, ImportOutcome::Unchanged(book_id));

    // Changing a byte -> re-imports with same id
    common::build_fixture_epub_with_ch2_text(&epub_path, "This is the updated final paragraph.");
    let outcome3 = import_book(&mut conn, &data_dir, None, &epub_path).expect("re-import modified");
    assert_eq!(outcome3, ImportOutcome::Imported(book_id));

    let updated_hits: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM fts WHERE book_id = ?1 AND fts MATCH 'updated'",
            [book_id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(updated_hits, 1);

    // mark_missing sets missing_at and keeps every row and the book folder
    mark_missing(&conn, book_id).expect("mark_missing");
    let missing_after: Option<i64> = conn
        .query_row("SELECT missing_at FROM books WHERE id = ?1", [book_id], |r| r.get(0))
        .unwrap();
    assert!(missing_after.is_some());
    assert!(book_dir.exists());
    assert!(book_dir.join("cover.jpg").exists());

    for table in ["books", "chapters", "toc", "headings", "fts", "progress", "bookmarks", "highlights"] {
        let col = if table == "books" { "id" } else { "book_id" };
        let cnt: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {table} WHERE {col} = ?1"), [book_id], |r| r.get(0))
            .unwrap();
        assert!(cnt >= 1, "expected rows in {table} to be kept after mark_missing");
    }

    // Re-importing the same file clears missing_at with the same id
    let outcome4 = import_book(&mut conn, &data_dir, None, &epub_path).expect("re-import returning");
    assert_eq!(outcome4, ImportOutcome::Unchanged(book_id));
    let missing_cleared: Option<i64> = conn
        .query_row("SELECT missing_at FROM books WHERE id = ?1", [book_id], |r| r.get(0))
        .unwrap();
    assert!(missing_cleared.is_none());

    // Moving file to a new path re-points with the same id
    let moved_path = dir.path().join("moved_fixture.epub");
    std::fs::rename(&epub_path, &moved_path).unwrap();
    let outcome5 = import_book(&mut conn, &data_dir, None, &moved_path).expect("re-import moved");
    assert_eq!(outcome5, ImportOutcome::Unchanged(book_id));
    let new_path: String = conn
        .query_row("SELECT path FROM books WHERE id = ?1", [book_id], |r| r.get(0))
        .unwrap();
    assert_eq!(new_path, moved_path.to_string_lossy());
}
