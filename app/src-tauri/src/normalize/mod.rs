pub mod rules;

use quick_xml::Reader;
use quick_xml::events::{BytesStart, Event};

use crate::epub::opf::{normalize_ws, resolve_entity};
use crate::epub::{resolve_path, split_href_anchor};
use crate::normalize::rules::{Action, get_attr, match_rule};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Heading {
    pub level: u8,
    pub text: String,
    pub anchor: String,
    pub block: usize,
    pub words_before: u32,
}

#[derive(Debug, Clone)]
pub struct Chapter {
    pub html: String,
    pub title: Option<String>,
    pub words: u32,
    pub blocks: Vec<String>,
    pub headings: Vec<Heading>,
}

#[derive(Debug, Clone)]
enum Node {
    Elem {
        tag: String,
        attrs: Vec<(String, String)>,
        children: Vec<Node>,
    },
    Text(String),
}

const KEPT_INPUT_ATTRS: &[&str] = &[
    "class",
    "id",
    "href",
    "src",
    "alt",
    "epub:type",
    "data-type",
    "colspan",
    "rowspan",
];

const ALLOWED_OUTPUT_ATTRS: &[&str] = &[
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

const BLOCK_ID_TAGS: &[&str] = &[
    "p",
    "h1",
    "h2",
    "h3",
    "pre",
    "li",
    "figure",
    "table",
    "blockquote",
];

const VOID_TAGS: &[&str] = &["img", "br", "hr"];

pub fn normalize_chapter(bytes: &[u8], href: &str, book_id: i64, spine_idx: usize) -> Chapter {
    let raw_nodes = parse_body_nodes(bytes);

    let mut note_title_seen = false;
    let mut nodes = Vec::new();
    for node in raw_nodes {
        nodes.extend(apply_rules(node, false, false, &mut note_title_seen));
    }

    group_figures(&mut nodes, false);
    normalize_chapter_labels(&mut nodes);
    if !has_tag(&nodes, "h1") {
        promote_first_h2(&mut nodes);
    }
    wrap_bare_text(&mut nodes);
    nodes = remove_empty(nodes);
    rewrite_links_and_images(&mut nodes, href, book_id);
    let mut state = WalkState::default();
    assign_blocks_and_collect(&mut nodes, &mut state);

    let mut html = String::with_capacity(bytes.len().min(65536));
    html.push_str("<article class=\"rd-chapter\" data-chapter=\"");
    html.push_str(&spine_idx.to_string());
    html.push_str("\">");
    for node in &nodes {
        serialize_node(node, &mut html);
    }
    html.push_str("</article>");

    Chapter {
        html,
        title: state.title,
        words: state.words,
        blocks: state.blocks,
        headings: state.headings,
    }
}

fn parse_body_nodes(bytes: &[u8]) -> Vec<Node> {
    if let Ok(root) = parse_xml(bytes, true) {
        return extract_body(root);
    }
    if let Ok(root) = parse_xml(bytes, false) {
        return extract_body(root);
    }
    fallback_plain_paragraphs(bytes)
}

struct OpenElem {
    tag: String,
    attrs: Vec<(String, String)>,
    children: Vec<Node>,
}

fn parse_xml(bytes: &[u8], check_end_names: bool) -> Result<Vec<Node>, quick_xml::Error> {
    let mut reader = Reader::from_reader(bytes);
    reader.config_mut().check_end_names = check_end_names;
    reader.config_mut().trim_text(false);

    let mut stack: Vec<OpenElem> = Vec::new();
    let mut root: Vec<Node> = Vec::new();
    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf)? {
            Event::Start(e) => {
                let tag = decode_tag_name(e.name().as_ref());
                let attrs = extract_attrs(&e);
                if VOID_TAGS.contains(&tag.as_str()) {
                    push_node(
                        &mut stack,
                        &mut root,
                        Node::Elem {
                            tag,
                            attrs,
                            children: Vec::new(),
                        },
                    );
                } else {
                    stack.push(OpenElem {
                        tag,
                        attrs,
                        children: Vec::new(),
                    });
                }
            }
            Event::Empty(e) => {
                let tag = decode_tag_name(e.name().as_ref());
                let attrs = extract_attrs(&e);
                push_node(
                    &mut stack,
                    &mut root,
                    Node::Elem {
                        tag,
                        attrs,
                        children: Vec::new(),
                    },
                );
            }
            Event::End(e) => {
                let end_tag = decode_tag_name(e.name().as_ref());
                if VOID_TAGS.contains(&end_tag.as_str()) {
                } else if let Some(pos) = stack.iter().rposition(|el| el.tag == end_tag) {
                    while stack.len() > pos {
                        if let Some(el) = stack.pop() {
                            push_node(
                                &mut stack,
                                &mut root,
                                Node::Elem {
                                    tag: el.tag,
                                    attrs: el.attrs,
                                    children: el.children,
                                },
                            );
                        }
                    }
                } else if !check_end_names {
                }
            }
            Event::Text(e) => {
                push_text(&mut stack, &mut root, e.as_ref());
            }
            Event::CData(e) => {
                push_text(&mut stack, &mut root, e.as_ref());
            }
            Event::GeneralRef(e) => {
                if let Ok(Some(ch)) = e.resolve_char_ref() {
                    let mut s = [0u8; 4];
                    push_text(&mut stack, &mut root, ch.encode_utf8(&mut s));
                } else {
                    let name = e.as_ref();
                    if let Some(resolved) = resolve_entity(name) {
                        push_text(&mut stack, &mut root, resolved);
                    } else {
                        let raw = format!("&{name};");
                        push_text(&mut stack, &mut root, &raw);
                    }
                }
            }
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }

    while let Some(el) = stack.pop() {
        push_node(
            &mut stack,
            &mut root,
            Node::Elem {
                tag: el.tag,
                attrs: el.attrs,
                children: el.children,
            },
        );
    }

    Ok(root)
}

