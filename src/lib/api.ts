import { invoke } from "@tauri-apps/api/core";

export interface TreeNode {
  id: string;
  name: string;
  children: TreeNode[];
}

export interface NoteText {
  id: string;
  text: string;
}

export const api = {
  getWorkspace: () => invoke<string | null>("get_workspace"),
  setWorkspace: (path: string) => invoke<void>("set_workspace", { path }),
  listTree: () => invoke<TreeNode[]>("list_tree"),
  readNote: (id: string) => invoke<string>("read_note", { id }),
  /** Every note with its text, for full-text search. */
  readAllNotes: () => invoke<NoteText[]>("read_all_notes"),
  writeNote: (id: string, content: string) => invoke<void>("write_note", { id, content }),
  createNote: (parent: string, name: string) => invoke<string>("create_note", { parent, name }),
  renameNote: (id: string, name: string) => invoke<string>("rename_note", { id, name }),
  moveNote: (id: string, parent: string) => invoke<string>("move_note", { id, parent }),
  deleteNote: (id: string) => invoke<void>("delete_note", { id }),
  noteDir: (id: string) => invoke<string>("note_dir", { id }),
  /** Store an image next to the note; returns the file name to link to. */
  saveAttachment: (id: string, name: string, data: Uint8Array) =>
    invoke<string>("save_attachment", data, {
      headers: { "x-note-id": encodeURIComponent(id), "x-file-name": encodeURIComponent(name) },
    }),
};

export function parentOf(id: string): string {
  const i = id.lastIndexOf("/");
  return i < 0 ? "" : id.slice(0, i);
}

export function nameOf(id: string): string {
  return id.slice(id.lastIndexOf("/") + 1);
}

/** Rewrite `id` if it lies at or below `from`, which was moved to `to`. */
export function remapId(id: string, from: string, to: string): string {
  if (id === from) return to;
  if (id.startsWith(from + "/")) return to + id.slice(from.length);
  return id;
}

export function findNode(nodes: TreeNode[], id: string): TreeNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (id.startsWith(n.id + "/")) return findNode(n.children, id);
  }
  return null;
}
