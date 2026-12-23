<script lang="ts">
  import { search, type Indexed, type Result, type Segment } from "./search";

  let {
    query = $bindable(),
    getNotes,
    onreveal,
    onexit,
  }: {
    query: string;
    /** The notes to search, with the open note's unsaved text. */
    getNotes: () => Promise<Indexed[]>;
    /** Open note `id` and select [from, to) in it. */
    onreveal: (id: string, from: number, to: number) => void;
    /** Esc on an empty box: give focus back to the editor. */
    onexit: () => void;
  } = $props();

  let input = $state<HTMLInputElement>();
  let list = $state<HTMLDivElement>();
  let results = $state<Result[]>([]);
  let searched = $state(""); // the query `results` belong to
  let active = $state(0);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  const searching = $derived(query.trim() !== "");

  // Every result row in order (note, then its lines), for the arrow keys.
  const rows = $derived.by(() => {
    const out: { id: string; from: number; to: number }[] = [];
    const groups = results.map((r) => {
      const head = out.push({ id: r.id, from: r.from, to: r.to }) - 1;
      const snips = r.snippets.map((s) => out.push({ id: r.id, from: s.from, to: s.to }) - 1);
      return { r, head, snips };
    });
    return { out, groups };
  });

  async function run() {
    const q = query;
    const n = ++seq;
    if (!q.trim()) {
      results = [];
      searched = "";
      return;
    }
    const found = search(await getNotes(), q);
    if (n !== seq) return; // a newer search started meanwhile
    if (q !== searched) active = 0;
    results = found;
    searched = q;
  }

  /** Search again soon, e.g. after notes changed. */
  export function refresh(delay = 250) {
    clearTimeout(timer);
    if (searching) timer = setTimeout(run, delay);
    else {
      seq++;
      results = [];
      searched = "";
    }
  }

  export function focus() {
    input?.focus();
    input?.select();
  }

  $effect(() => {
    void query;
    refresh(120);
  });

  function choose(i: number) {
    const row = rows.out[i];
    if (!row) return;
    active = i;
    onreveal(row.id, row.from, row.to);
  }

  function move(by: number) {
    if (!rows.out.length) return;
    active = Math.max(0, Math.min(rows.out.length - 1, active + by));
    list?.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest" });
    choose(active);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (query) query = "";
      else onexit();
    }
  }
</script>

{#snippet text(segs: Segment[])}
  {#each segs as s, i (i)}{#if s.hit}<mark>{s.text}</mark>{:else}{s.text}{/if}{/each}
{/snippet}

<div class="box">
  <input
    bind:this={input}
    bind:value={query}
    {onkeydown}
    type="search"
    placeholder="Search notes"
    title="Search notes (Ctrl+Shift+F)"
    spellcheck="false"
    autocomplete="off"
  />
</div>

{#if searching}
  <div class="results" bind:this={list} role="listbox" aria-label="Search results">
    {#each rows.groups as g (g.r.id)}
      <button
        class={["row", "note", { active: active === g.head }]}
        data-row={g.head}
        role="option"
        aria-selected={active === g.head}
        tabindex="-1"
        onclick={() => choose(g.head)}
      >
        <span class="name">{@render text(g.r.title)}</span>
        {#if g.r.count}<span class="count">{g.r.count}</span>{/if}
        {#if g.r.path}<span class="path">{g.r.path}</span>{/if}
      </button>
      {#each g.r.snippets as s, i (i)}
        <button
          class={["row", "line", { active: active === g.snips[i] }]}
          data-row={g.snips[i]}
          role="option"
          aria-selected={active === g.snips[i]}
          tabindex="-1"
          onclick={() => choose(g.snips[i])}
        >
          {@render text(s.segments)}
        </button>
      {/each}
    {/each}
    {#if searched && !results.length}
      <p class="empty">No matches</p>
    {/if}
  </div>
{/if}

<style>
  .box {
    padding: 0 8px 8px;
  }
  input {
    width: 100%;
    box-sizing: border-box;
    font: inherit;
    color: var(--fg);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 5px 9px;
    outline: none;
  }
  input:focus {
    border-color: var(--accent);
  }
  input::placeholder {
    color: var(--muted);
  }
  .results {
    flex: 1;
    overflow-y: auto;
    padding: 0 6px 24px;
  }
  .row {
    display: block;
    width: 100%;
    text-align: left;
    font: inherit;
    color: var(--fg);
    background: none;
    border: none;
    border-radius: 5px;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row:hover {
    background: var(--hover);
  }
  .row.active {
    background: var(--selected);
  }
  .note {
    display: grid;
    grid-template-columns: 1fr auto;
    column-gap: 6px;
    margin-top: 6px;
    padding: 4px 8px;
    font-weight: 600;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .count {
    color: var(--muted);
    font-weight: 400;
    font-size: 12px;
  }
  .path {
    grid-column: 1 / -1;
    color: var(--muted);
    font-weight: 400;
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .line {
    padding: 2px 8px 2px 18px;
    color: var(--fg-soft);
    font-size: 12.5px;
  }
  mark {
    background: var(--search-hit);
    color: inherit;
    border-radius: 2px;
  }
  .empty {
    color: var(--muted);
    text-align: center;
    margin-top: 32px;
  }
</style>
