// TeX math rendered with KaTeX. Inline `$…$` is replaced in the live preview
// (see livePreview.ts) while the cursor is off its line; `$$…$$` blocks are
// replaced by the rendered formula except while the cursor is inside them.
// Block-level replacements must come from a state field, not a view plugin.

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import katex from "katex";
import "katex/dist/katex.min.css";
import { focusField, focusTracking } from "./editorFocus";

const heights = new Map<string, number>();

/** Render TeX into `el`; errors show as the source in red, with the message as tooltip. */
export function renderMath(el: HTMLElement, tex: string, display: boolean) {
  katex.render(tex, el, {
    displayMode: display,
    throwOnError: false,
    errorColor: "var(--c-invalid)",
    output: "htmlAndMathml",
  });
}

export class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
  ) {
    super();
  }
  eq(other: MathWidget) {
    return other.tex === this.tex && other.display === this.display;
  }
  get estimatedHeight() {
    return this.display ? (heights.get(this.tex) ?? 60) : -1;
  }
  toDOM(view: EditorView) {
    const el = document.createElement(this.display ? "div" : "span");
    el.className = this.display ? "cm-math cm-math-block" : "cm-math";
    renderMath(el, this.tex, this.display);
    if (this.display)
      requestAnimationFrame(() => {
        heights.set(this.tex, el.offsetHeight);
        view.requestMeasure();
      });
    // Click: put the cursor into the source so it can be edited.
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(el);
      let anchor = pos + 1; // inline: just after the opening $
      if (this.display) {
        const line = view.state.doc.lineAt(pos);
        // `$$` alone on its line: start of the TeX on the next line;
        // `$$…$$` on one line: just after the opening `$$`
        const open = line.text.indexOf("$$");
        anchor = line.text.trim() === "$$" ? Math.min(line.to + 1, view.state.doc.length) : line.from + open + 2;
      }
      view.dispatch({ selection: { anchor } });
      view.focus();
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

/** The TeX of a `$$` block: what lies between its marks. */
function blockTex(state: EditorState, from: number, to: number, marks: { from: number; to: number }[]) {
  const a = marks[0]?.to ?? from;
  const b = marks.length > 1 ? marks[marks.length - 1].from : to;
  return state.doc.sliceString(a, b).trim();
}

const srcLine = Decoration.line({ class: "cm-math-src cm-math-src-block" });

function build(state: EditorState): DecorationSet {
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
  const doc = state.doc;
  const focused = state.field(focusField);
  const out: Range<Decoration>[] = [];
  tree.iterate({
    enter(node) {
      if (node.name !== "BlockMath") return;
      const first = doc.lineAt(node.from);
      const last = doc.lineAt(node.to);
      const editing = focused && state.selection.ranges.some((r) => r.from <= last.to && r.to >= first.from);
      const marks = node.node.getChildren("BlockMathMark");
      const tex = blockTex(state, node.from, node.to, marks);
      if (editing || !tex || marks.length < 2) {
        // being edited, empty, or not closed yet: show the source
        for (let l = first.number; l <= last.number; l++) out.push(srcLine.range(doc.line(l).from));
      } else {
        out.push(Decoration.replace({ widget: new MathWidget(tex, true), block: true }).range(first.from, last.to));
      }
      return false;
    },
  });
  return Decoration.set(out, true);
}

const mathField = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update(deco, tr) {
    if (tr.docChanged || tr.selection || tr.effects.length > 0 || syntaxTree(tr.startState) !== syntaxTree(tr.state))
      return build(tr.state);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const mathBlocks = [focusTracking, mathField];