fn push_node(stack: &mut [OpenElem], root: &mut Vec<Node>, node: Node) {
    if let Some(el) = stack.last_mut() {
        el.children.push(node);
    } else {
        root.push(node);
    }
}

fn push_text(stack: &mut [OpenElem], root: &mut Vec<Node>, text: &str) {
    if text.is_empty() {
        return;
    }
    let target = match stack.last_mut() {
        Some(el) => &mut el.children,
        None => root,
    };
    if let Some(Node::Text(existing)) = target.last_mut() {
        existing.push_str(text);
    } else {
        target.push(Node::Text(text.to_string()));
    }
}

fn decode_tag_name(raw: &str) -> String {
    let local = match raw.rsplit_once(':') {
        Some((_, l)) => l,
        None => raw,
    };
    local.to_ascii_lowercase()
}

fn extract_attrs(e: &BytesStart<'_>) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for attr in e.attributes().flatten() {
        let key_raw = attr.key.as_ref().to_ascii_lowercase();
        let key = if KEPT_INPUT_ATTRS.contains(&key_raw.as_str()) {
            key_raw
        } else {
            continue;
        };
        let raw_val = attr.value.as_ref();
        let val = quick_xml::escape::unescape_with(raw_val, resolve_entity)
            .map(|c| c.into_owned())
            .unwrap_or_else(|_| raw_val.to_string());
        out.push((key, val));
    }
    out
}

fn extract_body(nodes: Vec<Node>) -> Vec<Node> {
    if let Some(body) = find_body(&nodes) {
        return body;
    }
    nodes
}

fn find_body(nodes: &[Node]) -> Option<Vec<Node>> {
    for node in nodes {
        if let Node::Elem { tag, children, .. } = node {
            if tag == "body" {
                return Some(children.clone());
            }
            if let Some(found) = find_body(children) {
                return Some(found);
            }
        }
    }
    None
}

fn fallback_plain_paragraphs(bytes: &[u8]) -> Vec<Node> {
    let text = String::from_utf8_lossy(bytes);
    let mut stripped = String::with_capacity(text.len());
    let mut in_tag = false;
    for ch in text.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                stripped.push('\n');
            }
            _ if !in_tag => stripped.push(ch),
            _ => {}
        }
    }
    stripped
        .split("\n\n")
        .map(normalize_ws)
        .filter(|p| !p.is_empty())
        .map(|p| Node::Elem {
            tag: "p".to_string(),
            attrs: Vec::new(),
            children: vec![Node::Text(p)],
        })
        .collect()
}

