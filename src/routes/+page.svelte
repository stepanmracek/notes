<script lang="ts">
  import { onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { open as openDialog, ask } from "@tauri-apps/plugin-dialog";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { api, findNode, nameOf, parentOf, remapId, type TreeNode } from "../lib/api";
  import type { TreeCtx } from "../lib/tree";
  import Tree from "../lib/Tree.svelte";
  import Editor from "../lib/Editor.svelte";
  import Search from "../lib/Search.svelte";
  import { indexNote, parseQuery, type Indexed } from "../lib/search";
  import { noteIdForLink } from "../lib/links";
  import { isExternal } from "../lib/images";

  const SAVE_DELAY = 400;

  let workspace = $state<string | null | undefined>(undefined); // undefined = loading
  let tree = $state<TreeNode[]>([]);
  let currentId = $state<string | null>(null);
  let editor = $state<Editor>();
  let error = $state<string | null>(null);
  let menu = $state<{ x: number; y: number; id: string } | null>(null);
  let sidebarWidth = $state(Number(localStorage.getItem("notes.sidebarWidth")) || 260);
  let sidebarHidden = $state(false);
  let query = $state("");
  let searchBox = $state<Search>();

  // Autosave bookkeeping
  let currentText = "";
  let noteDir: string | null = null; // folder the open note's image links resolve against
  let savedText = ""; // what we believe is on disk for currentId
  let dirty = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> = Promise.resolve();

  // ------------------------------------------------------------ helpers

  let errorTimer: ReturnType<typeof setTimeout> | undefined;
  function showError(e: unknown) {
    error = String(e);
    clearTimeout(errorTimer);
    errorTimer = setTimeout(() => (error = null), 5000);
  }

  const key = (what: string) => `notes.${what}:${workspace}`;

  function persistUi() {
    if (!workspace) return;
    localStorage.setItem(key("expanded"), JSON.stringify([...ctx.expanded]));
    if (currentId !== null) localStorage.setItem(key("last"), currentId);
    else localStorage.removeItem(key("last"));
  }

  function expandAncestors(id: string) {
    for (let p = parentOf(id); p !== ""; p = parentOf(p)) ctx.expanded.add(p);
  }

  // ------------------------------------------------------------ saving

  function onEditorChange(text: string) {
    if (currentId === null) return;
    currentText = text;
    dirty = true;
    searchBox?.refresh(400);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, SAVE_DELAY);
  }

  async function flush() {
    clearTimeout(saveTimer);
    if (dirty && currentId !== null) {
      const id = currentId;
      const text = currentText;
      dirty = false;
      savedText = text;
      saving = saving.then(() =>
        api.writeNote(id, text).catch((e) => {
          showError(e);
          if (id === currentId) dirty = true;
        }),
      );
    }
    await saving;
  }

  function discardPending() {
    clearTimeout(saveTimer);
    dirty = false;
  }

  // ------------------------------------------------------------ notes

  const baseFor = (dir: string | null) => (dir && workspace ? { dir, root: workspace } : null);

  /** Re-check the open note's folder (it changes on rename, move, or when it becomes a folder). */
  async function refreshNoteDir() {
    const id = currentId;
    if (id === null) return;
    const dir = await api.noteDir(id).catch(() => null);
    if (id !== currentId || dir === null || dir === noteDir) return;
    noteDir = dir;
    editor?.setImageBase(baseFor(dir));
  }

  /** Paste/drop: store the image next to the note, return the name to link to. */
  async function saveImage(data: Uint8Array, name: string): Promise<string | null> {
    const id = currentId;
    if (id === null) return null;
    try {
      await flush();
      const file = await api.saveAttachment(id, name, data);
      await refreshNoteDir();
      return file;
    } catch (e) {
      showError(e);
      return null;
    }
  }

  async function openNote(id: string, focus = false) {
    if (id === currentId) {
      if (focus) editor?.focus(true);
      return;
    }
    await flush();
    try {
      const text = await api.readNote(id);
      const dir = await api.noteDir(id).catch(() => null);
      currentId = id;
      noteDir = dir;
      ctx.selected = id;
      currentText = savedText = text;
      dirty = false;
      editor?.load(text, baseFor(dir));
      expandAncestors(id);
      persistUi();
      if (focus) editor?.focus(true);
    } catch (e) {
      showError(e);
    }
  }

  /** Ctrl+click on a link: web links in the browser, note links here. */
  async function openLink(href: string) {
    const target = href.trim().replace(/^<(.*)>$/, "$1");
    if (isExternal(target)) {
      if (!/^(https?|mailto|tel):/i.test(target)) return showError(`Can't open ${target}`);
      return openUrl(target).catch(showError);
    }
    // The open note's folder, relative to the notes folder.
    const dir = noteDir && workspace && noteDir.startsWith(workspace) ? noteDir.slice(workspace.length + 1) : "";
    const id = noteIdForLink(dir, target);
    if (id !== null && findNode(tree, id)) await openNote(id);
    else showError(`No note at ${target}`);
  }

  /** `persist`: remember that no note is open (not when just switching folders). */
  function closeNote(persist = true) {
    discardPending();
    currentId = null;
    ctx.selected = null;
    currentText = savedText = "";
    noteDir = null;
    editor?.load("", null);
    if (persist) persistUi();
  }

  async function reloadTree() {
    try {
      tree = await api.listTree();
    } catch (e) {
      showError(e);
    }
  }

  /** Called when files change on disk (by us or by someone else). */
  async function syncFromDisk() {
    await saving;
    allNotes = null;
    searchBox?.refresh();
    await reloadTree();
    const id = currentId;
    if (id === null) return;
    if (!findNode(tree, id)) {
      // Removed outside the app. Unsaved typing wins (it will recreate the file).
      if (!dirty) closeNote();
      return;
    }
    await refreshNoteDir();
    if (dirty) return;
    try {
      const disk = await api.readNote(id);
      if (id !== currentId || dirty) return;
      if (disk !== savedText && disk !== currentText) {
        currentText = savedText = disk;
        editor?.replace(disk);
      }
    } catch {
      /* ignore transient errors while files are moving */
    }
  }

  function remapAfterMove(from: string, to: string) {
    if (currentId !== null) {
      currentId = remapId(currentId, from, to);
      ctx.selected = currentId;
    }
    const exp = [...ctx.expanded];
    ctx.expanded.clear();
    for (const e of exp) ctx.expanded.add(remapId(e, from, to));
    persistUi();
  }

  // ------------------------------------------------------------ workspace

  async function loadWorkspace(ws: string) {
    workspace = ws;
    allNotes = null;
    query = "";
    // Don't persist here: that would overwrite the last note and expanded
    // folders saved for this folder before they are read back below.
    closeNote(false);
    ctx.expanded.clear();
    try {
      for (const e of JSON.parse(localStorage.getItem(key("expanded")) ?? "[]")) ctx.expanded.add(e);
    } catch {
      /* ignore */
    }
    await reloadTree();
    const last = localStorage.getItem(key("last"));
    if (last !== null && findNode(tree, last)) await openNote(last);
  }

  async function chooseWorkspace() {
    await flush();
    const dir = await openDialog({ directory: true, title: "Choose a folder for your notes" });
    if (typeof dir !== "string") return;
    try {
      await api.setWorkspace(dir);
      await loadWorkspace(dir);
    } catch (e) {
      showError(e);
    }
  }

  // ------------------------------------------------------------ search

  let allNotes: Indexed[] | null = null; // from disk; dropped when files change
  let openIndexed: Indexed | null = null; // the open note's unsaved text

  async function notesToSearch(): Promise<Indexed[]> {
    if (!allNotes) {
      await saving;
      allNotes = (await api.readAllNotes()).map((n) => indexNote(n.id, n.text));
    }
    const id = currentId;
    if (id === null) return allNotes;
    if (openIndexed?.id !== id || openIndexed.text !== currentText) openIndexed = indexNote(id, currentText);
    const open = openIndexed;
    return allNotes.map((n) => (n.id === id ? open : n));
  }

  async function revealMatch(id: string, from: number, to: number) {
    await openNote(id);
    if (currentId === id) editor?.reveal(from, to);
  }

  async function startSearch() {
    sidebarHidden = false;
    await tick();
    searchBox?.focus();
  }

  // Highlight the search in the open note while it's active.
  $effect(() => {
    editor?.setSearch(parseQuery(query));
  });

  // ------------------------------------------------------------ tree actions

  const ctx: TreeCtx = $state({
    selected: null,
    expanded: new SvelteSet<string>(),
    editing: null,
    dragId: null,
    dropTarget: null,

    open: (id: string) => openNote(id),
    toggle(id: string) {
      if (ctx.expanded.has(id)) ctx.expanded.delete(id);
      else ctx.expanded.add(id);
      persistUi();
    },
    startNew(parent: string) {
      menu = null;
      if (parent !== "") ctx.expanded.add(parent);
      ctx.editing = { kind: "new", parent };
    },
    startRename(id: string) {
      menu = null;
      ctx.editing = { kind: "rename", id };
    },
    cancelEdit() {
      ctx.editing = null;
    },
    async commitNew(parent: string, name: string) {
      ctx.editing = null;
      try {
        await flush();
        const id = await api.createNote(parent, name);
        if (parent !== "") ctx.expanded.add(parent);
        await reloadTree();
        await openNote(id, true);
      } catch (e) {
        showError(e);
      }
    },
    async commitRename(id: string, name: string) {
      ctx.editing = null;
      try {
        await flush();
        const newId = await api.renameNote(id, name);
        remapAfterMove(id, newId);
        await reloadTree();
        await refreshNoteDir();
      } catch (e) {
        showError(e);
      }
    },
    async move(id: string, parent: string) {
      try {
        await flush();
        const newId = await api.moveNote(id, parent);
        remapAfterMove(id, newId);
        if (parent !== "") ctx.expanded.add(parent);
        await reloadTree();
        await refreshNoteDir();
      } catch (e) {
        showError(e);
      }
    },
    async remove(id: string) {
      menu = null;
      const node = findNode(tree, id);
      const what = node && node.children.length > 0 ? `“${nameOf(id)}” and all notes inside it` : `“${nameOf(id)}”`;
      const ok = await ask(`Move ${what} to the trash?`, { title: "Delete note", kind: "warning", okLabel: "Delete", cancelLabel: "Cancel" });
      if (!ok) return;
      try {
        if (currentId !== null && (currentId === id || currentId.startsWith(id + "/"))) closeNote();
        else await flush();
        await api.deleteNote(id);
        await reloadTree();
      } catch (e) {
        showError(e);
      }
    },
    menu(e: MouseEvent, id: string) {
      e.preventDefault();
      menu = { x: e.clientX, y: e.clientY, id };
    },
  });

  // Remember which folders are expanded, whatever expanded them.
  $effect(() => {
    const list = [...ctx.expanded];
    if (workspace) localStorage.setItem(key("expanded"), JSON.stringify(list));
  });

  // ------------------------------------------------------------ lifecycle

  function onKey(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (!workspace) return;
    if (mod && e.shiftKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      startSearch();
    } else if (mod && e.key.toLowerCase() === "n") {
      e.preventDefault();
      sidebarHidden = false;
      ctx.startNew(currentId !== null ? parentOf(currentId) : "");
    } else if (mod && e.key === "\\") {
      e.preventDefault();
      sidebarHidden = !sidebarHidden;
    } else if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault(); // habit: saving is automatic
      flush();
    } else if (e.key === "F2" && currentId !== null) {
      e.preventDefault();
      sidebarHidden = false;
      ctx.startRename(currentId);
    } else if (e.key === "Escape") {
      menu = null;
    }
  }

  function startResize(e: PointerEvent) {
    const startX = e.clientX;
    const startW = sidebarWidth;
    const move = (ev: PointerEvent) => {
      sidebarWidth = Math.min(600, Math.max(160, startW + ev.clientX - startX));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      localStorage.setItem("notes.sidebarWidth", String(sidebarWidth));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  onMount(() => {
    const cleanups: (() => void)[] = [];
    let syncTimer: ReturnType<typeof setTimeout> | undefined;
    listen("fs-changed", () => {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(syncFromDisk, 100);
    }).then((u) => cleanups.push(u));
    getCurrentWindow()
      .onCloseRequested(async () => {
        await flush();
      })
      .then((u) => cleanups.push(u));
    const onBlur = () => flush();
    window.addEventListener("blur", onBlur);
    cleanups.push(() => window.removeEventListener("blur", onBlur));

    api.getWorkspace().then(async (ws) => {
      if (ws) await loadWorkspace(ws);
      else workspace = null;
    });
    return () => cleanups.forEach((c) => c());
  });
</script>

<svelte:window onkeydown={onKey} onclick={() => (menu = null)} />

{#if workspace === null}
  <div class="welcome">
    <h1>Notes</h1>
    <p>Choose a folder where your notes will live.<br />Every note is a markdown file inside it.</p>
    <button class="primary" onclick={chooseWorkspace}>Choose folder…</button>
  </div>
{:else if workspace !== undefined}
  <div class="app" style:grid-template-columns={sidebarHidden ? "1fr" : `${sidebarWidth}px auto 1fr`}>
    {#if !sidebarHidden}
      <div class="side">
        <Tree nodes={tree} {ctx} {workspace} onchangeworkspace={chooseWorkspace} searching={query.trim() !== ""}>
          {#snippet search()}
            <Search
              bind:this={searchBox}
              bind:query
              getNotes={notesToSearch}
              onreveal={revealMatch}
              onexit={() => editor?.focus()}
            />
          {/snippet}
        </Tree>
      </div>
      <div class="resizer" role="separator" onpointerdown={startResize}></div>
    {/if}
    <main>
      <div class={["editor-wrap", { hidden: currentId === null }]}>
        <Editor bind:this={editor} onchange={onEditorChange} onimage={saveImage} onlink={openLink} />
      </div>
      {#if currentId === null}
        <div class="placeholder">Select a note, or press Ctrl+N to create one.</div>
      {/if}
    </main>
  </div>
{/if}

{#if menu}
  <div class="menu" style="left: {menu.x}px; top: {menu.y}px" role="menu">
    <button role="menuitem" onclick={() => ctx.startNew(menu!.id)}>New note inside</button>
    <button role="menuitem" onclick={() => ctx.startRename(menu!.id)}>Rename</button>
    <hr />
    <button role="menuitem" class="danger" onclick={() => ctx.remove(menu!.id)}>Delete</button>
  </div>
{/if}

{#if error}
  <div class="toast" role="alert">{error}</div>
{/if}

<style>
  :global(:root) {
    --sans: system-ui, -apple-system, "Segoe UI", "Inter", "Cantarell", "Noto Sans", sans-serif;
    --mono: "JetBrains Mono", "Fira Code", "Cascadia Code", "Adwaita Mono", "DejaVu Sans Mono", "Liberation Mono", ui-monospace, monospace;
    --bg: #fdfdfc;
    --panel: #f5f5f3;
    --fg: #1f2328;
    --fg-soft: #4a4f57;
    --muted: #9198a1;
    --border: #e7e7e4;
    --border-strong: #d0d3d8;
    --hover: rgba(0, 0, 0, 0.045);
    --selected: rgba(0, 0, 0, 0.075);
    --accent: #3b6fd8;
    --selection: rgba(59, 111, 216, 0.2);
    --search-hit: rgba(255, 196, 0, 0.35);
    --search-current: rgba(255, 150, 0, 0.55);
    --search-current-border: rgba(214, 120, 0, 0.9);
    --code-bg: rgba(0, 0, 0, 0.045); /* translucent: the selection is drawn behind the text */
    --c-keyword: #a626a4;
    --c-string: #50a14f;
    --c-comment: #a0a1a7;
    --c-number: #c18401;
    --c-function: #4078f2;
    --c-type: #c18401;
    --c-property: #e45649;
    --c-invalid: #e45649;
    color-scheme: light;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root) {
      --bg: #1c1d20;
      --panel: #18191b;
      --fg: #e3e4e6;
      --fg-soft: #b4b8bf;
      --muted: #6e7480;
      --border: #2a2c30;
      --border-strong: #3b3e44;
      --hover: rgba(255, 255, 255, 0.05);
      --selected: rgba(255, 255, 255, 0.09);
      --accent: #7aa2f7;
      --selection: rgba(122, 162, 247, 0.25);
      --search-hit: rgba(255, 196, 0, 0.28);
      --search-current: rgba(255, 150, 0, 0.5);
      --search-current-border: rgba(255, 170, 60, 0.9);
      --code-bg: rgba(255, 255, 255, 0.04);
      --c-keyword: #c678dd;
      --c-string: #98c379;
      --c-comment: #6b717d;
      --c-number: #d19a66;
      --c-function: #61afef;
      --c-type: #e5c07b;
      --c-property: #e06c75;
      --c-invalid: #e06c75;
      color-scheme: dark;
    }
  }
  :global(html, body) {
    margin: 0;
    height: 100%;
    overflow: hidden;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--sans);
    -webkit-font-smoothing: antialiased;
  }
  :global(button) {
    font-family: inherit;
  }

  .app {
    display: grid;
    height: 100vh;
  }
  .side {
    min-width: 0;
    overflow: hidden;
  }
  .resizer {
    width: 4px;
    margin-left: -2px;
    margin-right: -2px;
    cursor: col-resize;
    z-index: 1;
  }
  .resizer:hover {
    background: var(--border-strong);
  }
  main {
    position: relative;
    min-width: 0;
    height: 100vh;
  }
  .editor-wrap {
    height: 100%;
  }
  .editor-wrap.hidden {
    visibility: hidden;
  }
  .placeholder {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--muted);
    font-size: 14px;
  }

  .welcome {
    height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    text-align: center;
    color: var(--fg-soft);
  }
  .welcome h1 {
    color: var(--fg);
    font-weight: 650;
    margin: 0 0 4px;
  }
  .welcome p {
    line-height: 1.6;
    margin: 0 0 18px;
  }
  .primary {
    font-size: 14px;
    padding: 8px 18px;
    border-radius: 6px;
    border: none;
    background: var(--accent);
    color: white;
    cursor: pointer;
  }

  .menu {
    position: fixed;
    z-index: 10;
    min-width: 170px;
    padding: 4px;
    background: var(--bg);
    border: 1px solid var(--border-strong);
    border-radius: 7px;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.14);
    font-size: 13px;
  }
  .menu button {
    display: block;
    width: 100%;
    text-align: left;
    border: none;
    background: none;
    color: var(--fg);
    padding: 6px 10px;
    border-radius: 4px;
    cursor: pointer;
  }
  .menu button:hover {
    background: var(--hover);
  }
  .menu .danger {
    color: #d1453b;
  }
  .menu hr {
    border: none;
    border-top: 1px solid var(--border);
    margin: 4px 0;
  }

  .toast {
    position: fixed;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    max-width: 70vw;
    background: #d1453b;
    color: white;
    padding: 8px 14px;
    border-radius: 6px;
    font-size: 13px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
    z-index: 20;
  }
</style>
