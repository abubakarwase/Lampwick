mod common;

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use lampwick_lib::db;
use lampwick_lib::epub::Epub;
use lampwick_lib::import::{ImportOutcome, import_book};
use lampwick_lib::protocol;
use common::assert_allowed_and_well_formed_xml;

fn find_real_epubs() -> Vec<PathBuf> {
    let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let Ok(entries) = fs::read_dir(&repo_root) else {
        return Vec::new();
    };
    let mut epubs: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|s| s.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("epub"))
        })
        .collect();
    epubs.sort();
    epubs
}

#[test]
fn real_books_import_and_validate() {
    let epubs = find_real_epubs();
    if epubs.is_empty() {
        println!("SKIP: no *.epub files found in repo root");
        return;
    }

    let tmp = tempfile::tempdir().unwrap();
    let data_dir = tmp.path().join("data");
    let db_path = data_dir.join("library.sqlite");
    let mut conn = db::open(&db_path).expect("open db");

    let mut seen_saladin = false;
    let mut seen_political = false;
    let mut seen_acing = false;
    let mut largest_chapter: Option<(i64, String, usize)> = None;

    for epub_path in &epubs {
        let epub = Epub::open(epub_path).expect("open real epub");
        let opf_spine_count = epub.package.spine.len() as i64;
        drop(epub);

        let start = Instant::now();
        let outcome = import_book(&mut conn, &data_dir, None, epub_path).expect("import real epub");
        let elapsed_ms = start.elapsed().as_millis();

        let book_id = match outcome {
            ImportOutcome::Imported(id) => id,
            other => panic!("expected Imported, got {other:?}"),
        };

        let (title, author, publisher, has_cover, word_count): (
            String,
            Option<String>,
            Option<String>,
            i64,
            i64,
        ) = conn
            .query_row(
                "SELECT title, author, publisher, has_cover, word_count FROM books WHERE id = ?1",
                [book_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();

        println!("IMPORT {} {} ms", title, elapsed_ms);
        #[cfg(not(debug_assertions))]
        assert!(
            elapsed_ms <= 3000,
            "import of '{title}' took {elapsed_ms} ms (> 3000 ms)"
        );

        // Common assertions for all 3 books
        let book_dir = data_dir.join("books").join(book_id.to_string());
        assert_eq!(has_cover, 1, "expected cover for '{title}'");
        assert!(
            book_dir.join("cover.jpg").exists(),
            "expected cover.jpg on disk for '{title}'"
        );

        let chapter_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM chapters WHERE book_id = ?1",
                [book_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            chapter_count, opf_spine_count,
            "spine count mismatch for '{title}'"
        );

        let toc_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM toc WHERE book_id = ?1",
                [book_id],
                |r| r.get(0),
            )
            .unwrap();
        assert!(
            toc_count >= 40,
            "expected TOC >= 40 for '{title}', got {toc_count}"
        );

        assert!(
            word_count > 50_000,
            "expected word_count > 50000 for '{title}', got {word_count}"
        );

        let chapter_word_sum: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(word_count), 0) FROM chapters WHERE book_id = ?1",
                [book_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            chapter_word_sum, word_count,
            "chapter word counts must sum to book word_count for '{title}'"
        );

        // Read all chapters from disk and validate XML + allowed elements/classes/attrs + no style=
        let mut stmt = conn
            .prepare("SELECT href FROM chapters WHERE book_id = ?1 ORDER BY idx")
            .unwrap();
        let hrefs: Vec<String> = stmt
            .query_map([book_id], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();

        let mut chapters_html: Vec<(String, String)> = Vec::with_capacity(hrefs.len());
        for href in hrefs {
            let path = book_dir.join(&href);
            let html = fs::read_to_string(&path)
                .unwrap_or_else(|e| panic!("failed reading {}: {e}", path.display()));
            assert!(
                !html.contains("style="),
                "found style= in {href} of '{title}'"
            );
            assert_allowed_and_well_formed_xml(&html);
            let byte_len = html.len();
            if largest_chapter
                .as_ref()
                .is_none_or(|(_, _, max_len)| byte_len > *max_len)
            {
                largest_chapter = Some((book_id, href.clone(), byte_len));
            }
            chapters_html.push((href, html));
        }

        let find_chapter = |suffix: &str| -> Option<&str> {
            chapters_html
                .iter()
                .find(|(href, _)| href.ends_with(suffix))
                .map(|(_, html)| html.as_str())
        };

        let title_lower = title.to_ascii_lowercase();
        if title_lower.contains("saladin") {
            seen_saladin = true;
            assert_eq!(title, "The Life and Legend of the Sultan Saladin");
            assert_eq!(author.as_deref(), Some("Jonathan Phillips"));
            assert_eq!(publisher.as_deref(), Some("Yale University Press"));

            let ch01 = find_chapter("ch01.html").expect("ch01.html in Saladin");
            assert!(
                ch01.contains(r#"class="rd-label""#) && ch01.contains(">Chapter 1</p>"),
                "Saladin ch01.html missing Chapter 1 label"
            );
            assert!(
                ch01.contains("The Muslim Near East and the First Crusade")
                    && (ch01.contains("<h1 ") || ch01.contains("<h1>")),
                "Saladin ch01.html missing expected h1"
            );
            assert!(
                ch01.contains(r#"class="rd-noteref""#),
                "Saladin ch01.html missing a.rd-noteref"
            );

            assert!(
                chapters_html
                    .iter()
                    .any(|(_, h)| h.contains("<figure") && h.contains("<figcaption")),
                "Saladin missing figure > figcaption"
            );

            let notes = find_chapter("notes.html").expect("notes.html in Saladin");
            assert!(
                notes.contains(r#"class="rd-fn""#),
                "Saladin notes.html missing .rd-fn"
            );

            let fts_hits: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM fts WHERE book_id = ?1 AND fts MATCH 'Saladin'",
                    [book_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(fts_hits > 0, "Saladin FTS 'Saladin' should hit");
        } else if title_lower.contains("political order") {
            seen_political = true;
            assert!(
                title.contains("Political Order and Political Decay"),
                "unexpected Political Order title: {title}"
            );
            assert_eq!(author.as_deref(), Some("Francis Fukuyama"));
            assert!(
                publisher.as_deref().is_some_and(|p| p.contains("Profile")),
                "unexpected Political Order publisher: {publisher:?}"
            );

            let chap01 = find_chapter("chap01.html").expect("chap01.html in Political Order");
            assert!(
                chap01.contains(r#"class="rd-label""#) && chap01.contains(">Chapter 1</p>"),
                "Political Order chap01.html missing Chapter 1 label"
            );
            assert!(
                chap01.contains("WHAT IS POLITICAL DEVELOPMENT?")
                    && (chap01.contains("<h1 ") || chap01.contains("<h1>")),
                "Political Order chap01.html missing expected h1"
            );
            assert!(
                chap01.contains("GETTING TO DENMARK")
                    && (chap01.contains("<h2 ") || chap01.contains("<h2>")),
                "Political Order chap01.html missing expected h2"
            );

            let chap02 = find_chapter("chap02.html").expect("chap02.html in Political Order");
            assert!(
                chap02.contains("<figure")
                    && chap02.contains("<figcaption")
                    && chap02.contains("FIGURE 1"),
                "Political Order chap02.html missing figure with caption FIGURE 1"
            );

            let fts_hits: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM fts WHERE book_id = ?1 AND fts MATCH 'Denmark'",
                    [book_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(fts_hits > 0, "Political Order FTS 'Denmark' should hit");
        } else if title_lower.contains("acing") {
            seen_acing = true;
            assert_eq!(author.as_deref(), Some("Zhiyong Tan"));
            assert_eq!(publisher.as_deref(), Some("Manning Publications Co."));

            assert!(
                toc_count >= 400,
                "Acing TOC expected >= 400, got {toc_count}"
            );
            let max_depth: i64 = conn
                .query_row(
                    "SELECT MAX(depth) FROM toc WHERE book_id = ?1",
                    [book_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(max_depth, 2, "Acing TOC max depth expected 2");

            let anchored_toc: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM toc WHERE book_id = ?1 AND anchor IS NOT NULL",
                    [book_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(anchored_toc > 0, "Acing TOC expected anchors set");

            let ch01 = find_chapter("01.html").expect("01.html in Acing");
            assert!(
                ch01.contains(r#"class="rd-label""#) && ch01.contains(">Chapter 1</p>"),
                "Acing 01.html missing Chapter 1 label"
            );
            assert!(
                ch01.contains("A walkthrough of system design concepts")
                    && (ch01.contains("<h1 ") || ch01.contains("<h1>")),
                "Acing 01.html missing expected h1"
            );
            assert!(
                ch01.contains(r#"<aside class="rd-note""#)
                    && ch01.contains(r#"class="rd-note-title""#)
                    && ch01.contains(">Note</p>")
                    && ch01.contains(">Definition</p>"),
                "Acing 01.html missing Note and Definition callouts"
            );
            assert!(
                ch01.contains("<figure")
                    && ch01.contains("<figcaption")
                    && ch01.contains("Figure 1.1"),
                "Acing 01.html missing figure with figcaption starting 'Figure 1.1'"
            );
            assert!(
                chapters_html
                    .iter()
                    .any(|(_, h)| h.matches("<code>").count() > h.matches("><code>").count()),
                "Acing missing inline <code>"
            );

            assert!(
                chapters_html
                    .iter()
                    .any(|(_, h)| h.contains("><code>") && h.contains("<pre")),
                "Acing missing pre > code"
            );
            assert!(
                chapters_html.iter().all(|(_, h)| !h.contains('➥')),
                "Acing should not contain code continuation arrow ➥"
            );
            assert!(
                chapters_html
                    .iter()
                    .any(|(_, h)| h.contains(r#"<aside class="rd-note" data-kind="sidebar">"#)),
                "Acing missing aside.rd-note[data-kind=sidebar]"
            );

            let fts_hits: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM fts WHERE book_id = ?1 AND fts MATCH 'scalability'",
                    [book_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(fts_hits > 0, "Acing FTS 'scalability' should hit");
        }
    }

    assert!(
        seen_saladin && seen_political && seen_acing,
        "expected all 3 real books (saladin={seen_saladin}, political={seen_political}, acing={seen_acing})"
    );

    let (largest_book_id, largest_href, largest_len) =
        largest_chapter.expect("expected at least one chapter");
    let serve_path = format!("/{largest_book_id}/{largest_href}");
    let start = Instant::now();
    let served = protocol::serve(&data_dir, &serve_path);
    let serve_ms = start.elapsed().as_millis();
    assert_eq!(served.status, 200);
    assert!(served.content_type.starts_with("text/html"));
    assert_eq!(served.body.len(), largest_len);
    println!("SERVE {} ms ({} bytes)", serve_ms, largest_len);
    #[cfg(not(debug_assertions))]
    assert!(
        serve_ms <= 20,
        "protocol::serve of largest chapter took {serve_ms} ms (> 20 ms)"
    );

    let start = Instant::now();
    let global = db::search_all(&conn, "system").expect("search_all system");
    let search_ms = start.elapsed().as_millis();
    println!("SEARCH_ALL 'system' {} ms ({} hits)", search_ms, global.hits.len());
    assert!(!global.hits.is_empty(), "expected hits for 'system' across real books");
    assert!(
        search_ms < 50,
        "search_all('system') took {search_ms} ms (>= 50 ms)"
    );
}
