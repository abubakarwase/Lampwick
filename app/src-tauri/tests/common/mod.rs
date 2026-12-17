use std::collections::HashSet;
use std::fs::File;
use std::io::Write;
use std::path::Path;

use quick_xml::Reader;
use quick_xml::events::Event;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

#[allow(dead_code)]
pub const ALLOWED_ELEMENTS: &[&str] = &[
    "article",
    "p",
    "h1",
    "h2",
    "h3",
    "a",
    "span",
    "em",
    "strong",
    "sup",
    "sub",
    "br",
    "hr",
    "pre",
    "code",
    "blockquote",
    "ul",
    "ol",
    "li",
    "dl",
    "dt",
    "dd",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "caption",
    "figure",
    "figcaption",
    "img",
    "aside",
];

#[allow(dead_code)]
pub const ALLOWED_CLASSES: &[&str] = &[
    "rd-chapter",
    "rd-label",
    "rd-note",
    "rd-note-title",
    "rd-noteref",
    "rd-fn",
];

#[allow(dead_code)]
pub const ALLOWED_ATTRS: &[&str] = &[
    "id",
    "class",
    "href",
    "src",
    "alt",
    "colspan",
    "rowspan",
    "data-kind",
    "data-b",
    "data-chapter",
    "data-internal",
];

#[allow(dead_code)]
pub fn assert_allowed_and_well_formed_xml(html: &str) {
    let allowed_els: HashSet<&str> = ALLOWED_ELEMENTS.iter().copied().collect();
    let allowed_cls: HashSet<&str> = ALLOWED_CLASSES.iter().copied().collect();
    let allowed_attrs: HashSet<&str> = ALLOWED_ATTRS.iter().copied().collect();

    let mut reader = Reader::from_str(html);
    reader.config_mut().check_end_names = true;

    let mut buf = Vec::new();
    let mut stack: Vec<String> = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let tag = e.name().as_ref().to_string();
                assert!(
                    allowed_els.contains(tag.as_str()),
                    "disallowed element <{tag}> in:\n{html}"
                );
                for attr in e.attributes() {
                    let attr = attr.expect("valid attribute");
                    let key = attr.key.as_ref().to_string();
                    assert!(
                        allowed_attrs.contains(key.as_str()),
                        "disallowed attribute {key} on <{tag}> in:\n{html}"
                    );
                    if key == "class" {
                        let val = attr.value.as_ref();
                        for tok in val.split_whitespace() {
                            assert!(
                                allowed_cls.contains(tok),
                                "disallowed class '{tok}' on <{tag}> in:\n{html}"
                            );
                        }
                    }
                }
                stack.push(tag);
            }
            Ok(Event::Empty(e)) => {
                let tag = e.name().as_ref().to_string();
                assert!(
                    allowed_els.contains(tag.as_str()),
                    "disallowed empty element <{tag}/> in:\n{html}"
                );
                for attr in e.attributes() {
                    let attr = attr.expect("valid attribute");
                    let key = attr.key.as_ref().to_string();
                    assert!(
                        allowed_attrs.contains(key.as_str()),
                        "disallowed attribute {key} on <{tag}/> in:\n{html}"
                    );
                    if key == "class" {
                        let val = attr.value.as_ref();
                        for tok in val.split_whitespace() {
                            assert!(
                                allowed_cls.contains(tok),
                                "disallowed class '{tok}' on <{tag}/> in:\n{html}"
                            );
                        }
                    }
                }
            }
            Ok(Event::End(e)) => {
                let tag = e.name().as_ref().to_string();
                let popped = stack.pop();
                assert_eq!(popped.as_deref(), Some(tag.as_str()), "mismatched end tag");
            }
            Ok(Event::Eof) => break,
            Err(e) => panic!("normalized HTML failed XML parse: {e}\nHTML:\n{html}"),
            _ => {}
        }
        buf.clear();
    }
    assert!(stack.is_empty(), "unclosed tags: {stack:?}");
}

/// Valid 1x1 transparent RGBA PNG (67 bytes).
pub const TINY_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
    0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
    0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
    0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
    0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
];

#[allow(dead_code)]
pub fn build_fixture_epub(path: &Path) {
    build_fixture_epub_with_ch2_text(path, "This is the final paragraph.");
}

