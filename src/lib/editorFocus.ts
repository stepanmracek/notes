// Whether the editor has focus, as state, so state fields can depend on it
// (unfocused, block widgets like diagrams and tables are always rendered).

import { StateEffect, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const setFocus = StateEffect.define<boolean>();

export const focusField = StateField.define<boolean>({
  create: () => false,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setFocus)) v = e.value;
    return v;
  },
});

export const focusTracking = [
  focusField,
  EditorView.focusChangeEffect.of((_state, focusing) => setFocus.of(focusing)),
];
