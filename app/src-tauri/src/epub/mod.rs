pub mod opf;
pub mod toc;

use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::Path;

use quick_xml::Reader;
use quick_xml::events::Event;
use zip::ZipArchive;

use crate::error::{Error, Result};

pub use opf::{ManifestItem, OpfData, SpineItem};
pub use toc::TocEntry;

#[derive(Debug, Clone)]
pub struct Package {
    pub title: String,
    pub author: Option<String>,
    pub publisher: Option<String>,
    pub version: Option<String>,
    pub opf_path: String,
    pub manifest: HashMap<String, ManifestItem>,
    pub spine: Vec<SpineItem>,
    pub cover_href: Option<String>,
    pub toc: Vec<TocEntry>,
}

pub struct Epub {
    archive: ZipArchive<File>,
    pub package: Package,
}

impl Epub {
    pub fn open(path: &Path) -> Result<Self> {
        let file = File::open(path)?;
        let mut archive = ZipArchive::new(file)?;

        let container_bytes = read_zip_entry(&mut archive, "META-INF/container.xml")?;
        let opf_path = parse_container(&container_bytes)?;
        let opf_bytes = read_zip_entry(&mut archive, &opf_path)?;
        let opf_data = opf::parse_opf(&opf_bytes, &opf_path)?;

        let cover_href = resolve_cover(&mut archive, &opf_data);
        let toc = parse_toc(&mut archive, &opf_data)?;

        let package = Package {
            title: opf_data.title,
            author: opf_data.author,
            publisher: opf_data.publisher,
            version: opf_data.version,
            opf_path,
            manifest: opf_data.manifest,
            spine: opf_data.spine,
            cover_href,
            toc,
        };

        Ok(Self { archive, package })
    }

    pub fn read_entry(&mut self, path: &str) -> Result<Vec<u8>> {
        read_zip_entry(&mut self.archive, path)
    }
}

fn read_zip_entry(archive: &mut ZipArchive<File>, path: &str) -> Result<Vec<u8>> {
    let normalized = path.trim_start_matches('/');
    let mut entry = archive
        .by_name(normalized)
        .map_err(|e| match e {
            zip::result::ZipError::FileNotFound => Error::MissingEntry(normalized.to_string()),
            other => Error::Zip(other),
        })?;
    let mut buf = Vec::with_capacity(entry.size().min(16 * 1024 * 1024) as usize);
    entry.read_to_end(&mut buf)?;
    Ok(buf)
}

fn parse_container(bytes: &[u8]) -> Result<String> {
    let mut reader = Reader::from_reader(bytes);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e) | Event::Empty(e)) => {
                if local_name(e.name().as_ref()).eq_ignore_ascii_case("rootfile") {
                    for attr in e.attributes().flatten() {
                        if local_name(attr.key.as_ref()).eq_ignore_ascii_case("full-path") {
                            let val = attr.value.as_ref();
                            if !val.is_empty() {
                                return Ok(percent_decode(val));
                            }
                        }
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(Error::Xml(e)),
            _ => {}
        }
        buf.clear();
    }
    Err(Error::InvalidEpub(
        "META-INF/container.xml missing rootfile@full-path".into(),
    ))
}

fn resolve_cover(archive: &mut ZipArchive<File>, opf: &OpfData) -> Option<String> {
    if let Some(item) = opf
        .manifest
        .values()
        .find(|item| item.properties.iter().any(|p| p == "cover-image"))
    {
        return Some(item.href.clone());
    }

    if let Some(cover_id) = &opf.meta_cover_id {
        if let Some(item) = opf.manifest.get(cover_id) {
            return Some(item.href.clone());
        }
        if let Some(item) = opf
            .manifest
            .values()
            .find(|item| item.href.eq_ignore_ascii_case(cover_id))
        {
            return Some(item.href.clone());
        }
    }

    if let Some(item) = opf.manifest.values().find(|item| {
        item.media_type.starts_with("image/")
            && (item.id.to_ascii_lowercase().contains("cover")
                || item.href.to_ascii_lowercase().contains("cover"))
    }) {
        return Some(item.href.clone());
    }

    if let Some(first_spine) = opf.spine.first()
        && let Ok(bytes) = read_zip_entry(archive, &first_spine.href)
        && let Some(src) = find_first_img_src(&bytes)
    {
        return Some(resolve_path(&first_spine.href, &src));
    }

    None
}

fn find_first_img_src(bytes: &[u8]) -> Option<String> {
    let mut reader = Reader::from_reader(bytes);
    reader.config_mut().check_end_names = false;
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e) | Event::Empty(e)) => {
                let qname = e.name();
                let name = local_name(qname.as_ref());
                if name.eq_ignore_ascii_case("img") {
                    for attr in e.attributes().flatten() {
                        if local_name(attr.key.as_ref()).eq_ignore_ascii_case("src") {
                            let val = attr.value.as_ref();
                            if !val.is_empty() {
                                return Some(val.to_string());
                            }
                        }
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    None
}

fn parse_toc(archive: &mut ZipArchive<File>, opf: &OpfData) -> Result<Vec<TocEntry>> {
    if let Some(nav_item) = opf
        .manifest
        .values()
        .find(|item| item.properties.iter().any(|p| p == "nav"))
        && let Ok(bytes) = read_zip_entry(archive, &nav_item.href)
    {
        let entries = toc::parse_nav(&bytes, &nav_item.href)?;
        if !entries.is_empty() {
            return Ok(entries);
        }
    }

    let ncx_href = opf
        .spine_toc_id
        .as_deref()
        .and_then(|id| opf.manifest.get(id))
        .map(|item| item.href.as_str())
        .or_else(|| {
            opf.manifest
                .values()
                .find(|item| item.media_type == "application/x-dtbncx+xml")
                .map(|item| item.href.as_str())
        });

    if let Some(href) = ncx_href
        && let Ok(bytes) = read_zip_entry(archive, href)
    {
        return toc::parse_ncx(&bytes, href);
    }

    Ok(Vec::new())
}

pub(crate) fn local_name(name: &str) -> &str {
    match name.rsplit_once(':') {
        Some((_, local)) => local,
        None => name,
    }
}

pub fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

pub fn resolve_path(base_file: &str, rel: &str) -> String {
    let decoded = percent_decode(rel);
    let combined = if let Some(stripped) = decoded.strip_prefix('/') {
        stripped.to_string()
    } else if let Some(slash) = base_file.rfind('/') {
        format!("{}/{}", &base_file[..slash], decoded)
    } else {
        decoded
    };

    let mut stack: Vec<&str> = Vec::new();
    for part in combined.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                stack.pop();
            }
            seg => stack.push(seg),
        }
    }
    stack.join("/")
}

pub fn split_href_anchor(raw: &str) -> (&str, Option<&str>) {
    match raw.split_once('#') {
        Some((path, anchor)) => {
            if anchor.is_empty() {
                (path, None)
            } else {
                (path, Some(anchor))
            }
        }
        None => (raw, None),
    }
}
