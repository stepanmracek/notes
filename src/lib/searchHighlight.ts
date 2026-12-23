// While a sidebar search is active, its matches are highlighted in the note,
// and the match chosen in the results stands out.

import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { findAll, fold, type Range } from "./search";

/** Folded terms to highlight ([] for none). */
export const setSearchTerms = StateEffect.define<string[]>();
/** The match chosen in the results (null for none). */
export const setCurrentMatch = StateEffect.define<Range | null>();

const hit = Decoration.mark({ class: "cm-search-hit" });
const currentHit = Decoration.mark({ class: "cm-search-hit cm-search-current" });

interface Value {
  terms: string[];
  current: Range | null;
  deco: DecorationSet;
}

function build(text: string, terms: string[], current: Range | null): DecorationSet {
  if (!terms.length) return Decoration.none;
  return Decoration.set(
    findAll(fold(text), terms).map((r) =>
      (current && r.from < current.to && r.to > current.from ? currentHit : hit).range(r.from, r.to),
    ),
  );
}

const field = StateField.define<Value>({
  create: () => ({ terms: [], current: null, deco: Decoration.none }),
  update(v, tr) {
    let { terms, current } = v;
    if (current && tr.docChanged)
      current = { from: tr.changes.mapPos(current.from, 1), to: tr.changes.mapPos(current.to, -1) };
    for (const e of tr.effects) {
      if (e.is(setSearchTerms)) terms = e.value;
      if (e.is(setCurrentMatch)) current = e.value;
    }
    if (!terms.length) current = null;
    if (terms !== v.terms || current !== v.current || (tr.docChanged && terms.length))
      return { terms, current, deco: build(tr.state.doc.toString(), terms, current) };
    return v;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

export const searchHighlight = field;
