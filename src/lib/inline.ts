// Inline markdown (emphasis, code, links, math, …) rendered to plain DOM, for widgets
// that replace markdown source: tables and the table of contents.

import type { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { renderMath } from "./math";

/** A lezer syntax node (avoids a direct @lezer/common dependency). */
export type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;

export type Inline = string | { tag: string; cls?: string; children: Inline[]; tex?: string };

const SKIP = new Set([
  "EmphasisMark",
  "StrikethroughMark",
  "CodeMark",
  "LinkMark",
  "URL",
  "LinkTitle",
  "LinkLabel",
  "HeaderMark",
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
export function inline(state: EditorState, node: SyntaxNode, from: number, to: number): Inline[] {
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
    if (c.name === "InlineMath") {
      out.push({ tag: "span", cls: "cm-math", children: [], tex: state.doc.sliceString(c.from + 1, c.to - 1) });
      continue;
    }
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

export function inlineDOM(items: Inline[], parent: HTMLElement) {
  for (const it of items) {
    if (typeof it === "string") parent.append(it);
    else {
      const el = document.createElement(it.tag);
      if (it.cls) el.className = it.cls;
      if (it.tex !== undefined) renderMath(el, it.tex, false);
      else inlineDOM(it.children, el);
      parent.append(el);
    }
  }
}
