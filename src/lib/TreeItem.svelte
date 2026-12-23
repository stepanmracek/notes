<script lang="ts">
  import Self from "./TreeItem.svelte";
  import NameInput from "./NameInput.svelte";
  import type { TreeNode } from "./api";
  import { canDrop, type TreeCtx } from "./tree";

  let { node, depth, ctx }: { node: TreeNode; depth: number; ctx: TreeCtx } = $props();

  const hasChildren = $derived(node.children.length > 0);
  const expanded = $derived(ctx.expanded.has(node.id));
  const renaming = $derived(ctx.editing?.kind === "rename" && ctx.editing.id === node.id);
  const addingHere = $derived(ctx.editing?.kind === "new" && ctx.editing.parent === node.id);

  let hoverTimer: ReturnType<typeof setTimeout> | undefined;

  function onDragOver(e: DragEvent) {
    e.stopPropagation();
    if (!canDrop(ctx.dragId, node.id)) {
      if (ctx.dropTarget === node.id) ctx.dropTarget = null;
      return;
    }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    if (ctx.dropTarget !== node.id) {
      ctx.dropTarget = node.id;
      clearTimeout(hoverTimer);
      if (hasChildren && !expanded) {
        hoverTimer = setTimeout(() => {
          if (ctx.dropTarget === node.id) ctx.expanded.add(node.id);
        }, 700);
      }
    }
  }
</script>

{#if renaming}
  <NameInput
    value={node.name}
    {depth}
    oncommit={(v) => ctx.commitRename(node.id, v)}
    oncancel={() => ctx.cancelEdit()}
  />
{:else}
  <div
    class={[
      "row",
      { selected: ctx.selected === node.id, drop: ctx.dropTarget === node.id, dragging: ctx.dragId === node.id },
    ]}
    style="padding-left: {depth * 14 + 4}px"
    role="treeitem"
    aria-selected={ctx.selected === node.id}
    aria-expanded={hasChildren ? expanded : undefined}
    tabindex="-1"
    draggable="true"
    onclick={() => ctx.open(node.id)}
    ondblclick={() => ctx.startRename(node.id)}
    onkeydown={() => {}}
    oncontextmenu={(e) => ctx.menu(e, node.id)}
    ondragstart={(e) => {
      ctx.dragId = node.id;
      e.dataTransfer?.setData("application/x-notes-node", node.id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    }}
    ondragend={() => {
      ctx.dragId = null;
      ctx.dropTarget = null;
    }}
    ondragover={onDragOver}
    ondrop={(e) => {
      e.preventDefault();
      e.stopPropagation();
      clearTimeout(hoverTimer);
      const id = ctx.dragId;
      ctx.dragId = null;
      ctx.dropTarget = null;
      if (id !== null && canDrop(id, node.id)) ctx.move(id, node.id);
    }}
  >
    <span
      class={["chev", { open: expanded, hidden: !hasChildren }]}
      role="button"
      tabindex="-1"
      onkeydown={() => {}}
      onclick={(e) => {
        e.stopPropagation();
        ctx.toggle(node.id);
      }}>›</span
    >
    <span class="name">{node.name}</span>
    <button
      class="add"
      title="New note inside"
      onclick={(e) => {
        e.stopPropagation();
        ctx.startNew(node.id);
      }}>+</button
    >
  </div>
{/if}

{#if expanded || addingHere}
  {#each node.children as child (child.id)}
    <Self node={child} depth={depth + 1} {ctx} />
  {/each}
  {#if addingHere}
    <NameInput
      depth={depth + 1}
      oncommit={(v) => ctx.commitNew(node.id, v)}
      oncancel={() => ctx.cancelEdit()}
    />
  {/if}
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 26px;
    padding-right: 6px;
    border-radius: 5px;
    cursor: default;
    user-select: none;
    color: var(--fg-soft);
  }
  .row:hover {
    background: var(--hover);
  }
  .row.selected {
    background: var(--selected);
    color: var(--fg);
  }
  .row.drop {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .row.dragging {
    opacity: 0.4;
  }
  .chev {
    width: 16px;
    flex: none;
    text-align: center;
    color: var(--muted);
    transition: transform 0.12s;
    font-size: 14px;
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .chev.hidden {
    visibility: hidden;
  }
  .name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .add {
    visibility: hidden;
    border: none;
    background: none;
    color: var(--muted);
    font-size: 16px;
    line-height: 1;
    padding: 0 4px;
    border-radius: 4px;
    cursor: pointer;
  }
  .row:hover .add {
    visibility: visible;
  }
  .add:hover {
    color: var(--fg);
    background: var(--hover);
  }
</style>
