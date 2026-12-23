// Local images in the live preview: ![alt](file.png) is resolved against the
// note's folder and loaded through Tauri's asset:// protocol.

import { convertFileSrc } from "@tauri-apps/api/core";
import { Facet } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";

export interface ImageBase {
  /** Absolute folder that relative links resolve against. */
  dir: string;
  /** Absolute workspace root; links starting with "/" resolve against it. */
  root: string;
}

export const imageBase = Facet.define<ImageBase, ImageBase | null>({
  combine: (v) => v[0] ?? null,
});

/** Anything with a URL scheme (https:, data:, file: …) is not a local image. */
export function isExternal(src: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(src);
}

function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return "/" + out.join("/");
}

export function resolveImage(base: ImageBase, src: string): string {
  let s = src.trim().replace(/^<(.*)>$/, "$1");
  try {
    s = decodeURI(s);
  } catch {
    /* keep as typed */
  }
  return normalize(s.startsWith("/") ? base.root + "/" + s : base.dir + "/" + s);
}

export class ImageWidget extends WidgetType {
  constructor(
    readonly path: string,
    readonly alt: string,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return other.path === this.path && other.alt === this.alt;
  }
  get estimatedHeight() {
    return 200;
  }
  toDOM(view: EditorView) {
    // The outer element must stay in place: CodeMirror would read a replaced
    // widget root as typed text. Only its children change.
    const wrap = document.createElement("span");
    wrap.className = "cm-image-wrap";
    const img = document.createElement("img");
    img.className = "cm-image";
    img.alt = this.alt;
    img.draggable = false;
    img.src = convertFileSrc(this.path);
    img.onload = () => view.requestMeasure();
    img.onerror = () => {
      const s = document.createElement("span");
      s.className = "cm-image-missing";
      s.textContent = `Image not found: ${this.path.slice(this.path.lastIndexOf("/") + 1)}`;
      wrap.replaceChildren(s);
      view.requestMeasure();
    };
    wrap.appendChild(img);
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

// ------------------------------------------------------------ paste / drop

const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/bmp": "bmp",
  "image/avif": "avif",
};

function imageFiles(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files: File[] = [];
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind === "file" && item.type in MIME_EXT) {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  if (files.length === 0) for (const f of Array.from(dt.files ?? [])) if (f.type in MIME_EXT) files.push(f);
  return files;
}

function timestampName(ext: string, i: number): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `image-${stamp}${i ? "-" + i : ""}.${ext}`;
}

/** Saves the image and returns the file name to link to, or null on failure. */
export type SaveImage = (data: Uint8Array, name: string) => Promise<string | null>;

async function insertImages(view: EditorView, files: File[], pos: number, pasted: boolean, save: SaveImage) {
  const links: string[] = [];
  for (const [i, f] of files.entries()) {
    const ext = MIME_EXT[f.type];
    // Pasted screenshots are usually called "image.png": give them a unique, dated name.
    const name = pasted || !f.name ? timestampName(ext, i) : f.name;
    const file = await save(new Uint8Array(await f.arrayBuffer()), name);
    if (file) links.push(`![](${file.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29")})`);
  }
  if (links.length === 0) return;
  const at = Math.min(pos, view.state.doc.length);
  // Images go on their own line.
  const line = view.state.doc.lineAt(at);
  const before = at > line.from ? "\n" : "";
  const after = at < line.to ? "\n" : "";
  const insert = before + links.join("\n") + after;
  view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length } });
  view.focus();
}

/** Paste or drop image files into the editor. */
export function imageInput(save: SaveImage) {
  return EditorView.domEventHandlers({
    paste(e, view) {
      const files = imageFiles(e.clipboardData);
      if (files.length === 0) return false;
      e.preventDefault();
      insertImages(view, files, view.state.selection.main.head, true, save);
      return true;
    },
    drop(e, view) {
      // Notes dragged from the tree must not be dropped into the text.
      if (e.dataTransfer?.types.includes("application/x-notes-node")) {
        e.preventDefault();
        return true;
      }
      const files = imageFiles(e.dataTransfer);
      if (files.length === 0) return false;
      e.preventDefault();
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
      insertImages(view, files, pos, false, save);
      return true;
    },
  });
}
