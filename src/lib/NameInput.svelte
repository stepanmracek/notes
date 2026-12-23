<script lang="ts">
  let {
    value = "",
    depth = 0,
    oncommit,
    oncancel,
  }: { value?: string; depth?: number; oncommit: (v: string) => void; oncancel: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let text = $state(value);
  let done = false;

  function finish(commit: boolean) {
    if (done) return;
    done = true;
    const v = text.trim();
    if (commit && v && v !== value) oncommit(v);
    else oncancel();
  }

  function focus(el: HTMLInputElement) {
    queueMicrotask(() => {
      el.focus();
      el.select();
    });
  }
</script>

<div class="name-input" style="padding-left: {depth * 14 + 22}px">
  <input
    {@attach focus}
    bind:value={text}
    spellcheck="false"
    onkeydown={(e) => {
      if (e.key === "Enter") finish(true);
      else if (e.key === "Escape") finish(false);
      e.stopPropagation();
    }}
    onblur={() => finish(true)}
  />
</div>

<style>
  .name-input {
    padding-top: 1px;
    padding-bottom: 1px;
    padding-right: 8px;
  }
  input {
    width: 100%;
    box-sizing: border-box;
    font: inherit;
    color: inherit;
    background: var(--bg);
    border: 1px solid var(--accent);
    border-radius: 4px;
    padding: 2px 6px;
    outline: none;
  }
</style>
