# Notes

Minimalist markdown notes. Tauri v2 + SvelteKit (Svelte 5) + CodeMirror 6.

```bash
pnpm install
pnpm tauri dev      # run
pnpm tauri build    # release bundle
pnpm install:arch   # Arch Linux: build, package and install with pacman
```

## How notes map to files

Every node in the tree is a note. A note with no children is `Name.md`. When it
gets a child it becomes the folder `Name/`, and its text moves to `Name/index.md`.
When its last child is deleted or moved away, it turns back into `Name.md`.

- Only `.md` files are shown; dotfiles and other files (like images) are hidden
  but kept. A folder that holds images stays a folder.
- A folder without `index.md` gets one when you first type into it.
- `index` is reserved as a note name.
- Deleting moves the note to the system trash.
- Changes are saved about 0.4 s after you stop typing, and also when you switch
  notes or the window loses focus or closes.
- External changes (git, sync, other editors) are picked up by a file watcher.
  If you have unsaved typing in the same note, your version wins.

## Images and diagrams

- Paste a screenshot (Ctrl+V) or drop an image file onto the editor. The image is
  saved next to the note, and the note becomes a folder if it isn't one already:
  `Trip.md` → `Trip/index.md` + `Trip/image-20261222-153012.png`, linked as
  `![](image-20261222-153012.png)`. Images travel with the note when it moves.
- Typed links work too: relative to the note's folder, or to the notes folder
  when they start with `/`. Only local files are shown; `https://` images are not
  loaded.
- ` ```mermaid ` code blocks are rendered as diagrams. Click a diagram (or move the
  cursor into it) to edit its code.
- Tables (GFM `| a | b |` syntax, with `:--:` alignment) are rendered as tables.
  Click a cell to edit the table's source at that cell.
- Math in TeX is rendered with KaTeX: `$e^{i\pi} + 1 = 0$` inline, and `$$ … $$`
  blocks (on one line, or with `$$` lines around the formula) as display math.
  Write `\$` for a literal dollar; `$5 and $10` is left alone. Click a formula
  (or move the cursor onto it) to edit it.
- A line with just `[TOC]` shows a table of contents of the note's headings.
  Click a heading to jump to it.

## Search

The box at the top of the sidebar (Ctrl+Shift+F) searches note titles and text.
While it has text, the results replace the tree; Esc clears it.

- Every word must appear, in any order. `"quoted words"` must appear together.
- Case and accents are ignored (`cesky` finds `Česky`), and words match from the
  start of a word (`rent` finds `rental`, not `parent`).
- Title matches rank first. Each note shows up to three matching lines.
- ↑/↓ go through the results and open them, Enter opens the selected one. Matches
  are highlighted in the open note while the search is active.

## Keys

| Key        | Action                              |
| ---------- | ----------------------------------- |
| Ctrl+N     | New note next to the current one    |
| Ctrl+Shift+F | Search notes                      |
| F2         | Rename current note                 |
| Ctrl+\\    | Toggle sidebar                      |
| Tab        | Indent (e.g. nested list)           |
| Enter      | Continues lists and checklists      |
| Ctrl+click | Open a link: web links in the browser, links to notes (`[x](Other.md)`, relative to the note or `/` for the notes folder) in the app |

In the tree: double-click to rename, right-click for a menu, `+` on hover to add a
child, drag a note onto another to move it inside, or onto empty space to move it
to the top level. Click the folder name at the top to open a different folder.

## Layout

- `src-tauri/src/notes.rs`: tree ↔ filesystem mapping (with unit tests)
- `src-tauri/src/lib.rs`: Tauri commands, config (last folder), file watcher
- `src/lib/livePreview.ts`: the live-preview rendering in the editor
- `src/lib/images.ts`, `src/lib/mermaid.ts`, `src/lib/tables.ts`,
  `src/lib/toc.ts`, `src/lib/math.ts`: images (display, paste, drop), diagrams,
  tables, `[TOC]` and math (`src/lib/mathSyntax.ts` parses `$…$` / `$$…$$`)
- `src/lib/search.ts`, `src/lib/Search.svelte`: full-text search (matching, results)
- `src/routes/+page.svelte`: app state, autosave, tree actions
