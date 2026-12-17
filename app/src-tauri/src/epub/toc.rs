use quick_xml::Reader;
use quick_xml::events::Event;

use crate::epub::opf::{attr_value, normalize_ws, resolve_entity};
use crate::epub::{local_name, resolve_path, split_href_anchor};
use crate::error::{Error, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TocEntry {
    pub depth: u32,
    pub label: String,
    pub href: String,
    pub anchor: Option<String>,
}

pub fn parse_nav(bytes: &[u8], nav_href: &str) -> Result<Vec<TocEntry>> {
    let mut reader = Reader::from_reader(bytes);
    reader.config_mut().check_end_names = false;

    let mut entries = Vec::new();
    let mut in_toc_nav = false;
    let mut nav_depth: u32 = 0;
    let mut ol_depth: u32 = 0;
    let mut in_a = false;
    let mut a_href: Option<String> = None;
    let mut a_label = String::new();

    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if name.eq_ignore_ascii_case("nav") {
                    if in_toc_nav {
                        nav_depth += 1;
                    } else if let Some(t) = attr_value(&e, "type")
                        && t.split_whitespace()
                            .any(|tok| tok.eq_ignore_ascii_case("toc"))
                    {
                        in_toc_nav = true;
                        nav_depth = 1;
                    }
                } else if in_toc_nav {
                    if name.eq_ignore_ascii_case("ol") {
                        ol_depth += 1;
                    } else if name.eq_ignore_ascii_case("a") && ol_depth > 0 {
                        in_a = true;
                        a_href = attr_value(&e, "href");
                        a_label.clear();
                    }
                }
            }
            Ok(Event::Text(e)) => {
                if in_a {
                    a_label.push_str(e.as_ref());
                }
            }
            Ok(Event::CData(e)) => {
                if in_a {
                    a_label.push_str(e.as_ref());
                }
            }
            Ok(Event::GeneralRef(e)) => {
                if in_a {
                    if let Ok(Some(ch)) = e.resolve_char_ref() {
                        a_label.push(ch);
                    } else if let Some(resolved) = resolve_entity(e.as_ref()) {
                        a_label.push_str(resolved);
                    }
                }
            }
            Ok(Event::End(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if name.eq_ignore_ascii_case("nav") && in_toc_nav {
                    nav_depth -= 1;
                    if nav_depth == 0 {
                        break;
                    }
                } else if in_toc_nav {
                    if name.eq_ignore_ascii_case("ol") && ol_depth > 0 {
                        ol_depth -= 1;
                    } else if name.eq_ignore_ascii_case("a") && in_a {
                        in_a = false;
                        if let Some(raw_href) = a_href.take() {
                            let label = normalize_ws(&a_label);
                            let (path_part, anchor) = split_href_anchor(&raw_href);
                            let resolved = if path_part.is_empty() {
                                nav_href.to_string()
                            } else {
                                resolve_path(nav_href, path_part)
                            };
                            entries.push(TocEntry {
                                depth: ol_depth.saturating_sub(1),
                                label,
                                href: resolved,
                                anchor: anchor.map(str::to_string),
                            });
                        }
                        a_label.clear();
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(Error::Xml(e)),
            _ => {}
        }
        buf.clear();
    }

    Ok(entries)
}

struct NavPointFrame {
    depth: u32,
    label: String,
    src: Option<String>,
    emitted: bool,
}

pub fn parse_ncx(bytes: &[u8], ncx_href: &str) -> Result<Vec<TocEntry>> {
    let mut reader = Reader::from_reader(bytes);
    reader.config_mut().check_end_names = false;

    let mut entries = Vec::new();
    let mut in_nav_map = false;
    let mut in_nav_label = false;
    let mut in_text = false;
    let mut stack: Vec<NavPointFrame> = Vec::new();

    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if name.eq_ignore_ascii_case("navMap") {
                    in_nav_map = true;
                } else if in_nav_map {
                    if name.eq_ignore_ascii_case("navPoint") {
                        if let Some(parent) = stack.last_mut() {
                            emit_frame(parent, ncx_href, &mut entries);
                        }
                        let depth = stack.len() as u32;
                        stack.push(NavPointFrame {
                            depth,
                            label: String::new(),
                            src: None,
                            emitted: false,
                        });
                    } else if name.eq_ignore_ascii_case("navLabel") {
                        in_nav_label = true;
                    } else if in_nav_label && name.eq_ignore_ascii_case("text") {
                        in_text = true;
                    } else if name.eq_ignore_ascii_case("content")
                        && let Some(frame) = stack.last_mut()
                    {
                        frame.src = attr_value(&e, "src");
                    }
                }
            }
            Ok(Event::Empty(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if in_nav_map
                    && name.eq_ignore_ascii_case("content")
                    && let Some(frame) = stack.last_mut()
                {
                    frame.src = attr_value(&e, "src");
                }
            }
            Ok(Event::Text(e)) => {
                if in_text
                    && let Some(frame) = stack.last_mut()
                {
                    frame.label.push_str(e.as_ref());
                }
            }
            Ok(Event::CData(e)) => {
                if in_text
                    && let Some(frame) = stack.last_mut()
                {
                    frame.label.push_str(e.as_ref());
                }
            }
            Ok(Event::GeneralRef(e)) => {
                if in_text
                    && let Some(frame) = stack.last_mut()
                {
                    if let Ok(Some(ch)) = e.resolve_char_ref() {
                        frame.label.push(ch);
                    } else if let Some(resolved) = resolve_entity(e.as_ref()) {
                        frame.label.push_str(resolved);
                    }
                }
            }
            Ok(Event::End(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if name.eq_ignore_ascii_case("navMap") {
                    in_nav_map = false;
                } else if in_nav_map {
                    if name.eq_ignore_ascii_case("navPoint") {
                        if let Some(mut frame) = stack.pop() {
                            emit_frame(&mut frame, ncx_href, &mut entries);
                        }
                    } else if name.eq_ignore_ascii_case("navLabel") {
                        in_nav_label = false;
                    } else if name.eq_ignore_ascii_case("text") {
                        in_text = false;
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(Error::Xml(e)),
            _ => {}
        }
        buf.clear();
    }

    Ok(entries)
}

fn emit_frame(frame: &mut NavPointFrame, ncx_href: &str, entries: &mut Vec<TocEntry>) {
    if frame.emitted {
        return;
    }
    frame.emitted = true;
    let Some(raw_src) = frame.src.as_deref() else {
        return;
    };
    let (path_part, anchor) = split_href_anchor(raw_src);
    let resolved = if path_part.is_empty() {
        ncx_href.to_string()
    } else {
        resolve_path(ncx_href, path_part)
    };
    entries.push(TocEntry {
        depth: frame.depth,
        label: normalize_ws(&frame.label),
        href: resolved,
        anchor: anchor.map(str::to_string),
    });
}
