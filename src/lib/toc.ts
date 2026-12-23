// A paragraph that is just `[TOC]` is replaced by a table of contents: the
// note's headings, indented by level. Clicking one moves the cursor to it.
// While the cursor is on the `[TOC]` line, the text is shown for editing.
// Block-level replacements must come from a state field, not a view plugin.

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { focusField, focusTracking } from "./editorFocus";
import { type Inline, inline, inlineDOM, type SyntaxNode } from "./inline";

interface Heading {
  level: number;
  content: Inline[];
  /** Where the heading's line starts. */
  from: number;
}

const HEADING = /^(?:ATX|Setext)Heading(\d)$/;
const TOC = /^\s*\[toc\]\s*$/i;

/** Drop leading/trailing whitespace (the space after `#`, a Setext newline). */
function trim(items: Inline[]): Inline[] {
  const out = items.slice();
  if (typeof out[0] === "string") out[0] = out[0].trimStart();
  const last = out.length - 1;
  if (typeof out[last] === "string") out[last] = (out[last] as string).replace(/\s*\n[\s\S]*$/, "").trimEnd();
  return out.filter((x) => x !== "");
}

function scan(state: EditorState) {
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
  const headings: Heading[] = [];
  const tocs: SyntaxNode[] = [];
  tree.iterate({
    enter(node) {
      const h = HEADING.exec(node.name);
      if (h) {
        const content = trim(inline(state, node.node, node.from, node.to));
        if (content.length) headings.push({ level: Number(h[1]), content, from: node.from });
        return false;
      }
      if (node.name === "Paragraph") {
        if (TOC.test(state.doc.sliceString(node.from, node.to))) tocs.push(node.node);
        return false;
      }
      // only block-level nodes can hold headings or a [TOC] paragraph
      if (node.name === "FencedCode" || node.name === "CodeBlock" || node.name === "Table") return false;
    },
  });
  return { headings, tocs };
}

class TocWidget extends WidgetType {
  private readonly key: string;
  constructor(readonly headings: Heading[]) {
    super();
    // positions are left out: the widget is kept while only they change
    this.key = JSON.stringify(headings.map((h) => [h.level, h.content]));
  }
  eq(other: TocWidget) {
    return other.key === this.key;
  }
  get estimatedHeight() {
    return Math.max(1, this.headings.length) * 27 + 16;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("nav");
    wrap.className = "cm-toc";
    if (!this.headings.length) {
      wrap.classList.add("cm-toc-empty");
      wrap.textContent = "Table of contents: no headings yet";
    }
    const min = Math.min(...this.headings.map((h) => h.level));
    this.headings.forEach((h, i) => {
      const item = document.createElement("div");
      item.className = "cm-toc-item";
      item.style.paddingLeft = `${(h.level - min) * 1.25}em`;
      item.dataset.index = String(i);
      const label = document.createElement("span");
      label.className = "cm-toc-link";
      inlineDOM(h.content, label);
      item.append(label);
      wrap.append(item);
    });

    wrap.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const item = (e.target as HTMLElement).closest<HTMLElement>(".cm-toc-item");
      let anchor: number;
      if (item) {
        // look the heading up now: positions may have moved since toDOM
        const h = scan(view.state).headings[Number(item.dataset.index)];
        if (!h) return;
        anchor = view.state.doc.lineAt(h.from).to;
      } else {
        // a click beside the entries edits the [TOC] line itself
        anchor = view.state.doc.lineAt(view.posAtDOM(wrap)).to;
      }
      view.dispatch({
        selection: { anchor },
        effects: EditorView.scrollIntoView(anchor, { y: "start", yMargin: 48 }),
      });
      view.focus();
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

function build(state: EditorState): DecorationSet {
  const { headings, tocs } = scan(state);
  if (!tocs.length) return Decoration.none;
  const doc = state.doc;
  const focused = state.field(focusField);
  const out: Range<Decoration>[] = [];
  for (const node of tocs) {
    const first = doc.lineAt(node.from);
    const last = doc.lineAt(node.to);
    if (focused && state.selection.ranges.some((r) => r.from <= last.to && r.to >= first.from)) continue;
    out.push(Decoration.replace({ widget: new TocWidget(headings), block: true }).range(first.from, last.to));
  }
  return Decoration.set(out);
}

const tocField = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update(deco, tr) {
    if (tr.docChanged || tr.selection || tr.effects.length > 0 || syntaxTree(tr.startState) !== syntaxTree(tr.state))
      return build(tr.state);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const tableOfContents = [focusTracking, tocField];
