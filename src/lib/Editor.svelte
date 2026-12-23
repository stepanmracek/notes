<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { EditorState, Annotation, Compartment } from "@codemirror/state";
  import { EditorView, keymap, drawSelection, placeholder, dropCursor } from "@codemirror/view";
  import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
  import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
  import { languages } from "@codemirror/language-data";
  import { syntaxHighlighting, indentOnInput, indentUnit } from "@codemirror/language";
  import { highlightStyle, editorTheme } from "./editorTheme";
  import { livePreview } from "./livePreview";
  import { imageBase, imageInput, type ImageBase, type SaveImage } from "./images";
  import { mermaidDiagrams } from "./mermaid";
  import { markdownTables } from "./tables";
  import { tableOfContents } from "./toc";
  import { mathBlocks } from "./math";
  import { mathSyntax } from "./mathSyntax";
  import { blockNavigation } from "./blockNav";
  import { linkClicks } from "./links";
  import { searchHighlight, setCurrentMatch, setSearchTerms } from "./searchHighlight";

  let {
    onchange,
    onimage,
    onlink,
  }: {
    onchange: (text: string) => void;
    onimage: SaveImage;
    /** Ctrl+click on a link; gets its target as written. */
    onlink: (href: string) => void;
  } = $props();

  const External = Annotation.define<boolean>();
  const baseConf = new Compartment();
  let host: HTMLDivElement;
  let view: EditorView | undefined;
  let searchTerms: string[] = [];

  function makeState(text: string, base: ImageBase | null): EditorState {
    return EditorState.create({
      doc: text,
      extensions: [
        history(),
        drawSelection(),
        dropCursor(),
        indentOnInput(),
        indentUnit.of("    "),
        EditorState.tabSize.of(4),
        EditorView.lineWrapping,
        markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: true, extensions: [mathSyntax] }),
        syntaxHighlighting(highlightStyle),
        baseConf.of(base ? imageBase.of(base) : []),
        livePreview,
        mermaidDiagrams,
        markdownTables,
        tableOfContents,
        mathBlocks,
        blockNavigation,
        searchHighlight,
        imageInput((data, name) => onimage(data, name)),
        linkClicks((href) => onlink(href)),
        editorTheme,
        placeholder("Start writing…"),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
        EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "off", autocapitalize: "off" }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !u.transactions.some((t) => t.annotation(External))) {
            onchange(u.state.doc.toString());
          }
        }),
      ],
    });
  }

  onMount(() => {
    view = new EditorView({ parent: host, state: makeState("", null) });
  });

  onDestroy(() => view?.destroy());

  /** Show a different note (fresh undo history). */
  export function load(text: string, base: ImageBase | null) {
    view?.setState(makeState(text, base));
    if (searchTerms.length) view?.dispatch({ effects: setSearchTerms.of(searchTerms) });
    view?.scrollDOM.scrollTo({ top: 0 });
  }

  /** Highlight these (folded) search terms; [] to stop. */
  export function setSearch(terms: string[]) {
    searchTerms = terms;
    view?.dispatch({ effects: setSearchTerms.of(terms) });
  }

  /** Select [from, to) and scroll it to the middle, without taking focus. */
  export function reveal(from: number, to: number) {
    if (!view) return;
    const len = view.state.doc.length;
    [from, to] = [Math.min(from, len), Math.min(to, len)];
    view.dispatch({
      selection: { anchor: from, head: to },
      effects: [setCurrentMatch.of({ from, to }), EditorView.scrollIntoView(from, { y: "center" })],
    });
  }

  /** The note's folder changed (renamed, moved, or turned into a folder). */
  export function setImageBase(base: ImageBase | null) {
    view?.dispatch({ effects: baseConf.reconfigure(base ? imageBase.of(base) : []) });
  }

  /** Replace the text after an external change, keeping the cursor roughly in place. */
  export function replace(text: string) {
    if (!view) return;
    const head = Math.min(view.state.selection.main.head, text.length);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: head },
      annotations: External.of(true),
    });
  }

  export function focus(atEnd = false) {
    if (!view) return;
    if (atEnd) view.dispatch({ selection: { anchor: view.state.doc.length } });
    view.focus();
  }
</script>

<div class="editor" bind:this={host}></div>

<style>
  .editor {
    height: 100%;
  }
  .editor :global(.cm-editor) {
    height: 100%;
  }
</style>