#[allow(dead_code)]
pub fn build_fixture_epub_with_ch2_text(path: &Path, ch2_text: &str) {
    let file = File::create(path).expect("create fixture epub");
    let mut zip = ZipWriter::new(file);

    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    // 1. mimetype first and stored
    zip.start_file("mimetype", stored).unwrap();
    zip.write_all(b"application/epub+zip").unwrap();

    // 2. META-INF/container.xml
    zip.start_file("META-INF/container.xml", deflated).unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>"#,
    )
    .unwrap();

    // 3. OEBPS/content.opf
    zip.start_file("OEBPS/content.opf", deflated).unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:identifier id="uid">urn:uuid:fixture-0001</dc:identifier>
    <dc:title>Fixture Handbook</dc:title>
    <dc:creator opf:role="aut">Ada Lovelace</dc:creator>
    <dc:creator opf:role="edt">Ignored Editor</dc:creator>
    <dc:publisher>Example Test Press</dc:publisher>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="cover-img" href="img/cover.png" media-type="image/png" properties="cover-image"/>
    <item id="fig-img" href="img/fig.png" media-type="image/png"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>"#,
    )
    .unwrap();

    // 4. OEBPS/nav.xhtml
    zip.start_file("OEBPS/nav.xhtml", deflated).unwrap();
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Contents</title></head>
<body>
  <nav epub:type="toc">
    <ol>
      <li>
        <a href="ch1.xhtml">Chapter 1: Foundations</a>
        <ol>
          <li><a href="ch1.xhtml#sec1">Core Concepts</a></li>
          <li><a href="ch1.xhtml#sec2">Deep Dive</a></li>
        </ol>
      </li>
      <li><a href="ch2.xhtml">Chapter 2: Conclusion</a></li>
    </ol>
  </nav>
</body>
</html>"#,
    )
    .unwrap();

    // 5. OEBPS/style.css
    zip.start_file("OEBPS/style.css", deflated).unwrap();
    zip.write_all(b"body { font-family: serif; color: #111; }").unwrap();

    // 6. OEBPS/img/cover.png and OEBPS/img/fig.png
    zip.start_file("OEBPS/img/cover.png", stored).unwrap();
    zip.write_all(TINY_PNG).unwrap();

    zip.start_file("OEBPS/img/fig.png", stored).unwrap();
    zip.write_all(TINY_PNG).unwrap();

    // 7. OEBPS/ch1.xhtml
    zip.start_file("OEBPS/ch1.xhtml", deflated).unwrap();
    zip.write_all(
        br##"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head>
  <title>Chapter 1</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <section data-type="chapter" id="chap1">
    <h1 class="chapter-title"><span class="label">1</span> Foundations of Systems</h1>
    <p style="color: red; font-size: 14pt;">Introductory&nbsp;paragraph&mdash;with <font size="4">legacy font</font> and inline <code>let x = 1;</code> plus <tt>monospaced</tt> text.<a epub:type="noteref" href="#fn1">1</a></p>

    <h2 id="sec1">Core Concepts</h2>
    <div data-type="note">
      <h5>Architecture Note</h5>
      <p>Keep the core pure and testable.</p>
    </div>

    <div data-type="warning">
      <p>Do not mutate source files.</p>
    </div>

    <pre data-type="programlisting"><span class="kw">fn</span> <span class="fn">main</span>() {
    println!("hello");
}</pre>

    <h3 id="sec2">Deep Dive</h3>
    <figure>
      <img src="img/fig.png" alt="Diagram"/>
      <figcaption>Figure 1. System overview.</figcaption>
    </figure>

    <div class="weird-box">Unknown container text preserved.</div>

    <p>See <a href="ch2.xhtml#end">the ending</a> and <a href="https://example.com">external site</a>.</p>

    <aside epub:type="footnote" id="fn1">
      <p>Footnote body explaining the reference.</p>
    </aside>
  </section>
</body>
</html>"##,
    )
    .unwrap();

    // 8. OEBPS/ch2.xhtml
    zip.start_file("OEBPS/ch2.xhtml", deflated).unwrap();
    let ch2 = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Chapter 2</title></head>
<body>
  <h1>Conclusion</h1>
  <p id="end">{ch2_text}</p>
</body>
</html>"#
    );
    zip.write_all(ch2.as_bytes()).unwrap();

    zip.finish().unwrap();
}
