import { HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

// Colours come from CSS variables (see +page.svelte) so light/dark just works.
export const highlightStyle = HighlightStyle.define([
  { tag: t.heading, fontWeight: "650", color: "var(--fg)" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "650" },
  { tag: t.strikethrough, textDecoration: "line-through", color: "var(--muted)" },
  { tag: t.link, color: "var(--accent)" },
  { tag: t.url, color: "var(--muted)" },
  { tag: t.quote, color: "var(--fg-soft)" },
  { tag: [t.processingInstruction, t.contentSeparator], color: "var(--muted)" },
  { tag: t.monospace, fontFamily: "var(--mono)", fontVariantLigatures: "none" },

  // code blocks
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: "var(--c-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--c-string)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--c-comment)", fontStyle: "italic" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--c-number)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--c-function)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--c-type)" },
  { tag: [t.definition(t.variableName), t.propertyName, t.attributeName], color: "var(--c-property)" },
  { tag: [t.tagName], color: "var(--c-keyword)" },
  { tag: [t.meta, t.annotation], color: "var(--muted)" },
  { tag: t.invalid, color: "var(--c-invalid)" },
]);

export const editorTheme = EditorView.theme({
  "&": {
    color: "var(--fg)",
    backgroundColor: "transparent",
    fontSize: "16px",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--sans)",
    lineHeight: "1.7",
    overflowY: "auto",
  },
  ".cm-content": {
    maxWidth: "64em",
    margin: "0 auto",
    padding: "56px 40px 40vh",
    caretColor: "var(--accent)",
  },
  ".cm-line": { padding: "0 2px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--accent)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: "var(--selection) !important" },
  ".cm-placeholder": { color: "var(--muted)" },

  // headings
  ".cm-h": { fontWeight: "650", lineHeight: "1.35" },
  ".cm-h1": { fontSize: "1.8em", paddingTop: "0.6em !important", paddingBottom: "0.15em !important" },
  ".cm-h2": { fontSize: "1.45em", paddingTop: "0.55em !important", paddingBottom: "0.1em !important" },
  ".cm-h3": { fontSize: "1.22em", paddingTop: "0.45em !important" },
  ".cm-h4": { fontSize: "1.08em", paddingTop: "0.35em !important" },
  ".cm-h5, .cm-h6": { fontSize: "1em", paddingTop: "0.3em !important", color: "var(--fg-soft)" },

  // inline code
  ".cm-inline-code": {
    fontFamily: "var(--mono)",
    fontVariantLigatures: "none",
    fontSize: "0.88em",
    background: "var(--code-bg)",
    borderRadius: "4px",
    padding: "0.1em 0.3em",
  },

  // code blocks
  ".cm-codeblock": {
    fontFamily: "var(--mono)",
    // Ligatures (ff, fi, ->, …) would break the fixed character grid.
    fontVariantLigatures: "none",
    fontSize: "0.88em",
    lineHeight: "1.55",
    background: "var(--code-bg)",
    padding: "0 14px !important",
  },
  ".cm-codeblock-first": { borderTopLeftRadius: "6px", borderTopRightRadius: "6px", paddingTop: "6px !important" },
  ".cm-codeblock-last": {
    borderBottomLeftRadius: "6px",
    borderBottomRightRadius: "6px",
    paddingBottom: "6px !important",
  },
  ".cm-fence": { color: "var(--muted)" },

  // quotes
  ".cm-quote": {
    borderLeft: "3px solid var(--border-strong)",
    paddingLeft: "14px !important",
    color: "var(--fg-soft)",
  },

  // lists
  ".cm-bullet": {
    display: "inline-block",
    width: "0.9em",
    color: "var(--muted)",
    textAlign: "center",
  },
  ".cm-ordered-mark": { color: "var(--muted)" },
  ".cm-task-box": {
    margin: "0 0.45em 0 0",
    verticalAlign: "-0.1em",
    width: "1em",
    height: "1em",
    cursor: "pointer",
    accentColor: "var(--accent)",
  },
  ".cm-task-done": { color: "var(--muted)", textDecoration: "line-through" },

  // images and diagrams
  ".cm-image": {
    display: "block",
    maxWidth: "100%",
    maxHeight: "70vh",
    margin: "0.4em 0",
    borderRadius: "4px",
  },
  ".cm-image-missing": {
    color: "var(--muted)",
    fontStyle: "italic",
    fontSize: "0.9em",
  },
  ".cm-mermaid": {
    display: "flex",
    justifyContent: "center",
    padding: "12px 0",
    margin: "0.3em 0",
    cursor: "pointer",
    borderRadius: "6px",
    overflowX: "auto",
  },
  ".cm-mermaid:hover": { background: "var(--hover)" },
  ".cm-mermaid svg": { maxWidth: "100%", height: "auto" },
  ".cm-mermaid-loading": { color: "var(--muted)", fontSize: "0.9em" },
  ".cm-mermaid-error": {
    color: "var(--c-invalid)",
    fontFamily: "var(--mono)",
    fontVariantLigatures: "none",
    fontSize: "0.85em",
    whiteSpace: "pre-wrap",
    justifyContent: "flex-start",
    padding: "8px 12px",
    background: "var(--code-bg)",
  },

  // tables
  ".cm-table": {
    overflowX: "auto",
    margin: "0.4em 0",
    cursor: "text",
  },
  ".cm-table table": {
    borderCollapse: "collapse",
    fontSize: "0.95em",
    lineHeight: "1.5",
  },
  ".cm-table th, .cm-table td": {
    border: "1px solid var(--border-strong)",
    padding: "4px 12px",
    textAlign: "left",
    verticalAlign: "top",
  },
  ".cm-table th": { fontWeight: "650", background: "var(--code-bg)" },
  ".cm-table tbody tr:hover": { background: "var(--hover)" },
  ".cm-table-src": {
    fontFamily: "var(--mono)",
    fontVariantLigatures: "none",
    fontSize: "0.88em",
  },

  // table of contents
  ".cm-toc": {
    margin: "0.4em 0",
    padding: "8px 14px",
    borderLeft: "3px solid var(--border-strong)",
    lineHeight: "1.6",
  },
  ".cm-toc-empty": { color: "var(--muted)", fontStyle: "italic", cursor: "text" },
  ".cm-toc-link": { color: "var(--accent)", cursor: "pointer" },
  ".cm-toc-link:hover": { textDecoration: "underline", textUnderlineOffset: "2px" },

  // math
  ".cm-math": { cursor: "pointer" },
  ".cm-math-block": {
    display: "block",
    textAlign: "center",
    overflowX: "auto",
    overflowY: "hidden",
    padding: "0.35em 0",
    borderRadius: "6px",
  },
  ".cm-math-block:hover, .cm-content .cm-math:hover": { background: "var(--hover)" },
  ".cm-math .katex-display": { margin: "0" },
  ".cm-math-src": {
    fontFamily: "var(--mono)",
    fontVariantLigatures: "none",
    fontSize: "0.88em",
    color: "var(--c-function)",
  },

  // search matches
  ".cm-search-hit": {
    background: "var(--search-hit)",
    borderRadius: "2px",
  },
  ".cm-search-current": {
    background: "var(--search-current)",
    outline: "1px solid var(--search-current-border)",
  },

  // links and rules
  ".cm-link-text": { color: "var(--accent)", textDecoration: "underline", textUnderlineOffset: "2px" },
  "&.cm-mod-held .cm-link-text, &.cm-mod-held .cm-url": { cursor: "pointer" },
  ".cm-hr": {
    display: "inline-block",
    width: "100%",
    verticalAlign: "middle",
    borderTop: "1px solid var(--border-strong)",
  },
});
