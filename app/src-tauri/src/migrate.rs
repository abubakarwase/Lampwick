use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub fn legacy_dir(new: &Path) -> Option<PathBuf> {
    Some(new.parent()?.join("com.readings.desktop"))
}

pub fn copy_legacy_data(old: &Path, new: &Path) -> io::Result<bool> {
    if new.join("library.sqlite").exists() || !old.is_dir() {
        return Ok(false);
    }
    copy_dir(old, new, true)?;
    for name in DB_FILES {
        let src = old.join(name);
        let dst = new.join(name);
        if src.is_file() && needs_copy(&src, &dst) {
            fs::copy(&src, &dst)?;
        }
    }
    Ok(true)
}

const DB_FILES: [&str; 3] = ["library.sqlite-wal", "library.sqlite-shm", "library.sqlite"];

fn copy_dir(from: &Path, to: &Path, top: bool) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let src = entry.path();
        let name = entry.file_name();
        if top && DB_FILES.iter().any(|d| name == *d) {
            continue;
        }
        let dst = to.join(&name);
        if src.is_dir() {
            copy_dir(&src, &dst, false)?;
        } else if needs_copy(&src, &dst) {
            fs::copy(&src, &dst)?;
        }
    }
    Ok(())
}

fn needs_copy(src: &Path, dst: &Path) -> bool {
    match (fs::metadata(src), fs::metadata(dst)) {
        (Ok(s), Ok(d)) => s.len() != d.len(),
        _ => true,
    }
}
