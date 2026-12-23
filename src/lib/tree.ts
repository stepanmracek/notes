import type { SvelteSet } from "svelte/reactivity";

export type Editing = { kind: "new"; parent: string } | { kind: "rename"; id: string } | null;

/** Shared state and actions for the tree view, owned by the page. */
export interface TreeCtx {
  selected: string | null;
  expanded: SvelteSet<string>;
  editing: Editing;
  dragId: string | null;
  dropTarget: string | null;
  open(id: string): void;
  toggle(id: string): void;
  startNew(parent: string): void;
  startRename(id: string): void;
  commitNew(parent: string, name: string): void;
  commitRename(id: string, name: string): void;
  cancelEdit(): void;
  remove(id: string): void;
  move(id: string, parent: string): void;
  menu(e: MouseEvent, id: string): void;
}

/** A node may be dropped onto `target` unless that is itself, a descendant, or its current parent. */
export function canDrop(dragId: string | null, target: string): boolean {
  if (dragId === null) return false;
  if (target === dragId || target.startsWith(dragId + "/")) return false;
  const parent = dragId.includes("/") ? dragId.slice(0, dragId.lastIndexOf("/")) : "";
  return parent !== target;
}
