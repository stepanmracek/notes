// Up/down arrows into block previews (math, diagrams, tables, [TOC]).
// CodeMirror moves over a block widget in one step, so the source behind it
// could only be reached with left/right. Here, when the cursor would jump over
// such a block, it lands on the block's first line (going down) or last line
// (going up) instead, which shows the source for editing.

import { Prec } from "@codemirror/state";
import { BlockType, type EditorView, keymap } from "@codemirror/view";

function enter(view: EditorView, forward: boolean): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const line = state.doc.lineAt(sel.head);
  if (forward ? line.number === state.doc.lines : line.number === 1) return false;
  const edge = forward ? line.to + 1 : line.from - 1; // first/last position of the neighbouring line
  const block = view.lineBlockAt(edge);
  if (block.type !== BlockType.WidgetRange || (forward ? block.from !== edge : block.to !== edge)) return false;
  // Only when the plain move would leave the current line (it may wrap) and skip the block.
  const moved = view.moveVertically(sel, forward);
  if (forward ? moved.head < block.to : moved.head > block.from) return false;
  const anchor = forward ? block.from : state.doc.lineAt(block.to).from;
  view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: "select" });
  return true;
}

export const blockNavigation = Prec.high(
  keymap.of([
    { key: "ArrowDown", run: (v) => enter(v, true) },
    { key: "ArrowUp", run: (v) => enter(v, false) },
  ]),
);