fn apply_rules(
    node: Node,
    in_heading: bool,
    in_note: bool,
    note_title_seen: &mut bool,
) -> Vec<Node> {
    let Node::Elem {
        tag,
        attrs,
        children,
    } = node
    else {
        return vec![node];
    };

    let action = if in_heading
        && tag == "span"
        && has_class(&attrs, "label")
    {
        Action::Label
    } else if in_note
        && !*note_title_seen
        && matches!(tag.as_str(), "h1" | "h2" | "h3" | "h4" | "h5" | "h6")
    {
        *note_title_seen = true;
        Action::NoteTitle
    } else if tag == "div" && has_class(&attrs, "break") && contains_tag(&children, "img") {
        Action::Figure
    } else if is_structural_noteref(&tag, &attrs, &children) {
        Action::NoteRef
    } else {
        match_rule(&tag, &attrs)
    };

    match action {
        Action::Drop => Vec::new(),

        Action::Unwrap => {
            let id = get_attr(&attrs, "id").map(str::to_string);
            let mut out = Vec::new();
            for child in children {
                out.extend(apply_rules(child, in_heading, in_note, note_title_seen));
            }
            if let Some(id_val) = id {
                attach_or_prepend_id(&mut out, id_val);
            }
            out
        }

        Action::To(new_tag) => {
            let child_in_heading =
                in_heading || matches!(new_tag, "h1" | "h2" | "h3");
            let mut out_children = Vec::new();
            let mut hoisted_labels = Vec::new();

            for child in children {
                let transformed = apply_rules(child, child_in_heading, in_note, note_title_seen);
                if matches!(new_tag, "h1" | "h2" | "h3") {
                    for c in transformed {
                        if is_elem_with_class(&c, "p", "rd-label") {
                            hoisted_labels.push(c);
                        } else {
                            out_children.push(c);
                        }
                    }
                } else {
                    out_children.extend(transformed);
                }
            }

            if !hoisted_labels.is_empty() {
                trim_leading_ws_nodes(&mut out_children);
            }

            let kept_attrs = filter_kept_output_attrs(&attrs);
            let elem = Node::Elem {
                tag: new_tag.to_string(),
                attrs: kept_attrs,
                children: out_children,
            };

            if hoisted_labels.is_empty() {
                vec![elem]
            } else {
                hoisted_labels.push(elem);
                hoisted_labels
            }
        }

        Action::Label => {
            let mut out_children = Vec::new();
            for child in children {
                out_children.extend(apply_rules(child, false, in_note, note_title_seen));
            }
            let mut out_attrs = keep_only_id(&attrs);
            out_attrs.push(("class".to_string(), "rd-label".to_string()));
            vec![Node::Elem {
                tag: "p".to_string(),
                attrs: out_attrs,
                children: out_children,
            }]
        }

        Action::Note => {
            let mut child_title_seen = false;
            let mut out_children = Vec::new();
            for child in children {
                out_children.extend(apply_rules(child, false, true, &mut child_title_seen));
            }
            let kind = determine_note_kind(&attrs, &out_children);
            let mut out_attrs = keep_only_id(&attrs);
            out_attrs.push(("class".to_string(), "rd-note".to_string()));
            out_attrs.push(("data-kind".to_string(), kind.to_string()));
            vec![Node::Elem {
                tag: "aside".to_string(),
                attrs: out_attrs,
                children: out_children,
            }]
        }

        Action::NoteTitle => {
            *note_title_seen = true;
            let mut out_children = Vec::new();
            for child in children {
                out_children.extend(apply_rules(child, false, in_note, note_title_seen));
            }
            let mut out_attrs = keep_only_id(&attrs);
            out_attrs.push(("class".to_string(), "rd-note-title".to_string()));
            vec![Node::Elem {
                tag: "p".to_string(),
                attrs: out_attrs,
                children: out_children,
            }]
        }

        Action::NoteRef => {
            let (href, id, text) = extract_noteref_parts(&tag, &attrs, &children);
            let mut out_attrs = Vec::new();
            if let Some(id_val) = id {
                out_attrs.push(("id".to_string(), id_val));
            }
            out_attrs.push(("class".to_string(), "rd-noteref".to_string()));
            if let Some(href_val) = href {
                out_attrs.push(("href".to_string(), href_val));
            }
            vec![Node::Elem {
                tag: "a".to_string(),
                attrs: out_attrs,
                children: vec![Node::Text(text)],
            }]
        }

        Action::Footnote => {
            let out_tag = match tag.as_str() {
                "p" | "aside" | "li" => tag,
                _ => "aside".to_string(),
            };
            let mut out_children = Vec::new();
            for child in children {
                out_children.extend(apply_rules(child, false, in_note, note_title_seen));
            }
            let mut out_attrs = keep_only_id(&attrs);
            out_attrs.push(("class".to_string(), "rd-fn".to_string()));
            vec![Node::Elem {
                tag: out_tag,
                attrs: out_attrs,
                children: out_children,
            }]
        }

        Action::CodeBlock => {
            let mut text = String::new();
            collect_code_text(&children, &mut text);
            let code_node = Node::Elem {
                tag: "code".to_string(),
                attrs: Vec::new(),
                children: vec![Node::Text(text)],
            };
            vec![Node::Elem {
                tag: "pre".to_string(),
                attrs: keep_only_id(&attrs),
                children: vec![code_node],
            }]
        }

        Action::InlineCode => {
            let mut out_children = Vec::new();
            for child in children {
                out_children.extend(apply_rules(child, false, in_note, note_title_seen));
            }
            vec![Node::Elem {
                tag: "code".to_string(),
                attrs: keep_only_id(&attrs),
                children: out_children,
            }]
        }

        Action::Figure => {
            let mut out_children = Vec::new();
            for child in children {
                out_children.extend(apply_rules(child, false, in_note, note_title_seen));
            }
            vec![Node::Elem {
                tag: "figure".to_string(),
                attrs: keep_only_id(&attrs),
                children: out_children,
            }]
        }

        Action::ImageBlock => {
            let id = get_attr(&attrs, "id").map(str::to_string);
            let mut out = Vec::new();
            for child in children {
                out.extend(apply_rules(child, false, in_note, note_title_seen));
            }
            if let Some(id_val) = id {
                attach_or_prepend_id(&mut out, id_val);
            }
            out
        }

        Action::Caption => {
            let mut out_children = Vec::new();
            for child in children {
                out_children.extend(apply_rules(child, false, in_note, note_title_seen));
            }
            vec![Node::Elem {
                tag: "figcaption".to_string(),
                attrs: keep_only_id(&attrs),
                children: out_children,
            }]
        }
    }
}

