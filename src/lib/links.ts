// Ctrl+click (Cmd+click on macOS) on a link opens it: web links in the
// browser, links to other notes in the app. A plain click still just places the
// cursor, so links stay editable. While Ctrl is held, links show a hand cursor.

import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { isExternal } from "./images";

/**
 * The note a link points to, or null if it can't point to one.
 * `dir` is the folder of the note containing the link, relative to the notes
 * folder ("" at the top). Like image links, a link starting with `/` is
 * relative to the notes folder, anything else to the note's folder.
 * `Other.md`, `Other`, `Folder/index.md` and `Folder/` all work.
 */
export function noteIdForLink(dir: string, href: string): string | null {
  let s = href.trim().replace(/^<(.*)>$/, "$1");
  if (isExternal(s)) return null;
  s = s.replace(/[?#].*$/, ""); // #heading / ?query are not part of the path
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep as typed */
  }
  if (!s) return null;
  const parts: string[] = [];
  for (const p of (s.startsWith("/") ? s : `${dir}/${s}`).split("/")) {
    if (p === "" || p === ".") continue;
    if (p === "..") {
      if (!parts.length) return null; // outside the notes folder
      parts.pop();
    } else parts.push(p);
  }
  if (!parts.length) return null;
  const last = parts.length - 1;
  parts[last] = parts[last].replace(/\.md$/i, "");
  if (parts[last] === "index" && last > 0) parts.pop(); // a folder note's own document
  return parts.join("/") || null;
}

/** The target of the link at `pos`: a markdown link, `<autolink>` or bare URL. */
export function linkAt(state: EditorState, pos: number): string | null {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, side); n; n = n.parent) {
      if (n.name === "Link" || n.name === "Autolink") {
        const url = n.getChild("URL");
        return url ? state.doc.sliceString(url.from, url.to) : null;
      }
      if (n.name === "URL") return n.parent?.name === "Image" ? null : state.doc.sliceString(n.from, n.to);
      if (n.name === "Image" || n.name === "Paragraph" || n.name === "Document") break;
    }
  }
  return null;
}

const isMod = (e: MouseEvent | KeyboardEvent) => e.ctrlKey || e.metaKey;

/** `open` gets the link's target exactly as written in the note. */
export function linkClicks(open: (href: string) => void) {
  // Hand cursor over links while Ctrl/Cmd is held.
  const modClass = ViewPlugin.fromClass(
    class {
      private readonly onKey: (e: KeyboardEvent) => void;
      private readonly onBlur: () => void;
      constructor(readonly view: EditorView) {
        this.onKey = (e) => view.dom.classList.toggle("cm-mod-held", isMod(e));
        this.onBlur = () => view.dom.classList.remove("cm-mod-held");
        window.addEventListener("keydown", this.onKey);
        window.addEventListener("keyup", this.onKey);
        window.addEventListener("blur", this.onBlur);
      }
      destroy() {
        window.removeEventListener("keydown", this.onKey);
        window.removeEventListener("keyup", this.onKey);
        window.removeEventListener("blur", this.onBlur);
      }
    },
  );

  const clicks = EditorView.domEventHandlers({
    mousedown(e, view) {
      if (e.button !== 0 || !isMod(e)) return false;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      if (pos === null) return false;
      const href = linkAt(view.state, pos);
      if (!href) return false;
      e.preventDefault();
      open(href);
      return true;
    },
  });

  return [modClass, clicks];
}
