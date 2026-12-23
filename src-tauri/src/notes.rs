//! Mapping between the note tree and the filesystem.
//!
//! Every node in the tree is a note, addressed by an *id*: its path relative to
//! the workspace root, without the `.md` extension, using `/` as separator
//! (e.g. `Projects/Website`). The root itself has the id `""`.
//!
//! On disk a note is either
//!   * a leaf:   `Projects/Website.md`
//!   * a folder: `Projects/Website/` whose own document is `Projects/Website/index.md`
//!
//! A leaf turns into a folder when it gets its first child, and a folder turns
//! back into a leaf when its last child goes away.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

pub const INDEX: &str = "index.md";
const EXT: &str = "md";

#[derive(Serialize, Debug, Clone)]
pub struct Node {
    pub id: String,
    pub name: String,
    pub children: Vec<Node>,
}

pub enum Kind {
    Folder(PathBuf),
    Leaf(PathBuf),
    Missing,
}

pub type Res<T> = Result<T, String>;

fn err<E: std::fmt::Display>(ctx: &str) -> impl FnOnce(E) -> String + '_ {
    move |e| format!("{ctx}: {e}")
}

/// Split an id into validated components.
fn parts(id: &str) -> Res<Vec<&str>> {
    if id.is_empty() {
        return Ok(vec![]);
    }
    let p: Vec<&str> = id.split('/').collect();
    for c in &p {
        if c.is_empty() || *c == "." || *c == ".." || c.starts_with('.') || c.contains('\\') {
            return Err(format!("Invalid note path: {id}"));
        }
    }
    Ok(p)
}

pub fn parent_id(id: &str) -> &str {
    id.rsplit_once('/').map(|(p, _)| p).unwrap_or("")
}

pub fn base_name(id: &str) -> &str {
    id.rsplit_once('/').map(|(_, n)| n).unwrap_or(id)
}

fn join_id(parent: &str, name: &str) -> String {
    if parent.is_empty() {
        name.to_string()
    } else {
        format!("{parent}/{name}")
    }
}

pub fn validate_name(name: &str) -> Res<String> {
    let n = name.trim();
    if n.is_empty() {
        return Err("Name cannot be empty".into());
    }
    if n.contains('/') || n.contains('\\') {
        return Err("Name cannot contain slashes".into());
    }
    if n.starts_with('.') {
        return Err("Name cannot start with a dot".into());
    }
    if n.eq_ignore_ascii_case("index") {
        return Err("\"index\" is reserved for folder documents".into());
    }
    if n.contains('\0') {
        return Err("Invalid name".into());
    }
    Ok(n.to_string())
}

pub fn dir_path(root: &Path, id: &str) -> Res<PathBuf> {
    let mut p = root.to_path_buf();
    for c in parts(id)? {
        p.push(c);
    }
    Ok(p)
}

pub fn leaf_path(root: &Path, id: &str) -> Res<PathBuf> {
    let p = dir_path(root, id)?;
    let mut s = p.into_os_string();
    s.push(".");
    s.push(EXT);
    Ok(PathBuf::from(s))
}

pub fn kind(root: &Path, id: &str) -> Res<Kind> {
    let d = dir_path(root, id)?;
    if id.is_empty() || d.is_dir() {
        return Ok(Kind::Folder(d));
    }
    let l = leaf_path(root, id)?;
    if l.is_file() {
        return Ok(Kind::Leaf(l));
    }
    Ok(Kind::Missing)
}

fn exists(root: &Path, id: &str) -> Res<bool> {
    Ok(!matches!(kind(root, id)?, Kind::Missing))
}

// ---------------------------------------------------------------- listing

pub fn list(root: &Path) -> Res<Vec<Node>> {
    scan(root, "")
}

fn scan(dir: &Path, id: &str) -> Res<Vec<Node>> {
    let mut out: Vec<Node> = Vec::new();
    let mut dirs = std::collections::HashSet::new();
    let rd = fs::read_dir(dir).map_err(err("Cannot read directory"))?;
    let mut entries: Vec<_> = rd.filter_map(|e| e.ok()).collect();
    entries.sort_by_key(|e| e.file_name());
    for e in &entries {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let path = e.path();
        if path.is_dir() {
            let cid = join_id(id, &name);
            dirs.insert(name.clone());
            out.push(Node { children: scan(&path, &cid)?, id: cid, name });
        }
    }
    for e in &entries {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let path = e.path();
        if !path.is_file() || path.extension().and_then(|x| x.to_str()) != Some(EXT) {
            continue;
        }
        if name == INDEX && !id.is_empty() {
            continue; // the folder's own document
        }
        let stem = name[..name.len() - EXT.len() - 1].to_string();
        if stem.is_empty() || dirs.contains(&stem) {
            continue; // `X.md` next to `X/` - the folder wins
        }
        out.push(Node { id: join_id(id, &stem), name: stem, children: vec![] });
    }
    out.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(out)
}