fn has_class(attrs: &[(String, String)], cls: &str) -> bool {
    get_attr(attrs, "class")
        .map(|v| v.split_whitespace().any(|t| t == cls))
        .unwrap_or(false)
}

fn is_elem_with_class(node: &Node, expected_tag: &str, expected_class: &str) -> bool {
    matches!(
        node,
        Node::Elem { tag, attrs, .. } if tag == expected_tag && has_class(attrs, expected_class)
    )
}

fn contains_tag(nodes: &[Node], target: &str) -> bool {
    nodes.iter().any(|n| match n {
        Node::Elem { tag, children, .. } => tag == target || contains_tag(children, target),
        Node::Text(_) => false,
    })
}

fn is_structural_noteref(tag: &str, _attrs: &[(String, String)], children: &[Node]) -> bool {
    let significant: Vec<&Node> = children
        .iter()
        .filter(|n| !matches!(n, Node::Text(t) if t.trim().is_empty()))
        .collect();
    if significant.len() != 1 {
        return false;
    }
    match (tag, significant[0]) {
        ("a", Node::Elem { tag: child_tag, .. }) if child_tag == "sup" => true,
        (
            "sup",
            Node::Elem {
                tag: child_tag,
                attrs: child_attrs,
                ..
            },
        ) if child_tag == "a" => get_attr(child_attrs, "href")
            .map(|h| h.contains('#'))
            .unwrap_or(false),
        _ => false,
    }
}

fn extract_noteref_parts(
    tag: &str,
    attrs: &[(String, String)],
    children: &[Node],
) -> (Option<String>, Option<String>, String) {
    let mut href = get_attr(attrs, "href").map(str::to_string);
    let mut id = get_attr(attrs, "id").map(str::to_string);
    if tag == "sup" {
        for child in children {
            if let Node::Elem {
                tag: ctag,
                attrs: cattrs,
                ..
            } = child
                && ctag == "a"
            {
                if href.is_none() {
                    href = get_attr(cattrs, "href").map(str::to_string);
                }
                if id.is_none() {
                    id = get_attr(cattrs, "id").map(str::to_string);
                }
            }
        }
    }
    let text = normalize_ws(&collect_plain_text(children));
    (href, id, text)
}

fn determine_note_kind(attrs: &[(String, String)], children: &[Node]) -> &'static str {
    if let Some(dt) = get_attr(attrs, "data-type") {
        for tok in dt.split_whitespace() {
            match tok.to_ascii_lowercase().as_str() {
                "tip" => return "tip",
                "warning" | "caution" => return "warning",
                "sidebar" => return "sidebar",
                "note" | "important" => return "note",
                _ => {}
            }
        }
    }
    if has_class(attrs, "fm-sidebar-block") || has_class(attrs, "sidebar") {
        return "sidebar";
    }
    for child in children {
        if is_elem_with_class(child, "p", "rd-note-title") {
            let t = collect_node_text(child).trim().to_ascii_lowercase();
            if t.starts_with("tip") {
                return "tip";
            }
            if t.starts_with("warning") || t.starts_with("caution") {
                return "warning";
            }
            break;
        }
    }
    "note"
}

