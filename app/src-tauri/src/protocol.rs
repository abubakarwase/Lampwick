use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone)]
pub struct Served {
    pub status: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
}

fn not_found() -> Served {
    Served {
        status: 404,
        content_type: "text/plain; charset=utf-8",
        body: b"Not Found".to_vec(),
    }
}

pub fn serve(data_dir: &Path, uri_path: &str) -> Served {
    let books_root = data_dir.join("books");
    let Ok(canonical_books_root) = fs::canonicalize(&books_root) else {
        return not_found();
    };
    serve_from_books_root(&canonical_books_root, uri_path)
}

pub fn serve_from_books_root(canonical_books_root: &Path, uri_path: &str) -> Served {
    let path_only = uri_path.split(['?', '#']).next().unwrap_or("");
    let trimmed = path_only.strip_prefix('/').unwrap_or(path_only);

    let Some((id_str, rel_raw)) = trimmed.split_once('/') else {
        return not_found();
    };

    if id_str.is_empty() || !id_str.bytes().all(|b| b.is_ascii_digit()) {
        return not_found();
    }
    let Ok(book_id) = id_str.parse::<i64>() else {
        return not_found();
    };
    if book_id <= 0 {
        return not_found();
    }

    let Some(rel_decoded) = percent_decode(rel_raw) else {
        return not_found();
    };
    if rel_decoded.is_empty() || rel_decoded.contains('\0') {
        return not_found();
    }

    let book_root = canonical_books_root.join(book_id.to_string());

    let mut candidate = PathBuf::from(&book_root);
    let mut has_segment = false;
    for comp in Path::new(&rel_decoded).components() {
        match comp {
            Component::Normal(seg) => {
                candidate.push(seg);
                has_segment = true;
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return not_found();
            }
        }
    }
    if !has_segment {
        return not_found();
    }

    let Ok(canonical_file) = fs::canonicalize(&candidate) else {
        return not_found();
    };
    if !canonical_file.starts_with(&book_root) || !canonical_file.is_file() {
        return not_found();
    }

    let Ok(body) = fs::read(&canonical_file) else {
        return not_found();
    };

    let content_type = content_type_for(&canonical_file);
    Served {
        status: 200,
        content_type,
        body,
    }
}

fn content_type_for(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase());
    match ext.as_deref() {
        Some("html" | "htm" | "xhtml") => "text/html; charset=utf-8",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = hex_val(bytes[i + 1])?;
            let lo = hex_val(bytes[i + 2])?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}