// ---------------------------------------------------------------- content

pub fn read(root: &Path, id: &str) -> Res<String> {
    let path = match kind(root, id)? {
        Kind::Folder(d) => d.join(INDEX),
        Kind::Leaf(l) => l,
        Kind::Missing => return Err(format!("Note not found: {id}")),
    };
    match fs::read(&path) {
        Ok(b) => Ok(String::from_utf8_lossy(&b).into_owned()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("Cannot read note: {e}")),
    }
}

#[derive(Serialize, Debug)]
pub struct NoteText {
    pub id: String,
    pub text: String,
}

/// Every note in the tree with its text, for full-text search.
/// Notes that cannot be read (e.g. removed meanwhile) are skipped.
pub fn read_all(root: &Path) -> Res<Vec<NoteText>> {
    fn walk(root: &Path, nodes: &[Node], out: &mut Vec<NoteText>) {
        for n in nodes {
            if let Ok(text) = read(root, &n.id) {
                out.push(NoteText { id: n.id.clone(), text });
            }
            walk(root, &n.children, out);
        }
    }
    let mut out = Vec::new();
    walk(root, &list(root)?, &mut out);
    Ok(out)
}

pub fn write(root: &Path, id: &str, content: &str) -> Res<()> {
    let path = match kind(root, id)? {
        Kind::Folder(d) => d.join(INDEX),
        Kind::Leaf(l) => l,
        Kind::Missing => {
            // Deleted or moved outside the app while being edited: recreate it.
            if id.is_empty() {
                return Err("Invalid note".into());
            }
            ensure_folder(root, parent_id(id))?;
            leaf_path(root, id)?
        }
    };
    atomic_write(&path, content.as_bytes())
}

fn atomic_write(path: &Path, data: &[u8]) -> Res<()> {
    let dir = path.parent().ok_or("Invalid path")?;
    let fname = path.file_name().ok_or("Invalid path")?.to_string_lossy();
    let tmp = dir.join(format!(".{fname}.tmp"));
    fs::write(&tmp, data).map_err(err("Cannot write note"))?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Cannot write note: {e}")
    })
}

// ---------------------------------------------------------------- structure

/// Make sure the note `id` is a folder, converting a leaf if needed.
fn ensure_folder(root: &Path, id: &str) -> Res<PathBuf> {
    match kind(root, id)? {
        Kind::Folder(d) => Ok(d),
        Kind::Leaf(l) => {
            let d = dir_path(root, id)?;
            fs::create_dir(&d).map_err(err("Cannot create folder"))?;
            if let Err(e) = fs::rename(&l, d.join(INDEX)) {
                let _ = fs::remove_dir(&d);
                return Err(format!("Cannot convert note to folder: {e}"));
            }
            Ok(d)
        }
        Kind::Missing => Err(format!("Parent note not found: {id}")),
    }
}

/// If folder `id` has no entries besides its index.md, turn it back into a leaf.
pub fn collapse(root: &Path, id: &str) -> Res<()> {
    if id.is_empty() {
        return Ok(());
    }
    let Kind::Folder(d) = kind(root, id)? else { return Ok(()) };
    let rd = fs::read_dir(&d).map_err(err("Cannot read directory"))?;
    for e in rd.flatten() {
        if e.file_name() != INDEX {
            return Ok(()); // still has children (or other files we must not lose)
        }
    }
    let leaf = leaf_path(root, id)?;
    if leaf.exists() {
        return Ok(());
    }
    let index = d.join(INDEX);
    if index.is_file() {
        fs::rename(&index, &leaf).map_err(err("Cannot convert folder to note"))?;
    } else {
        fs::write(&leaf, b"").map_err(err("Cannot convert folder to note"))?;
    }
    fs::remove_dir(&d).map_err(err("Cannot remove folder"))?;
    Ok(())
}

