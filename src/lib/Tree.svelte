<script lang="ts">
  import TreeItem from "./TreeItem.svelte";
  import NameInput from "./NameInput.svelte";
  import type { Snippet } from "svelte";
  import type { TreeNode } from "./api";
  import { canDrop, type TreeCtx } from "./tree";

  let {
    nodes,
    ctx,
    workspace,
    onchangeworkspace,
    search,
    searching = false,
  }: {
    nodes: TreeNode[];
    ctx: TreeCtx;
    workspace: string;
    onchangeworkspace: () => void;
    /** Rendered below the header (the search box and its results). */
    search?: Snippet;
    /** Hide the tree while search results are shown. */
    searching?: boolean;
  } = $props();

  const wsName = $derived(workspace.split(/[\\/]/).filter(Boolean).pop() ?? workspace);
  const addingRoot = $derived(ctx.editing?.kind === "new" && ctx.editing.parent === "");
</script>

<aside class="tree">
  <header>
    <button class="ws" title="{workspace}&#10;Click to open another folder" onclick={onchangeworkspace}>
      <svg class="folder closed" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M1.75 4.25v8a1 1 0 0 0 1 1h10.5a1 1 0 0 0 1-1v-6.5a1 1 0 0 0-1-1H8L6.5 3.25H2.75a1 1 0 0 0-1 1Z" />
      </svg>
      <svg class="folder open" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M1.75 12.25v-8a1 1 0 0 1 1-1H6.5L8 4.75h4.25a1 1 0 0 1 1 1v1.5" />
        <path d="M1.75 12.25 3.6 7.9a1 1 0 0 1 .92-.6h9.73a.75.75 0 0 1 .69 1.04l-1.6 3.84a1 1 0 0 1-.92.62H2.75a1 1 0 0 1-1-1Z" />
      </svg>
      <span class="ws-name">{wsName}</span>
    </button>
    <button class="icon" title="New note (Ctrl+N)" onclick={() => ctx.startNew("")}>+</button>
  </header>
  {@render search?.()}
  <div
    hidden={searching}
    class={["list", { drop: ctx.dropTarget === "" }]}
    role="tree"
    tabindex="-1"
    ondragover={(e) => {
      if (!canDrop(ctx.dragId, "")) return;
      e.preventDefault();
      ctx.dropTarget = "";
    }}
    ondragleave={(e) => {
      if (e.target === e.currentTarget && ctx.dropTarget === "") ctx.dropTarget = null;
    }}
    ondrop={(e) => {
      e.preventDefault();
      const id = ctx.dragId;
      ctx.dragId = null;
      ctx.dropTarget = null;
      if (id !== null && canDrop(id, "")) ctx.move(id, "");
    }}
  >
    {#each nodes as node (node.id)}
      <TreeItem {node} depth={0} {ctx} />
    {/each}
    {#if addingRoot}
      <NameInput depth={0} oncommit={(v) => ctx.commitNew("", v)} oncancel={() => ctx.cancelEdit()} />
    {/if}
    {#if nodes.length === 0 && !addingRoot}
      <p class="empty">No notes yet.<br /><button class="link" onclick={() => ctx.startNew("")}>Create one</button></p>
    {/if}
  </div>
</aside>

<style>
  .tree {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--panel);
    border-right: 1px solid var(--border);
    font-size: 13.5px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 10px 8px 6px 10px;
  }
  .ws {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    text-align: left;
    font: inherit;
    font-weight: 600;
    color: var(--fg-soft);
    background: none;
    border: none;
    padding: 4px 6px;
    border-radius: 5px;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ws-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .folder {
    flex: none;
    width: 16px;
    height: 16px;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.3;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .folder.open,
  .ws:hover .folder.closed {
    display: none;
  }
  .ws:hover .folder.open {
    display: block;
    stroke: var(--accent);
  }
  .ws:hover,
  .icon:hover {
    background: var(--hover);
    color: var(--fg);
  }
  .icon {
    border: none;
    background: none;
    color: var(--muted);
    font-size: 18px;
    line-height: 1;
    width: 26px;
    height: 26px;
    border-radius: 5px;
    cursor: pointer;
  }
  .list {
    flex: 1;
    overflow-y: auto;
    padding: 0 6px 24px;
    outline: none;
  }
  .list[hidden] {
    display: none;
  }
  .list.drop {
    box-shadow: inset 0 0 0 2px var(--accent);
    border-radius: 6px;
  }
  .empty {
    color: var(--muted);
    text-align: center;
    margin-top: 40px;
    line-height: 1.8;
  }
  .link {
    border: none;
    background: none;
    color: var(--accent);
    font: inherit;
    cursor: pointer;
    padding: 0;
  }
</style>
