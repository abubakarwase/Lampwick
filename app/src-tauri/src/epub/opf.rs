use std::collections::HashMap;

use quick_xml::Reader;
use quick_xml::events::{BytesStart, Event};

use crate::epub::{local_name, resolve_path};
use crate::error::{Error, Result};

#[derive(Debug, Clone)]
pub struct ManifestItem {
    pub id: String,
    pub href: String,
    pub media_type: String,
    pub properties: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct SpineItem {
    pub idref: String,
    pub href: String,
    pub linear: bool,
}

#[derive(Debug, Clone)]
pub struct OpfData {
    pub title: String,
    pub author: Option<String>,
    pub publisher: Option<String>,
    pub version: Option<String>,
    pub manifest: HashMap<String, ManifestItem>,
    pub spine: Vec<SpineItem>,
    pub spine_toc_id: Option<String>,
    pub meta_cover_id: Option<String>,
}

enum MetaField {
    Title,
    Creator { include: bool },
    Publisher,
}

pub fn parse_opf(bytes: &[u8], opf_path: &str) -> Result<OpfData> {
    let mut reader = Reader::from_reader(bytes);
    reader.config_mut().trim_text(false);

    let mut title: Option<String> = None;
    let mut creators: Vec<String> = Vec::new();
    let mut publisher: Option<String> = None;
    let mut version: Option<String> = None;
    let mut manifest: HashMap<String, ManifestItem> = HashMap::new();
    let mut raw_spine: Vec<(String, bool)> = Vec::new();
    let mut spine_toc_id: Option<String> = None;
    let mut meta_cover_id: Option<String> = None;

    let mut in_metadata = false;
    let mut in_manifest = false;
    let mut in_spine = false;
    let mut current_field: Option<MetaField> = None;
    let mut text_buf = String::new();

    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if name.eq_ignore_ascii_case("package") {
                    if let Some(v) = attr_value(&e, "version") {
                        version = Some(v);
                    }
                } else if name.eq_ignore_ascii_case("metadata") {
                    in_metadata = true;
                } else if name.eq_ignore_ascii_case("manifest") {
                    in_manifest = true;
                } else if name.eq_ignore_ascii_case("spine") {
                    in_spine = true;
                    if let Some(toc) = attr_value(&e, "toc") {
                        spine_toc_id = Some(toc);
                    }
                } else if in_metadata {
                    if name.eq_ignore_ascii_case("title") {
                        current_field = Some(MetaField::Title);
                        text_buf.clear();
                    } else if name.eq_ignore_ascii_case("creator") {
                        let role = attr_value(&e, "role");
                        let include = match role.as_deref().map(str::trim) {
                            None | Some("") => true,
                            Some(r) => r.eq_ignore_ascii_case("aut"),
                        };
                        current_field = Some(MetaField::Creator { include });
                        text_buf.clear();
                    } else if name.eq_ignore_ascii_case("publisher") {
                        current_field = Some(MetaField::Publisher);
                        text_buf.clear();
                    } else if name.eq_ignore_ascii_case("meta") {
                        check_meta_cover(&e, &mut meta_cover_id);
                    }
                } else if in_manifest && name.eq_ignore_ascii_case("item") {
                    insert_manifest_item(&e, opf_path, &mut manifest);
                } else if in_spine && name.eq_ignore_ascii_case("itemref") {
                    push_spine_item(&e, &mut raw_spine);
                }
            }
            Ok(Event::Empty(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if in_metadata && name.eq_ignore_ascii_case("meta") {
                    check_meta_cover(&e, &mut meta_cover_id);
                } else if in_manifest && name.eq_ignore_ascii_case("item") {
                    insert_manifest_item(&e, opf_path, &mut manifest);
                } else if in_spine && name.eq_ignore_ascii_case("itemref") {
                    push_spine_item(&e, &mut raw_spine);
                }
            }
            Ok(Event::Text(e)) => {
                if current_field.is_some() {
                    text_buf.push_str(e.as_ref());
                }
            }
            Ok(Event::CData(e)) => {
                if current_field.is_some() {
                    text_buf.push_str(e.as_ref());
                }
            }
            Ok(Event::GeneralRef(e)) => {
                if current_field.is_some() {
                    if let Ok(Some(ch)) = e.resolve_char_ref() {
                        text_buf.push(ch);
                    } else {
                        let name = e.as_ref();
                        if let Some(resolved) = resolve_entity(name) {
                            text_buf.push_str(resolved);
                        } else {
                            text_buf.push('&');
                            text_buf.push_str(name);
                            text_buf.push(';');
                        }
                    }
                }
            }
            Ok(Event::End(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if name.eq_ignore_ascii_case("metadata") {
                    in_metadata = false;
                } else if name.eq_ignore_ascii_case("manifest") {
                    in_manifest = false;
                } else if name.eq_ignore_ascii_case("spine") {
                    in_spine = false;
                } else if let Some(field) = current_field.take() {
                    let val = normalize_ws(&text_buf);
                    if !val.is_empty() {
                        match field {
                            MetaField::Title => {
                                if title.is_none() {
                                    title = Some(val);
                                }
                            }
                            MetaField::Creator { include } => {
                                if include {
                                    creators.push(val);
                                }
                            }
                            MetaField::Publisher => {
                                if publisher.is_none() {
                                    publisher = Some(val);
                                }
                            }
                        }
                    }
                    text_buf.clear();
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(Error::Xml(e)),
            _ => {}
        }
        buf.clear();
    }

    let spine = raw_spine
        .into_iter()
        .filter_map(|(idref, linear)| {
            manifest.get(&idref).map(|item| SpineItem {
                idref,
                href: item.href.clone(),
                linear,
            })
        })
        .collect();

    let author = if creators.is_empty() {
        None
    } else {
        Some(creators.join(", "))
    };

    Ok(OpfData {
        title: title.unwrap_or_default(),
        author,
        publisher,
        version,
        manifest,
        spine,
        spine_toc_id,
        meta_cover_id,
    })
}

fn check_meta_cover(e: &BytesStart<'_>, meta_cover_id: &mut Option<String>) {
    if meta_cover_id.is_some() {
        return;
    }
    if let Some(name) = attr_value(e, "name")
        && name.eq_ignore_ascii_case("cover")
        && let Some(content) = attr_value(e, "content")
        && !content.is_empty()
    {
        *meta_cover_id = Some(content);
    }
}

fn insert_manifest_item(
    e: &BytesStart<'_>,
    opf_path: &str,
    manifest: &mut HashMap<String, ManifestItem>,
) {
    let Some(id) = attr_value(e, "id") else {
        return;
    };
    let Some(href_raw) = attr_value(e, "href") else {
        return;
    };
    let media_type = attr_value(e, "media-type").unwrap_or_default();
    let properties = attr_value(e, "properties")
        .map(|p| p.split_whitespace().map(str::to_string).collect())
        .unwrap_or_default();
    let href = resolve_path(opf_path, &href_raw);
    manifest.insert(
        id.clone(),
        ManifestItem {
            id,
            href,
            media_type,
            properties,
        },
    );
}

fn push_spine_item(e: &BytesStart<'_>, raw_spine: &mut Vec<(String, bool)>) {
    let Some(idref) = attr_value(e, "idref") else {
        return;
    };
    let linear = attr_value(e, "linear")
        .map(|v| !v.eq_ignore_ascii_case("no"))
        .unwrap_or(true);
    raw_spine.push((idref, linear));
}

pub(crate) fn attr_value(e: &BytesStart<'_>, target_local: &str) -> Option<String> {
    for attr in e.attributes().flatten() {
        if local_name(attr.key.as_ref()).eq_ignore_ascii_case(target_local) {
            let raw = attr.value.as_ref();
            let val = quick_xml::escape::unescape_with(raw, resolve_entity)
                .map(|c| c.into_owned())
                .unwrap_or_else(|_| raw.to_string());
            return Some(val);
        }
    }
    None
}

pub(crate) fn resolve_entity(name: &str) -> Option<&'static str> {
    quick_xml::escape::resolve_xml_entity(name)
        .or_else(|| quick_xml::escape::resolve_html5_entity(name))
}

pub(crate) fn normalize_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}