pub fn create(root: &Path, parent: &str, name: &str) -> Res<String> {
    let name = validate_name(name)?;
    let id = join_id(parent, &name);
    parts(&id)?;
    if exists(root, &id)? {
        return Err(format!("\"{name}\" already exists here"));
    }
    ensure_folder(root, parent)?;
    let path = leaf_path(root, &id)?;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(err("Cannot create note"))?;
    Ok(id)
}

fn relocate(root: &Path, id: &str, new_id: &str) -> Res<()> {
    if id == new_id {
        return Ok(());
    }
    // Allow case-only renames on case-insensitive filesystems.
    let same_ignoring_case = id.to_lowercase() == new_id.to_lowercase();
    if !same_ignoring_case && exists(root, new_id)? {
        return Err(format!("\"{}\" already exists there", base_name(new_id)));
    }
    let (from, to) = match kind(root, id)? {
        Kind::Folder(d) => (d, dir_path(root, new_id)?),
        Kind::Leaf(l) => (l, leaf_path(root, new_id)?),
        Kind::Missing => return Err(format!("Note not found: {id}")),
    };
    fs::rename(&from, &to).map_err(err("Cannot move note"))
}

pub fn rename(root: &Path, id: &str, new_name: &str) -> Res<String> {
    if id.is_empty() {
        return Err("Cannot rename the root".into());
    }
    let name = validate_name(new_name)?;
    let new_id = join_id(parent_id(id), &name);
    relocate(root, id, &new_id)?;
    Ok(new_id)
}

pub fn move_to(root: &Path, id: &str, new_parent: &str) -> Res<String> {
    if id.is_empty() {
        return Err("Cannot move the root".into());
    }
    if new_parent == id || new_parent.starts_with(&format!("{id}/")) {
        return Err("Cannot move a note into itself".into());
    }
    let old_parent = parent_id(id).to_string();
    if old_parent == new_parent {
        return Ok(id.to_string());
    }
    let new_id = join_id(new_parent, base_name(id));
    if exists(root, &new_id)? {
        return Err(format!("\"{}\" already exists there", base_name(id)));
    }
    let converted = matches!(kind(root, new_parent)?, Kind::Leaf(_));
    ensure_folder(root, new_parent)?;
    if let Err(e) = relocate(root, id, &new_id) {
        if converted {
            let _ = collapse(root, new_parent);
        }
        return Err(e);
    }
    collapse(root, &old_parent)?;
    Ok(new_id)
}

// ---------------------------------------------------------------- attachments

const IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"];

/// The directory relative image links of note `id` resolve against.
pub fn note_dir(root: &Path, id: &str) -> Res<PathBuf> {
    match kind(root, id)? {
        Kind::Folder(d) => Ok(d),
        Kind::Leaf(_) => dir_path(root, parent_id(id)),
        Kind::Missing => Err(format!("Note not found: {id}")),
    }
}

/// Make a file name safe and readable: letters (any script), digits, `-`, `_`;
/// everything else becomes `-`. Returns (stem, lowercase extension).
fn sanitize_file_name(name: &str) -> (String, String) {
    let name = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, e.to_lowercase()),
        _ => (name, String::new()),
    };
    let mut out = String::new();
    for c in stem.chars() {
        if c.is_alphanumeric() || c == '-' || c == '_' {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let out = out.trim_matches('-').chars().take(80).collect::<String>();
    (if out.is_empty() { "image".into() } else { out }, ext)
}

/// Store an image next to note `id`, turning the note into a folder if needed.
/// Returns the file name to link to (relative to the note's folder).
pub fn save_attachment(root: &Path, id: &str, name: &str, data: &[u8]) -> Res<String> {
    if id.is_empty() {
        return Err("No note selected".into());
    }
    let (stem, ext) = sanitize_file_name(name);
    if !IMAGE_EXTS.contains(&ext.as_str()) {
        return Err(format!("Not a supported image type: {name}"));
    }
    let dir = ensure_folder(root, id)?;
    for i in 0..1000 {
        let file = if i == 0 { format!("{stem}.{ext}") } else { format!("{stem}-{i}.{ext}") };
        let path = dir.join(&file);
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                use std::io::Write;
                if let Err(e) = f.write_all(data) {
                    let _ = fs::remove_file(&path);
                    return Err(format!("Cannot save image: {e}"));
                }
                return Ok(file);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Cannot save image: {e}")),
        }
    }
    Err("Cannot find a free file name for the image".into())
}

