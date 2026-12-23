// ```mermaid code blocks are replaced by the rendered diagram, except while the
// cursor is inside the block (then the code is shown for editing).
// Block-level replacements must come from a state field, not a view plugin.

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";

type MermaidApi = typeof import("mermaid").default;

let api: Promise<MermaidApi> | null = null;
let counter = 0;
const cache = new Map<string, { svg?: string; error?: string; height?: number }>();

function loadMermaid(): Promise<MermaidApi> {
  // Loaded only when a note contains a diagram: the library is large.
  api ??= import("mermaid").then(({ default: m }) => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    m.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default" });
    return m;
  });
  return api;
}

async function render(code: string) {
  const hit = cache.get(code);
  if (hit) return hit;
  let result: { svg?: string; error?: string };
  try {
    const m = await loadMermaid();
    const { svg } = await m.render(`mermaid-${counter++}`, code);
    result = { svg };
  } catch (e) {
    result = { error: e instanceof Error ? e.message : String(e) };
  }
  cache.set(code, result);
  return result;
}

class MermaidWidget extends WidgetType {
  constructor(readonly code: string) {
    super();
  }
  eq(other: MermaidWidget) {
    return other.code === this.code;
  }
  get estimatedHeight() {
    return cache.get(this.code)?.height ?? 160;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-mermaid";
    wrap.title = "Click to edit the diagram";
    const show = (r: { svg?: string; error?: string }) => {
      if (r.svg) wrap.innerHTML = r.svg;
      else {
        wrap.classList.add("cm-mermaid-error");
        wrap.textContent = `Mermaid: ${r.error}`;
      }
      requestAnimationFrame(() => {
        const c = cache.get(this.code);
        if (c) c.height = wrap.offsetHeight;
        view.requestMeasure();
      });
    };
    const hit = cache.get(this.code);
    if (hit) show(hit);
    else {
      wrap.classList.add("cm-mermaid-loading");
      wrap.textContent = "Rendering diagram…";
      render(this.code).then((r) => {
        wrap.classList.remove("cm-mermaid-loading");
        show(r);
      });
    }
    // Click: put the cursor into the block so its code shows up.
    wrap.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(wrap);
      const line = view.state.doc.lineAt(pos);
      const next = Math.min(line.to + 1, view.state.doc.length);
      view.dispatch({ selection: { anchor: next } });
      view.focus();
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

// Whether the editor has focus: unfocused, every diagram is rendered.
const setFocus = StateEffect.define<boolean>();
const focusField = StateField.define<boolean>({
  create: () => false,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setFocus)) v = e.value;
    return v;
  },
});

function build(state: EditorState): DecorationSet {
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
  const doc = state.doc;
  const focused = state.field(focusField);
  const out: Range<Decoration>[] = [];
  tree.iterate({
    enter(node) {
      if (node.name !== "FencedCode") return;
      const info = node.node.getChild("CodeInfo");
      if (!info || doc.sliceString(info.from, info.to).trim().toLowerCase() !== "mermaid") return false;
      const first = doc.lineAt(node.from);
      const last = doc.lineAt(node.to);
      // Only complete blocks with a closing fence.
      if (last.number <= first.number || !/^\s*(```|~~~)\s*$/.test(last.text)) return false;
      if (focused && state.selection.ranges.some((r) => r.from <= last.to && r.to >= first.from)) return false;
      const code = last.number - first.number > 1 ? doc.sliceString(first.to + 1, last.from - 1) : "";
      if (!code.trim()) return false;
      out.push(Decoration.replace({ widget: new MermaidWidget(code), block: true }).range(first.from, last.to));
      return false;
    },
  });
  return Decoration.set(out);
}

const mermaidField = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update(deco, tr) {
    if (tr.docChanged || tr.selection || tr.effects.length > 0 || syntaxTree(tr.startState) !== syntaxTree(tr.state))
      return build(tr.state);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const mermaidDiagrams = [
  focusField,
  mermaidField,
  EditorView.focusChangeEffect.of((_state, focusing) => setFocus.of(focusing)),
];
