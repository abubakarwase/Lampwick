#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    To(&'static str),
    Label,
    Note,
    NoteTitle,
    NoteRef,
    Footnote,
    CodeBlock,
    InlineCode,
    Figure,
    ImageBlock,
    Caption,
    Unwrap,
    Drop,
}

#[derive(Debug, Clone, Copy)]
pub struct Rule {
    pub tag: Option<&'static str>,
    pub class: Option<&'static str>,
    pub attr: Option<(&'static str, &'static str)>,
    pub action: Action,
}

const fn rule(
    tag: Option<&'static str>,
    class: Option<&'static str>,
    attr: Option<(&'static str, &'static str)>,
    action: Action,
) -> Rule {
    Rule {
        tag,
        class,
        attr,
        action,
    }
}

pub const RULES: &[Rule] = &[
    rule(Some("h2"), Some("h2n"), None, Action::Label),
    rule(Some("p"), Some("chapno"), None, Action::Label),
    rule(Some("p"), Some("partno"), None, Action::Label),
    rule(Some("span"), Some("chapter-number"), None, Action::Label),
    rule(None, Some("chap-num"), None, Action::Label),

    rule(Some("h2"), Some("h2c"), None, Action::To("h1")),
    rule(Some("h2"), Some("pt-tit"), None, Action::To("h1")),
    rule(Some("h2"), Some("h2p"), None, Action::To("h1")),
    rule(Some("h2"), Some("h2bm"), None, Action::To("h1")),
    rule(Some("h2"), Some("h2f1"), None, Action::To("h1")),
    rule(Some("p"), Some("chaptitle"), None, Action::To("h1")),
    rule(Some("p"), Some("parttitle"), None, Action::To("h1")),
    rule(Some("h1"), Some("tochead"), None, Action::To("h1")),
    rule(None, Some("chapter-title"), None, Action::To("h1")),
    rule(None, Some("ct"), None, Action::To("h1")),
    rule(Some("h3"), Some("h3"), None, Action::To("h2")),
    rule(Some("p"), Some("h3"), None, Action::To("h2")),
    rule(Some("h2"), Some("fm-head"), None, Action::To("h2")),
    rule(Some("h4"), Some("h4"), None, Action::To("h3")),
    rule(Some("h3"), Some("fm-head1"), None, Action::To("h3")),
    rule(Some("p"), Some("fm-head2"), None, Action::To("h3")),
    rule(Some("pre"), Some("programlisting"), None, Action::CodeBlock),
    rule(
        Some("pre"),
        None,
        Some(("data-type", "programlisting")),
        Action::CodeBlock,
    ),
    rule(Some("div"), Some("code"), None, Action::CodeBlock),
    rule(None, Some("code-listing"), None, Action::CodeBlock),
    rule(Some("pre"), None, None, Action::CodeBlock),
    rule(
        Some("span"),
        Some("fm-code-continuation-arrow"),
        None,
        Action::Drop,
    ),
    rule(
        Some("code"),
        Some("fm-code-in-text"),
        None,
        Action::InlineCode,
    ),
    rule(Some("tt"), None, None, Action::InlineCode),
    rule(Some("kbd"), None, None, Action::InlineCode),
    rule(Some("samp"), None, None, Action::InlineCode),
    rule(Some("span"), Some("code"), None, Action::InlineCode),
    rule(Some("span"), Some("literal"), None, Action::InlineCode),
    rule(Some("code"), None, None, Action::InlineCode),
    rule(Some("p"), Some("fm-callout"), None, Action::Note),
    rule(Some("div"), Some("note"), None, Action::Note),
    rule(Some("div"), Some("sidebar"), None, Action::Note),
    rule(None, Some("callout"), None, Action::Note),
    rule(None, None, Some(("data-type", "note")), Action::Note),
    rule(None, None, Some(("data-type", "tip")), Action::Note),
    rule(None, None, Some(("data-type", "warning")), Action::Note),
    rule(None, None, Some(("data-type", "caution")), Action::Note),
    rule(None, None, Some(("data-type", "important")), Action::Note),
    rule(
        Some("aside"),
        None,
        Some(("data-type", "sidebar")),
        Action::Note,
    ),
    rule(Some("div"), Some("fm-sidebar-block"), None, Action::Note),
    rule(
        Some("span"),
        Some("fm-callout-head"),
        None,
        Action::NoteTitle,
    ),
    rule(Some("p"), Some("fm-sidebar-title"), None, Action::NoteTitle),
    rule(None, None, Some(("epub:type", "noteref")), Action::NoteRef),
    rule(
        None,
        None,
        Some(("epub:type", "footnote")),
        Action::Footnote,
    ),
    rule(None, None, Some(("epub:type", "endnote")), Action::Footnote),
    rule(
        None,
        None,
        Some(("epub:type", "rearnote")),
        Action::Footnote,
    ),
    rule(Some("p"), Some("notes"), None, Action::Footnote),
    rule(Some("p"), Some("foot"), None, Action::Footnote),
    rule(Some("p"), Some("foot1"), None, Action::Footnote),
    rule(None, Some("fm-footnote"), None, Action::Footnote),
    rule(Some("div"), Some("figure"), None, Action::Figure),
    rule(Some("figure"), None, None, Action::Figure),
    rule(Some("p"), Some("image"), None, Action::ImageBlock),
    rule(Some("p"), Some("figure1"), None, Action::ImageBlock),
    rule(Some("p"), Some("figcap"), None, Action::Caption),
    rule(Some("p"), Some("caption"), None, Action::Caption),
    rule(Some("p"), Some("figurecaption"), None, Action::Caption),
    rule(Some("figcaption"), None, None, Action::Caption),
    rule(Some("div"), Some("epigraph"), None, Action::To("blockquote")),
    rule(Some("div"), Some("bq"), None, Action::To("blockquote")),
    rule(Some("blockquote"), None, None, Action::To("blockquote")),
    rule(Some("i"), None, None, Action::To("em")),
    rule(Some("em"), None, None, Action::To("em")),
    rule(None, Some("fm-italics"), None, Action::To("em")),
    rule(Some("b"), None, None, Action::To("strong")),
    rule(Some("strong"), None, None, Action::To("strong")),
    rule(None, Some("fm-bold"), None, Action::To("strong")),
    rule(Some("h4"), None, None, Action::To("h3")),
    rule(Some("h5"), None, None, Action::To("h3")),
    rule(Some("h6"), None, None, Action::To("h3")),
    rule(Some("div"), None, None, Action::Unwrap),
    rule(Some("section"), None, None, Action::Unwrap),
    rule(Some("article"), None, None, Action::Unwrap),
    rule(Some("main"), None, None, Action::Unwrap),
    rule(Some("header"), None, None, Action::Unwrap),
    rule(Some("footer"), None, None, Action::Unwrap),
    rule(Some("nav"), None, None, Action::Unwrap),
    rule(Some("body"), None, None, Action::Unwrap),
    rule(Some("span"), None, None, Action::Unwrap),
    rule(Some("font"), None, None, Action::Unwrap),
    rule(Some("small"), None, None, Action::Unwrap),
    rule(Some("big"), None, None, Action::Unwrap),
    rule(Some("u"), None, None, Action::Unwrap),
    rule(Some("s"), None, None, Action::Unwrap),
    rule(Some("head"), None, None, Action::Drop),
    rule(Some("script"), None, None, Action::Drop),
    rule(Some("style"), None, None, Action::Drop),
    rule(Some("link"), None, None, Action::Drop),
    rule(Some("meta"), None, None, Action::Drop),
    rule(Some("object"), None, None, Action::Drop),
    rule(Some("iframe"), None, None, Action::Drop),
    rule(Some("form"), None, None, Action::Drop),
    rule(Some("input"), None, None, Action::Drop),
    rule(Some("button"), None, None, Action::Drop),
    rule(Some("svg"), None, None, Action::Drop),
    rule(Some("p"), None, None, Action::To("p")),
    rule(Some("h1"), None, None, Action::To("h1")),
    rule(Some("h2"), None, None, Action::To("h2")),
    rule(Some("h3"), None, None, Action::To("h3")),
    rule(Some("ul"), None, None, Action::To("ul")),
    rule(Some("ol"), None, None, Action::To("ol")),
    rule(Some("li"), None, None, Action::To("li")),
    rule(Some("dl"), None, None, Action::To("dl")),
    rule(Some("dt"), None, None, Action::To("dt")),
    rule(Some("dd"), None, None, Action::To("dd")),
    rule(Some("table"), None, None, Action::To("table")),
    rule(Some("thead"), None, None, Action::To("thead")),
    rule(Some("tbody"), None, None, Action::To("tbody")),
    rule(Some("tfoot"), None, None, Action::To("tfoot")),
    rule(Some("tr"), None, None, Action::To("tr")),
    rule(Some("th"), None, None, Action::To("th")),
    rule(Some("td"), None, None, Action::To("td")),
    rule(Some("caption"), None, None, Action::To("caption")),
    rule(Some("a"), None, None, Action::To("a")),
    rule(Some("img"), None, None, Action::To("img")),
    rule(Some("br"), None, None, Action::To("br")),
    rule(Some("hr"), None, None, Action::To("hr")),
    rule(Some("sup"), None, None, Action::To("sup")),
    rule(Some("sub"), None, None, Action::To("sub")),
    rule(Some("aside"), None, None, Action::To("aside")),
];

pub fn match_rule(tag: &str, attrs: &[(String, String)]) -> Action {
    let classes = get_attr(attrs, "class");

    for r in RULES {
        if let Some(rt) = r.tag
            && rt != tag
        {
            continue;
        }
        if let Some(rc) = r.class {
            let Some(cls) = classes else {
                continue;
            };
            if !cls.split_whitespace().any(|tok| tok == rc) {
                continue;
            }
        }
        if let Some((ak, av)) = r.attr {
            let Some(val) = get_attr(attrs, ak) else {
                continue;
            };
            if !val
                .split_whitespace()
                .any(|tok| tok.eq_ignore_ascii_case(av))
            {
                continue;
            }
        }
        return r.action;
    }

    Action::Unwrap
}

pub fn get_attr<'a>(attrs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    attrs.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
}