pub fn delete(root: &Path, id: &str) -> Res<()> {
    if id.is_empty() {
        return Err("Cannot delete the root".into());
    }
    let path = match kind(root, id)? {
        Kind::Folder(d) => d,
        Kind::Leaf(l) => l,
        Kind::Missing => return Err(format!("Note not found: {id}")),
    };
    trash::delete(&path).map_err(err("Cannot move to trash"))?;
    collapse(root, parent_id(id))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "notes-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn ids(nodes: &[Node]) -> Vec<String> {
        let mut v = vec![];
        for n in nodes {
            v.push(n.id.clone());
            v.extend(ids(&n.children));
        }
        v
    }

    #[test]
    fn leaf_folder_roundtrip() {
        let r = tmp();
        let a = create(&r, "", "A").unwrap();
        write(&r, &a, "hello").unwrap();
        assert!(r.join("A.md").is_file());

        let b = create(&r, &a, "B").unwrap();
        assert_eq!(b, "A/B");
        assert!(r.join("A/index.md").is_file());
        assert!(!r.join("A.md").exists());
        assert_eq!(read(&r, "A").unwrap(), "hello");
        assert_eq!(ids(&list(&r).unwrap()), vec!["A", "A/B"]);

        // move B to root -> A collapses back to A.md
        let nb = move_to(&r, &b, "").unwrap();
        assert_eq!(nb, "B");
        assert!(r.join("A.md").is_file());
        assert!(!r.join("A").exists());
        assert_eq!(read(&r, "A").unwrap(), "hello");

        // move A under B, rename B -> C
        move_to(&r, "A", "B").unwrap();
        assert!(r.join("B/A.md").is_file());
        let c = rename(&r, "B", "C").unwrap();
        assert_eq!(c, "C");
        assert_eq!(ids(&list(&r).unwrap()), vec!["C", "C/A"]);
        assert!(move_to(&r, "C", "C/A").is_err());
        assert!(create(&r, "C", "A").is_err());
        assert!(create(&r, "C", "index").is_err());
        assert!(read(&r, "../x").is_err());

        // folder without index: reads empty, created on write
        fs::create_dir(r.join("D")).unwrap();
        assert_eq!(read(&r, "D").unwrap(), "");
        assert!(!r.join("D/index.md").exists());
        write(&r, "D", "x").unwrap();
        assert!(r.join("D/index.md").is_file());

        fs::remove_dir_all(&r).unwrap();
    }

    #[test]
    fn attachments() {
        let r = tmp();
        let a = create(&r, "", "A").unwrap();
        write(&r, &a, "text").unwrap();
        assert_eq!(note_dir(&r, "A").unwrap(), r);

        // first image turns the leaf into a folder
        let f = save_attachment(&r, "A", "My Screen shot (1).PNG", b"x").unwrap();
        assert_eq!(f, "My-Screen-shot-1.png");
        assert!(r.join("A/index.md").is_file());
        assert!(r.join("A").join(&f).is_file());
        assert_eq!(note_dir(&r, "A").unwrap(), r.join("A"));
        assert_eq!(read(&r, "A").unwrap(), "text");

        // name collisions get a suffix; unicode letters are kept
        assert_eq!(save_attachment(&r, "A", "My Screen shot (1).png", b"y").unwrap(), "My-Screen-shot-1-1.png");
        assert_eq!(save_attachment(&r, "A", "../../žluťoučký.jpg", b"z").unwrap(), "žluťoučký.jpg");
        assert!(save_attachment(&r, "A", "evil.md", b"z").is_err());
        assert!(save_attachment(&r, "A", "noext", b"z").is_err());

        // images keep the folder: moving the only child note away must not collapse it
        let b = create(&r, "A", "B").unwrap();
        move_to(&r, &b, "").unwrap();
        assert!(r.join("A/index.md").is_file());
        assert_eq!(ids(&list(&r).unwrap()), vec!["A", "B"]);

        fs::remove_dir_all(&r).unwrap();
    }

    #[test]
    fn read_all_notes() {
        let r = tmp();
        let a = create(&r, "", "A").unwrap();
        write(&r, &a, "alpha").unwrap();
        let b = create(&r, &a, "B").unwrap();
        write(&r, &b, "beta").unwrap();
        create(&r, "", "C").unwrap(); // empty
        let all: Vec<(String, String)> = read_all(&r).unwrap().into_iter().map(|n| (n.id, n.text)).collect();
        assert_eq!(
            all,
            vec![
                ("A".into(), "alpha".into()),
                ("A/B".into(), "beta".into()),
                ("C".into(), "".into())
            ]
        );
        fs::remove_dir_all(&r).unwrap();
    }
}