fn collect_code_text(nodes: &[Node], out: &mut String) {
    for node in nodes {
        match node {
            Node::Text(t) => out.push_str(t),
            Node::Elem {
                tag,
                attrs,
                children,
            } => {
                if match_rule(tag, attrs) == Action::Drop {
                    continue;
                }
                if tag == "br" {
                    out.push('\n');
                } else {
                    collect_code_text(children, out);
                }
            }
        }
    }
}

fn filter_kept_output_attrs(attrs: &[(String, String)]) -> Vec<(String, String)> {
    attrs
        .iter()
        .filter(|(k, _)| {
            matches!(
                k.as_str(),
                "id" | "href" | "src" | "alt" | "colspan" | "rowspan"
            )
        })
        .cloned()
        .collect()
}

fn keep_only_id(attrs: &[(String, String)]) -> Vec<(String, String)> {
    attrs
        .iter()
        .filter(|(k, _)| k == "id")
        .cloned()
        .collect()
}

fn attach_or_prepend_id(nodes: &mut Vec<Node>, id_val: String) {
    for node in nodes.iter_mut() {
        if let Node::Elem { attrs, .. } = node {
            if get_attr(attrs, "id").is_none() {
                attrs.push(("id".to_string(), id_val));
                return;
            }
            break;
        }
    }
    nodes.insert(
        0,
        Node::Elem {
            tag: "span".to_string(),
            attrs: vec![("id".to_string(), id_val)],
            children: Vec::new(),
        },
    );
}

fn trim_leading_ws_nodes(nodes: &mut Vec<Node>) {
    while let Some(first) = nodes.first_mut() {
        match first {
            Node::Text(t) => {
                let trimmed = t.trim_start().to_string();
                if trimmed.is_empty() {
                    nodes.remove(0);
                } else {
                    *t = trimmed;
                    break;
                }
            }
            _ => break,
        }
    }
}

fn trim_trailing_ws_nodes(nodes: &mut Vec<Node>) {
    while let Some(last) = nodes.last_mut() {
        match last {
            Node::Text(t) => {
                let trimmed = t.trim_end().to_string();
                if trimmed.is_empty() {
                    nodes.pop();
                } else {
                    *t = trimmed;
                    break;
                }
            }
            _ => break,
        }
    }
}

fn group_figures(nodes: &mut Vec<Node>, inside_figure: bool) {
    for node in nodes.iter_mut() {
        if let Node::Elem { tag, children, .. } = node {
            let is_fig = tag == "figure";
            group_figures(children, is_fig);
            if is_fig {
                fixup_figure_children(children);
            }
        }
    }

    if inside_figure {
        return;
    }

    let mut out = Vec::with_capacity(nodes.len());
    let mut i = 0;
    while i < nodes.len() {
        if let Some(img) = extract_single_img(&nodes[i])
            && let Some(cap_idx) = next_significant_index(nodes, i + 1)
            && is_tag(&nodes[cap_idx], "figcaption")
        {
            let cap = nodes[cap_idx].clone();
            out.push(Node::Elem {
                tag: "figure".to_string(),
                attrs: Vec::new(),
                children: vec![img, cap],
            });
            i = cap_idx + 1;
            continue;
        }
        if is_tag(&nodes[i], "figcaption")
            && let Some(img_idx) = next_significant_index(nodes, i + 1)
            && let Some(img) = extract_single_img(&nodes[img_idx])
        {
            let cap = nodes[i].clone();
            out.push(Node::Elem {
                tag: "figure".to_string(),
                attrs: Vec::new(),
                children: vec![img, cap],
            });
            i = img_idx + 1;
            continue;
        }
        out.push(nodes[i].clone());
        i += 1;
    }
    *nodes = out;
}

fn fixup_figure_children(children: &mut Vec<Node>) {
    let mut imgs = Vec::new();
    let mut captions = Vec::new();
    let mut others = Vec::new();

    for child in children.drain(..) {
        if is_tag(&child, "figcaption") {
            captions.push(child);
        } else if let Some(img) = extract_single_img(&child) {
            imgs.push(img);
        } else if matches!(&child, Node::Text(t) if t.trim().is_empty()) {
        } else {
            others.push(child);
        }
    }

    children.extend(imgs);
    children.extend(others);
    children.extend(captions);
}

