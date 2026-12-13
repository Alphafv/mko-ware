<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { EditorView } from "@codemirror/view";
  import { app, run, newTab, navigate, clearHistory, toast, type HistoryItem } from "../lib/state.svelte";
  import { tooltip, rise, fade, unfold, refade } from "../lib/motion";
  import { ago, clock } from "../lib/time";
  import Icon from "../components/Icon.svelte";

  type Luau = typeof import("../lib/luau");

  let picked = $state<string | null>(null);
  let host = $state<HTMLDivElement>();
  let list = $state<HTMLDivElement>();
  let cm = $state<Luau | null>(null);
  let view: EditorView | null = null;
  let shownId: string | null = null;
  let heading = $state<HTMLDivElement>();
  let swapped = 0;

  const selected = $derived(app.history.find((item) => item.id === picked) ?? app.history[0] ?? null);

  const groups = $derived.by(() => {
    const out: { label: string; items: HistoryItem[] }[] = [];
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    for (const item of app.history) {
      const day = new Date(item.at).toDateString();
      const label = day === today ? "Today" : day === yesterday ? "Yesterday" : new Date(item.at).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(item);
      else out.push({ label, items: [item] });
    }
    return out;
  });

  const failures = $derived(app.history.filter((item) => !item.ok).length);

  const lines = $derived(selected ? selected.code.split("\n").length : 0);

  const where = $derived.by(() => {
    if (!selected) return "";
    const when = `${ago(selected.at)} at ${clock(selected.at)}`;
    if (!selected.ok) return `Failed ${when}`;
    const target = selected.ports.length === 1 ? `port ${selected.ports[0]}` : `${selected.ports.length} clients`;
    return `Ran ${when} on ${target}`;
  });

  onMount(() => {
    import("../lib/luau").then((module) => (cm = module));
    return () => view?.destroy();
  });

  $effect(() => {
    const loaded = cm;
    const item = selected;
    const el = host;
    const prefs = { fontSize: app.settings.fontSize, wrap: app.settings.wordWrap };
    if (!loaded || !el) return;
    untrack(() => {
      if (!item) {
        view?.destroy();
        view = null;
        shownId = null;
        return;
      }
      if (!view) {
        view = loaded.createPreview(el, item.code, prefs);
        shownId = item.id;
        return;
      }
      view.dispatch({
        effects: [loaded.compartments.font.reconfigure(loaded.fontExt(prefs.fontSize)), loaded.compartments.wrap.reconfigure(loaded.wrapExt(prefs.wrap))],
      });
      if (shownId !== item.id) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: item.code } });
        view.scrollDOM.scrollTop = 0;
        shownId = item.id;
        const at = performance.now();
        if (at - swapped > 300) {
          refade(view.scrollDOM);
          refade(heading);
        }
        swapped = at;
      }
    });
  });

  function pick(item: HistoryItem) {
    picked = item.id;
  }

  function step(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!app.history.length) return;
    const index = selected ? app.history.indexOf(selected) : -1;
    const next = app.history[Math.min(app.history.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))];
    picked = next.id;
    requestAnimationFrame(() => {
      const row = list?.querySelector<HTMLElement>(`[data-id="${next.id}"]`);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest" });
    });
  }

  function edit(item: HistoryItem) {
    newTab(item.code, item.name.endsWith(".lua") || item.name.endsWith(".luau") ? item.name : `${item.name}.lua`);
    navigate("editor");
  }

  async function copy(item: HistoryItem) {
    try {
      await navigator.clipboard.writeText(item.code);
      toast("success", "Copied", undefined, 1600);
    } catch {
      toast("error", "Could not copy", "Select the code and press ⌘C instead.");
    }
  }
</script>

