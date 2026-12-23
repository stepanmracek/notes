// GFM tables are replaced by a rendered table, except while the cursor is
// inside (then the source is shown, in a monospace font so columns line up).
// Clicking a cell puts the cursor into that cell's source.
// Block-level replacements must come from a state field, not a view plugin.

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { focusField, focusTracking } from "./editorFocus";

/** A lezer syntax node (avoids a direct @lezer/common dependency). */
type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;

type Inline = string | { tag: string; cls?: string; children: Inline[] };
type Align = "left" | "center" | "right" | "";
interface Cell {
  /** Offset of the cell's source (its end) from the table's first line start. */
  offset: number;
  content: Inline[];
}
interface TableData {
  align: Align[];
  header: Cell[];
  rows: Cell[][];
}

const SKIP = new Set([
  "EmphasisMark",
  "StrikethroughMark",
  "CodeMark",
  "LinkMark",
  "URL",
  "LinkTitle",
  "LinkLabel",
]);
const TAGS: Record<string, { tag: string; cls?: string }> = {
  Emphasis: { tag: "em" },
  StrongEmphasis: { tag: "strong" },
  Strikethrough: { tag: "s" },
  InlineCode: { tag: "code", cls: "cm-inline-code" },
  Link: { tag: "span", cls: "cm-link-text" },
  Image: { tag: "span" },
};

/** Inline markdown in [from, to) of `node` → a small tree for the DOM. */
function inline(state: EditorState, node: SyntaxNode, from: number, to: number): Inline[] {
  const out: Inline[] = [];
  let pos = from;
  const text = (a: number, b: number) => {
    if (b > a) out.push(state.doc.sliceString(a, b));
  };
  let marks = 0;
  for (let c = node.firstChild; c && c.from < to; c = c.nextSibling) {
    text(pos, c.from);
    pos = c.to;
    if (c.name === "LinkMark" && (node.name === "Link" || node.name === "Image")) {
      // [text](url): only the text between the first two marks is shown
      if (++marks === 2) break;
      continue;
    }
    if (SKIP.has(c.name)) continue;
    if (c.name === "Escape") {
      out.push(state.doc.sliceString(c.from + 1, c.to));
      continue;
    }
    const t = TAGS[c.name];
    if (t) out.push({ ...t, children: inline(state, c, c.from, c.to) });
    else text(c.from, c.to);
  }
  if (marks < 2) text(pos, to);
  return out;
}

/** A row's cells: delimiters split it, and empty cells have no TableCell node. */
function cells(state: EditorState, row: SyntaxNode, base: number): Cell[] {
  const bounds = [row.from];
  for (let c = row.firstChild; c; c = c.nextSibling)
    if (c.name === "TableDelimiter") bounds.push(c.from, c.to);
  bounds.push(row.to);
  const out: Cell[] = [];
  for (let i = 0; i < bounds.length; i += 2) {
    const [a, b] = [bounds[i], bounds[i + 1]];
    // no cell before a leading pipe or after a trailing one
    if ((i === 0 || i === bounds.length - 2) && a === b) continue;
    let cell: SyntaxNode | null = null;
    for (let c = row.firstChild; c; c = c.nextSibling)
      if (c.name === "TableCell" && c.from >= a && c.to <= b) cell = c;
    out.push({
      offset: (cell ? cell.to : a) - base,
      content: cell ? inline(state, cell, cell.from, cell.to) : [],
    });
  }
  return out;
}

function parseTable(state: EditorState, table: SyntaxNode, base: number): TableData | null {
  const head = table.getChild("TableHeader");
  if (!head) return null;
  const header = cells(state, head, base);
  const n = header.length;
  let align: Align[] = [];
  const rows: Cell[][] = [];
  for (let c = table.firstChild; c; c = c.nextSibling) {
    if (c.name === "TableDelimiter" && !align.length) {
      align = state.doc
        .sliceString(c.from, c.to)
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((s) => {
          s = s.trim();
          const l = s.startsWith(":");
          const r = s.endsWith(":");
          return l && r ? "center" : r ? "right" : l ? "left" : "";
        });
    } else if (c.name === "TableRow") {
      const row = cells(state, c, base).slice(0, n);
      // short rows are padded with empty cells at the row's end
      const end = c.to - base;
      while (row.length < n) row.push({ offset: end, content: [] });
      rows.push(row);
    }
  }
  return { align, header, rows };
}

function toDOM(items: Inline[], parent: HTMLElement) {
  for (const it of items) {
    if (typeof it === "string") parent.append(it);
    else {
      const el = document.createElement(it.tag);
      if (it.cls) el.className = it.cls;
      toDOM(it.children, el);
      parent.append(el);
    }
  }
}

class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly data: TableData,
  ) {
    super();
  }
  eq(other: TableWidget) {
    return other.source === this.source;
  }
  get estimatedHeight() {
    return (this.data.rows.length + 1) * 36 + 16;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-table";
    const table = document.createElement("table");
    const row = (cells: Cell[], tag: "th" | "td") => {
      const tr = document.createElement("tr");
      cells.forEach((c, i) => {
        const el = document.createElement(tag);
        const a = this.data.align[i];
        if (a) el.style.textAlign = a;
        el.dataset.offset = String(c.offset);
        toDOM(c.content, el);
        tr.append(el);
      });
      return tr;
    };
    const thead = document.createElement("thead");
    thead.append(row(this.data.header, "th"));
    const tbody = document.createElement("tbody");
    for (const r of this.data.rows) tbody.append(row(r, "td"));
    table.append(thead);
    if (this.data.rows.length) table.append(tbody);
    wrap.append(table);

    wrap.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const cell = (e.target as HTMLElement).closest<HTMLElement>("th, td");
      const start = view.posAtDOM(wrap);
      const offset = cell ? Number(cell.dataset.offset) : 0;
      const anchor = Math.min(start + offset, view.state.doc.length);
      view.dispatch({ selection: { anchor }, scrollIntoView: true });
      view.focus();
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

const srcLine = Decoration.line({ class: "cm-table-src" });

function build(state: EditorState): DecorationSet {
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
  const doc = state.doc;
  const focused = state.field(focusField);
  const out: Range<Decoration>[] = [];
  tree.iterate({
    enter(node) {
      if (node.name !== "Table") return;
      const first = doc.lineAt(node.from);
      const last = doc.lineAt(node.to);
      if (focused && state.selection.ranges.some((r) => r.from <= last.to && r.to >= first.from)) {
        for (let l = first.number; l <= last.number; l++) out.push(srcLine.range(doc.line(l).from));
        return false;
      }
      const data = parseTable(state, node.node, first.from);
      if (!data) return false;
      const widget = new TableWidget(doc.sliceString(first.from, last.to), data);
      out.push(Decoration.replace({ widget, block: true }).range(first.from, last.to));
      return false;
    },
  });
  return Decoration.set(out, true);
}

const tableField = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update(deco, tr) {
    if (tr.docChanged || tr.selection || tr.effects.length > 0 || syntaxTree(tr.startState) !== syntaxTree(tr.state))
      return build(tr.state);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const markdownTables = [focusTracking, tableField];