fn extract_single_img(node: &Node) -> Option<Node> {
    match node {
        Node::Elem { tag, .. } if tag == "img" => Some(node.clone()),
        Node::Elem {
            tag, children, ..
        } if tag != "figure" => {
            let mut found: Option<Node> = None;
            for child in children {
                match child {
                    Node::Text(t) if t.trim().is_empty() => {}
                    _ => {
                        if found.is_some() {
                            return None;
                        }
                        found = extract_single_img(child);
                        found.as_ref()?;
                    }
                }
            }
            found
        }
        _ => None,
    }
}

fn next_significant_index(nodes: &[Node], start: usize) -> Option<usize> {
    for (idx, n) in nodes.iter().enumerate().skip(start) {
        if !matches!(n, Node::Text(t) if t.trim().is_empty()) {
            return Some(idx);
        }
    }
    None
}

fn is_tag(node: &Node, expected: &str) -> bool {
    matches!(node, Node::Elem { tag, .. } if tag == expected)
}

fn normalize_chapter_labels(nodes: &mut Vec<Node>) {
    let mut out = Vec::with_capacity(nodes.len());
    for mut node in nodes.drain(..) {
        if let Node::Elem {
            tag,
            attrs,
            children,
        } = &mut node
        {
            if tag == "p" && has_class(attrs, "rd-label") {
                let text = normalize_ws(&collect_plain_text(children));
                if !text.is_empty() && text.chars().all(|c| c.is_ascii_digit()) {
                    *children = vec![Node::Text(format!("Chapter {text}"))];
                }
                out.push(node);
                continue;
            }
            if tag == "h1" {
                let full_text = collect_plain_text(children);
                if let Some((num, rest)) = split_leading_number(&full_text) {
                    out.push(Node::Elem {
                        tag: "p".to_string(),
                        attrs: vec![("class".to_string(), "rd-label".to_string())],
                        children: vec![Node::Text(format!("Chapter {num}"))],
                    });
                    *children = vec![Node::Text(rest.to_string())];
                    out.push(node);
                    continue;
                }
            }
            normalize_chapter_labels(children);
        }
        out.push(node);
    }
    *nodes = out;
}

fn split_leading_number(text: &str) -> Option<(&str, &str)> {
    let trimmed = text.trim_start();
    let digit_end = trimmed
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(trimmed.len());
    if digit_end == 0 || digit_end == trimmed.len() {
        return None;
    }
    let after_digits = &trimmed[digit_end..];
    if !after_digits.starts_with(char::is_whitespace) {
        return None;
    }
    let rest = after_digits.trim_start();
    if rest.is_empty() {
        return None;
    }
    Some((&trimmed[..digit_end], rest))
}

fn has_tag(nodes: &[Node], target: &str) -> bool {
    nodes.iter().any(|n| match n {
        Node::Elem { tag, children, .. } => tag == target || has_tag(children, target),
        Node::Text(_) => false,
    })
}

fn promote_first_h2(nodes: &mut [Node]) -> bool {
    for node in nodes.iter_mut() {
        if let Node::Elem { tag, children, .. } = node {
            if tag == "h2" {
                *tag = "h1".to_string();
                return true;
            }
            if promote_first_h2(children) {
                return true;
            }
        }
    }
    false
}

fn is_inline_node(node: &Node) -> bool {
    match node {
        Node::Text(_) => true,
        Node::Elem { tag, .. } => matches!(
            tag.as_str(),
            "a" | "span" | "em" | "strong" | "code" | "sup" | "sub" | "br"
        ),
    }
}

fn is_empty_id_anchor(node: &Node) -> bool {
    matches!(
        node,
        Node::Elem { tag, attrs, children }
            if (tag == "span" || tag == "a") && children.is_empty() && get_attr(attrs, "id").is_some()
    )
}