<div class="history" class:blank={!app.history.length}>
  {#if app.history.length}
    <aside class="list" in:fade>
      <header class="list-head titlebar" data-tauri-drag-region>
        <h1 class="title">History</h1>
        <span class="tally">{app.history.length}{failures ? `, ${failures} failed` : ""}</span>
        <button class="icon-btn" onclick={clearHistory} aria-label="Clear history" use:tooltip={{ text: "Clear history", side: "bottom" }}>
          <Icon name="trash" size={15} />
        </button>
      </header>

      <div class="scroll" bind:this={list} role="listbox" aria-label="Runs" tabindex="-1" onkeydown={step}>
        {#each groups as group (group.label)}
          <h2 in:unfold>{group.label}</h2>
          {#each group.items as item (item.id)}
            <button
              class="row"
              class:selected={selected?.id === item.id}
              class:failed={!item.ok}
              data-id={item.id}
              role="option"
              aria-selected={selected?.id === item.id}
              tabindex={selected?.id === item.id ? 0 : -1}
              onclick={() => pick(item)}
              ondblclick={() => run(item.code, item.name, { path: item.path ?? null })}
              in:unfold
            >
              <span class="glyph"><Icon name={item.ok ? "documentText" : "warning"} size={15} /></span>
              <span class="name">{item.name}</span>
              <span class="time">{clock(item.at)}</span>
            </button>
          {/each}
        {/each}
      </div>
    </aside>

    <section class="detail" in:fade>
      {#if selected}
        <header class="detail-head" data-tauri-drag-region>
          <div class="title" bind:this={heading}>
            <h2 title={selected.name}>{selected.name}</h2>
            <p class:failed={!selected.ok}>{where}<span class="dot">·</span>{lines} {lines === 1 ? "line" : "lines"}</p>
          </div>
          <div class="tools">
            <button class="icon-btn" onclick={() => copy(selected)} aria-label="Copy code" use:tooltip={{ text: "Copy code", side: "bottom" }}>
              <Icon name="copy" size={15} />
            </button>
            <button class="icon-btn" onclick={() => edit(selected)} aria-label="Open in editor" use:tooltip={{ text: "Open in editor", side: "bottom" }}>
              <Icon name="open" size={15} />
            </button>
          </div>
        </header>
        {#if selected.error}
          <p class="error"><Icon name="warning" size={14} /><span>{selected.error}</span></p>
        {/if}
      {/if}
      <div class="code" bind:this={host}></div>
    </section>
  {:else}
    <div class="empty" in:rise>
      <span class="tile"><Icon name="history" size={26} /></span>
      <h1>No runs yet</h1>
      <p>Every script you execute lands here with its code.</p>
      <button class="capsule" onclick={() => navigate("editor")}>
        <Icon name="code" size={14} />
        Open editor
      </button>
    </div>
  {/if}
</div>

{#if app.history.length}
  <div class="lane" data-tauri-drag-region>
    {#if selected}
      <div class="lane-end" data-tauri-drag-region>
        <button class="capsule" onclick={() => run(selected.code, selected.name, { path: selected.path ?? null })} disabled={app.executing}>
          <Icon name="playSmall" size={16} />
          Run again
        </button>
      </div>
    {/if}
  </div>
{/if}

<style>
  .history {
    display: grid;
    grid-template-columns: minmax(224px, 34%) minmax(0, 1fr);
    height: calc(100% - var(--dock-lane));
    margin-top: var(--dock-lane);
    overflow: hidden;
    border-radius: var(--r-panel);
    background: var(--panel-sheen), var(--panel);
    box-shadow:
      var(--panel-edge),
      0 10px 30px -20px rgb(0 0 0 / calc(0.8 * var(--shade)));
  }

  .history.blank {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .list {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: 0.5px solid var(--line-2);
    background: rgb(var(--ink) / 0.018);
  }

  .list-head {
    padding-right: 8px;
    container-type: inline-size;
  }

  @container (max-width: 175px) {
    .tally {
      display: none;
    }
  }

  h1 {
    font: 600 20px/1.1 var(--font-display);
    letter-spacing: -0.02em;
    color: var(--text);
  }

  .tally {
    flex: 1;
    min-width: 0;
    padding-top: 3px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 8px 8px;
    outline: none;
  }

  .scroll h2 {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 10px 8px 5px;
    background: linear-gradient(rgb(var(--ink) / 0.018), rgb(var(--ink) / 0.018)), var(--panel);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--text-3);
  }

  :global(:root[data-texture]) .scroll h2 {
    position: static;
    background: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    height: 32px;
    padding: 0 9px;
    border-radius: 8px;
    text-align: left;
    color: var(--text-2);
    transition:
      background 0.12s var(--ease),
      color 0.12s var(--ease);
  }

  .row:hover {
    background: rgb(var(--ink) / 0.05);
    color: var(--text);
  }

  .row.selected {
    background: rgb(var(--ink) / 0.11);
    box-shadow: inset 0 0 0 0.5px rgb(var(--ink) / 0.1);
    color: var(--text);
  }

  .row:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.45);
  }

  .glyph {
    display: grid;
    flex: none;
    color: var(--text-3);
  }

  .row.failed .glyph {
    color: var(--danger);
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
  }

  .time {
    flex: none;
    font-size: 11.5px;
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }

  .detail {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .detail-head {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: 64px;
    padding: 10px 12px 10px 20px;
    flex: none;
  }

  .title {
    flex: 1;
    min-width: 0;
  }

  .title h2 {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 600 17px/1.25 var(--font-display);
    letter-spacing: -0.01em;
    color: var(--text);
  }

  .title p {
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }

  .title p.failed {
    color: var(--danger);
  }

  .dot {
    margin: 0 6px;
    color: var(--text-4);
  }

  .tools {
    display: flex;
    flex: none;
    gap: 2px;
  }

  .icon-btn {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    flex: none;
    border-radius: 8px;
    color: var(--text-2);
    transition:
      background 0.2s var(--ease),
      color 0.2s var(--ease),
      transform 0.12s var(--spring);
  }

  .icon-btn:hover {
    background: rgb(var(--ink) / 0.07);
    color: var(--text);
  }

  .icon-btn:active {
    transform: scale(0.96);
  }

  .error {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0 16px 12px 20px;
    padding: 9px 12px;
    border-radius: 9px;
    background: var(--danger-fill);
    box-shadow: inset 0 0 0 0.5px var(--danger-edge);
    color: var(--danger);
    font-size: 12.5px;
    line-height: 1.45;
    user-select: text;
    -webkit-user-select: text;
  }

  .error :global(svg) {
    flex: none;
    margin-top: 1px;
  }

  .code {
    flex: 1;
    min-height: 0;
    border-top: 0.5px solid var(--line);
    background: var(--bg-sunken);
  }

  :global(:root[data-texture]) .code {
    background: none;
  }

  .code :global(.cm-editor) {
    height: 100%;
    outline: none;
  }

  .code :global(.cm-content) {
    user-select: text;
    -webkit-user-select: text;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-bottom: 40px;
    text-align: center;
  }

  .tile {
    display: grid;
    place-items: center;
    width: 60px;
    height: 60px;
    margin-bottom: 18px;
    border-radius: 18px;
    background: linear-gradient(180deg, rgb(var(--ink) / 0.1), rgb(var(--ink) / 0.04));
    box-shadow:
      inset 0 0 0 0.5px rgb(var(--ink) / 0.14),
      0 10px 24px -12px rgb(0 0 0 / calc(0.7 * var(--shade)));
    color: var(--text);
  }

  .empty h1 {
    font-size: 22px;
  }

  .empty p {
    margin: 6px 0 20px;
    font-size: 13px;
    color: var(--text-2);
  }
</style>
