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
      {wsName}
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