fn wrap_bare_text(nodes: &mut Vec<Node>) {
    for node in nodes.iter_mut() {
        if let Node::Elem { tag, children, .. } = node
            && matches!(tag.as_str(), "aside" | "blockquote")
        {
            wrap_bare_text(children);
        }
    }

    let mut out = Vec::with_capacity(nodes.len());
    let mut inline_buf: Vec<Node> = Vec::new();

    let flush_inline = |buf: &mut Vec<Node>, out: &mut Vec<Node>| {
        if buf.is_empty() {
            return;
        }
        let has_text = buf
            .iter()
            .any(|n| !collect_node_text(n).trim().is_empty());
        if has_text {
            let mut drained = std::mem::take(buf);
            trim_leading_ws_nodes(&mut drained);
            trim_trailing_ws_nodes(&mut drained);
            out.push(Node::Elem {
                tag: "p".to_string(),
                attrs: Vec::new(),
                children: drained,
            });
        } else {
            for n in buf.drain(..) {
                if is_empty_id_anchor(&n) {
                    out.push(n);
                }
            }
        }
    };

    for node in nodes.drain(..) {
        if is_inline_node(&node) && !is_empty_id_anchor(&node) {
            inline_buf.push(node);
        } else {
            flush_inline(&mut inline_buf, &mut out);
            out.push(node);
        }
    }
    flush_inline(&mut inline_buf, &mut out);

    *nodes = out;
}

fn remove_empty(nodes: Vec<Node>) -> Vec<Node> {
    let mut out = Vec::with_capacity(nodes.len());
    for node in nodes {
        match node {
            Node::Text(t) => out.push(Node::Text(t)),
            Node::Elem {
                tag,
                attrs,
                children,
            } => {
                if VOID_TAGS.contains(&tag.as_str()) {
                    out.push(Node::Elem {
                        tag,
                        attrs,
                        children: Vec::new(),
                    });
                    continue;
                }

                let cleaned = remove_empty(children);

                if matches!(tag.as_str(), "td" | "th") {
                    out.push(Node::Elem {
                        tag,
                        attrs,
                        children: cleaned,
                    });
                    continue;
                }

                if tag == "span" && cleaned.is_empty() && get_attr(&attrs, "id").is_some() {
                    out.push(Node::Elem {
                        tag,
                        attrs: keep_only_id(&attrs),
                        children: Vec::new(),
                    });
                    continue;
                }

                let has_content = has_meaningful_content(&cleaned);
                if has_content {
                    out.push(Node::Elem {
                        tag,
                        attrs,
                        children: cleaned,
                    });
                } else {
                    if let Some(id_val) = get_attr(&attrs, "id") {
                        out.push(Node::Elem {
                            tag: "span".to_string(),
                            attrs: vec![("id".to_string(), id_val.to_string())],
                            children: Vec::new(),
                        });
                    }
                    for c in cleaned {
                        if is_empty_id_anchor(&c) {
                            out.push(c);
                        }
                    }
                }
            }
        }
    }
    out
}

fn has_meaningful_content(nodes: &[Node]) -> bool {
    nodes.iter().any(|n| match n {
        Node::Text(t) => !t.trim().is_empty(),
        Node::Elem { tag, children, .. } => {
            tag == "img" || tag == "hr" || has_meaningful_content(children)
        }
    })
}

fn rewrite_links_and_images(nodes: &mut [Node], chapter_href: &str, book_id: i64) {
    for node in nodes.iter_mut() {
        if let Node::Elem {
            tag,
            attrs,
            children,
        } = node
        {
            if tag == "a"
                && let Some(raw_href) = get_attr(attrs, "href").map(str::to_string)
                && !is_external_url(&raw_href)
            {
                let (path_part, anchor) = split_href_anchor(&raw_href);
                let resolved_path = if path_part.is_empty() {
                    chapter_href.to_string()
                } else {
                    resolve_path(chapter_href, path_part)
                };
                let final_href = match anchor {
                    Some(a) => format!("{resolved_path}#{a}"),
                    None => resolved_path,
                };
                set_attr(attrs, "href", final_href);
                set_attr(attrs, "data-internal", "1".to_string());
            } else if tag == "img"
                && let Some(raw_src) = get_attr(attrs, "src").map(str::to_string)
                && !is_external_url(&raw_src)
                && !raw_src.starts_with("data:")
                && !raw_src.starts_with("book://")
            {
                let resolved = resolve_path(chapter_href, &raw_src);
                set_attr(attrs, "src", format!("book://localhost/{book_id}/{resolved}"));
            }
            rewrite_links_and_images(children, chapter_href, book_id);
        }
    }
}

fn is_external_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:")
        || lower.starts_with("tel:")
}

fn set_attr(attrs: &mut Vec<(String, String)>, key: &str, val: String) {
    if let Some((_, existing)) = attrs.iter_mut().find(|(k, _)| k == key) {
        *existing = val;
    } else {
        attrs.push((key.to_string(), val));
    }
}

