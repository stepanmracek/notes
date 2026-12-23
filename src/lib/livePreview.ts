// Obsidian-style live preview: markdown syntax is hidden on lines the cursor
// is not on, task markers become clickable checkboxes, bullets become dots,
// inline $math$ is rendered.

import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { ImageWidget, imageBase, isExternal, resolveImage } from "./images";
import { MathWidget } from "./math";

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  toDOM() {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-task-box";
    box.checked = this.checked;
    box.tabIndex = -1;
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

class BulletWidget extends WidgetType {
  constructor(readonly level: number) {
    super();
  }
  eq(other: BulletWidget) {
    return other.level === this.level;
  }
  toDOM() {
    const s = document.createElement("span");
    s.className = "cm-bullet";
    s.textContent = ["•", "◦", "▪"][this.level % 3];
    return s;
  }
}

class RuleWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const s = document.createElement("span");
    s.className = "cm-hr";
    return s;
  }
}

const hide = Decoration.replace({});
const lineDeco = (cls: string) => Decoration.line({ class: cls });

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const out: Range<Decoration>[] = [];

  // Lines touched by a selection show raw markdown (only while focused).
  const active = new Set<number>();
  if (view.hasFocus) {
    for (const r of state.selection.ranges) {
      const a = doc.lineAt(r.from).number;
      const b = doc.lineAt(r.to).number;
      for (let l = a; l <= b; l++) active.add(l);
    }
  }
  const isActive = (pos: number) => active.has(doc.lineAt(pos).number);
  const selTouches = (from: number, to: number) =>
    view.hasFocus && state.selection.ranges.some((r) => r.from <= to && r.to >= from);

  // Hide [from, to) plus one following space, if any and on the same line.
  const hideWithSpace = (from: number, to: number) => {
    const line = doc.lineAt(from);
    let end = to;
    if (end < line.to && doc.sliceString(end, end + 1) === " ") end++;
    if (end > from) out.push(hide.range(from, end));
  };

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;

        const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name);
        if (heading) {
          const line = doc.lineAt(node.from);
          out.push(lineDeco(`cm-h cm-h${heading[1]}`).range(line.from));
          return;
        }

        switch (name) {
          case "HeaderMark": {
            if (node.node.parent?.name.startsWith("ATX") && !isActive(node.from)) {
              const line = doc.lineAt(node.from);
              if (node.from === line.from || /^\s*$/.test(doc.sliceString(line.from, node.from))) {
                hideWithSpace(node.from, node.to);
              } else {
                // closing ### sequence: hide it with the space before
                let start = node.from;
                while (start > line.from && doc.sliceString(start - 1, start) === " ") start--;
                out.push(hide.range(start, node.to));
              }
            }
            return;
          }

          case "EmphasisMark":
          case "StrikethroughMark":
            if (!isActive(node.from)) out.push(hide.range(node.from, node.to));
            return;

          case "CodeMark":
            if (node.node.parent?.name === "InlineCode" && !isActive(node.from))
              out.push(hide.range(node.from, node.to));
            return;

          case "InlineCode":
            out.push(Decoration.mark({ class: "cm-inline-code" }).range(node.from, node.to));
            return;

          case "FencedCode":
          case "CodeBlock": {
            const first = doc.lineAt(node.from).number;
            const last = doc.lineAt(node.to).number;
            for (let l = first; l <= last; l++) {
              const line = doc.line(l);
              let cls = "cm-codeblock";
              if (l === first) cls += " cm-codeblock-first";
              if (l === last) cls += " cm-codeblock-last";
              if (name === "FencedCode" && (l === first || l === last) && /^\s*(```|~~~)/.test(line.text))
                cls += " cm-fence";
              out.push(lineDeco(cls).range(line.from));
            }
            return false; // don't descend: keep fence marks visible
          }

          case "Blockquote": {
            const first = doc.lineAt(node.from).number;
            const last = doc.lineAt(node.to).number;
            for (let l = first; l <= last; l++) out.push(lineDeco("cm-quote").range(doc.line(l).from));
            return;
          }

          case "QuoteMark":
            if (!isActive(node.from)) hideWithSpace(node.from, node.to);
            return;

          case "ListMark": {
            const item = node.node.parent;
            const list = item?.parent;
            if (!item || !list || isActive(node.from)) return;
            const isTask = item.getChild("Task") !== null;
            if (list.name === "BulletList") {
              if (isTask) hideWithSpace(node.from, node.to);
              else {
                let level = 0;
                for (let p = list.parent; p; p = p.parent) if (p.name === "BulletList") level++;
                out.push(
                  Decoration.replace({ widget: new BulletWidget(level) }).range(node.from, node.to),
                );
              }
            } else {
              out.push(Decoration.mark({ class: "cm-ordered-mark" }).range(node.from, node.to));
            }
            return;
          }

          case "TaskMarker": {
            const checked = /\[[xX]\]/.test(doc.sliceString(node.from, node.to));
            if (!selTouches(node.from, node.to)) {
              out.push(
                Decoration.replace({ widget: new CheckboxWidget(checked) }).range(node.from, node.to),
              );
            }
            const task = node.node.parent;
            let textStart = node.to;
            while (task && textStart < task.to && doc.sliceString(textStart, textStart + 1) === " ") textStart++;
            if (checked && task && task.to > textStart)
              out.push(Decoration.mark({ class: "cm-task-done" }).range(textStart, task.to));
            return;
          }

          case "Link": {
            if (isActive(node.from)) return;
            const marks = node.node.getChildren("LinkMark");
            if (marks.length < 2) return;
            // [text](url "title") -> hide everything but `text`
            out.push(hide.range(marks[0].from, marks[0].to));
            const url = node.node.getChild("URL");
            const title = url ? `${doc.sliceString(url.from, url.to)}\nCtrl+click to open` : undefined;
            out.push(
              Decoration.mark({ class: "cm-link-text", attributes: title ? { title } : undefined }).range(
                marks[0].to,
                marks[1].from,
              ),
            );
            const end = marks[marks.length - 1].to;
            if (end > marks[1].from) out.push(hide.range(marks[1].from, end));
            return false;
          }

          case "Image": {
            const base = state.facet(imageBase);
            const url = node.node.getChild("URL");
            const marks = node.node.getChildren("LinkMark");
            if (!base || !url) return false;
            const src = doc.sliceString(url.from, url.to);
            if (isExternal(src)) return false; // local images only
            const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : "";
            const widget = new ImageWidget(resolveImage(base, src), alt);
            // While editing the line, keep the markdown and show the image after it.
            if (isActive(node.from)) out.push(Decoration.widget({ widget, side: 1 }).range(node.to));
            else out.push(Decoration.replace({ widget }).range(node.from, node.to));
            return false;
          }

          case "InlineMath": {
            const tex = doc.sliceString(node.from + 1, node.to - 1);
            if (isActive(node.from) || isActive(node.to))
              out.push(Decoration.mark({ class: "cm-math-src" }).range(node.from, node.to));
            else out.push(Decoration.replace({ widget: new MathWidget(tex, false) }).range(node.from, node.to));
            return false;
          }

          case "HorizontalRule":
            if (!isActive(node.from))
              out.push(Decoration.replace({ widget: new RuleWidget() }).range(node.from, node.to));
            return;
        }
      },
    });
  }
  return Decoration.set(out, true);
}

function toggleTask(view: EditorView, pos: number): boolean {
  const before = view.state.doc.sliceString(pos, pos + 3);
  let insert: string;
  if (/^\[[xX]\]$/.test(before)) insert = "[ ]";
  else if (before === "[ ]") insert = "[x]";
  else return false;
  view.dispatch({ changes: { from: pos, to: pos + 3, insert } });
  return true;
}

export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        u.focusChanged ||
        u.startState.facet(imageBase) !== u.state.facet(imageBase) ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      ) {
        this.decorations = build(u.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
    eventHandlers: {
      mousedown(e, view) {
        const t = e.target as HTMLElement;
        if (t.nodeName === "INPUT" && t.classList.contains("cm-task-box")) {
          e.preventDefault();
          return toggleTask(view, view.posAtDOM(t));
        }
        return false;
      },
    },
  },
);