#[derive(Default)]
struct WalkState {
    next_b: usize,
    blocks: Vec<String>,
    headings: Vec<Heading>,
    title: Option<String>,
    words: u32,
    in_word: bool,
}

fn assign_blocks_and_collect(nodes: &mut [Node], state: &mut WalkState) -> bool {
    let mut any_block = false;
    for node in nodes.iter_mut() {
        match node {
            Node::Text(t) => {
                count_words_in_str(t, &mut state.words, &mut state.in_word);
            }
            Node::Elem {
                tag,
                attrs,
                children,
            } => {
                if tag == "br" || tag == "hr" {
                    state.in_word = false;
                    continue;
                }

                let is_block = BLOCK_ID_TAGS.contains(&tag.as_str());
                if is_block {
                    any_block = true;
                    state.in_word = false;
                    let b_idx = state.next_b;
                    state.next_b += 1;
                    state.blocks.push(String::new());
                    set_attr(attrs, "data-b", b_idx.to_string());

                    if tag == "h2" || tag == "h3" {
                        let anchor = match get_attr(attrs, "id") {
                            Some(existing) if !existing.is_empty() => existing.to_string(),
                            _ => {
                                let generated = format!("rd-h-{b_idx}");
                                set_attr(attrs, "id", generated.clone());
                                generated
                            }
                        };
                        let text = normalize_ws(&collect_plain_text(children));
                        let level = if tag == "h2" { 2 } else { 3 };
                        state.headings.push(Heading {
                            level,
                            text,
                            anchor,
                            block: b_idx,
                            words_before: state.words,
                        });
                    } else if tag == "h1" && state.title.is_none() {
                        let t = normalize_ws(&collect_plain_text(children));
                        if !t.is_empty() {
                            state.title = Some(t);
                        }
                    }

                    let child_has_block = assign_blocks_and_collect(children, state);
                    if !child_has_block {
                        state.blocks[b_idx] = normalize_ws(&collect_plain_text(children));
                    }
                    state.in_word = false;
                } else {
                    let is_structural_break = matches!(
                        tag.as_str(),
                        "aside" | "ul" | "ol" | "dl" | "dt" | "dd" | "tr" | "td" | "th" | "figcaption"
                    );
                    if is_structural_break {
                        state.in_word = false;
                    }
                    if assign_blocks_and_collect(children, state) {
                        any_block = true;
                    }
                    if is_structural_break {
                        state.in_word = false;
                    }
                }
            }
        }
    }
    any_block
}

fn count_words_in_str(s: &str, words: &mut u32, in_word: &mut bool) {
    for ch in s.chars() {
        if ch.is_whitespace() {
            *in_word = false;
        } else if !*in_word {
            *words += 1;
            *in_word = true;
        }
    }
}

fn collect_plain_text(nodes: &[Node]) -> String {
    let mut out = String::new();
    for node in nodes {
        collect_node_text_into(node, &mut out);
    }
    out
}

fn collect_node_text(node: &Node) -> String {
    let mut out = String::new();
    collect_node_text_into(node, &mut out);
    out
}

fn collect_node_text_into(node: &Node, out: &mut String) {
    match node {
        Node::Text(t) => out.push_str(t),
        Node::Elem { tag, children, .. } => {
            if tag == "br" {
                out.push(' ');
            } else {
                for c in children {
                    collect_node_text_into(c, out);
                }
            }
        }
    }
}

fn serialize_node(node: &Node, out: &mut String) {
    match node {
        Node::Text(t) => escape_text(t, out),
        Node::Elem {
            tag,
            attrs,
            children,
        } => {
            out.push('<');
            out.push_str(tag);
            for (k, v) in attrs {
                if !ALLOWED_OUTPUT_ATTRS.contains(&k.as_str()) {
                    continue;
                }
                out.push(' ');
                out.push_str(k);
                out.push_str("=\"");
                escape_attr(v, out);
                out.push('"');
            }
            if VOID_TAGS.contains(&tag.as_str()) {
                out.push_str(" />");
            } else {
                out.push('>');
                for child in children {
                    serialize_node(child, out);
                }
                out.push_str("</");
                out.push_str(tag);
                out.push('>');
            }
        }
    }
}

fn escape_text(s: &str, out: &mut String) {
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            _ => out.push(ch),
        }
    }
}

fn escape_attr(s: &str, out: &mut String) {
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
}
