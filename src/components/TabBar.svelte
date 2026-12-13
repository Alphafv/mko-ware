<script lang="ts">
  import { tick } from "svelte";
  import { flip } from "svelte/animate";
  import { cubicOut } from "svelte/easing";
  import type { TransitionConfig } from "svelte/transition";
  import { app, newTab, closeTab, toggleSidebar, cycleTab, run, saveTab, renameTab, toast, report, type Tab } from "../lib/state.svelte";
  import { api } from "../lib/api";
  import { tooltip, motion, calm, autofocus } from "../lib/motion";
  import Icon from "./Icon.svelte";
  import ContextMenu, { type MenuItem } from "./ContextMenu.svelte";

  let { lead = false }: { lead?: boolean } = $props();

  let trail = $state<string[]>([]);
  let cursor = $state(-1);
  let stepping = false;
  let strip: HTMLDivElement;

  $effect(() => {
    const id = app.activeTab;
    if (!id || stepping) {
      stepping = false;
      return;
    }
    if (trail[cursor] === id) return;
    trail = [...trail.slice(0, cursor + 1), id].slice(-60);
    cursor = trail.length - 1;
  });

  $effect(() => {
    const id = app.activeTab;
    if (!id || !strip) return;
    const el = strip.querySelector<HTMLElement>(`[data-tab="${id}"]`);
    el?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: motion.reduced ? "auto" : "smooth" });
  });

  const FADE = 28;

  let fadeStart = $state(0);
  let fadeEnd = $state(0);

  function measure() {
    if (!strip) return;
    const left = strip.scrollLeft;
    fadeStart = Math.min(FADE, Math.max(0, left));
    fadeEnd = Math.min(FADE, Math.max(0, strip.scrollWidth - strip.clientWidth - left));
  }

  $effect(() => {
    app.tabs.map((tab) => tab.name).join();
    tick().then(measure);
    const settle = setTimeout(measure, 240);
    return () => clearTimeout(settle);
  });

  $effect(() => {
    if (!strip || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    return () => observer.disconnect();
  });

  const live = (id: string) => app.tabs.some((tab) => tab.id === id);

  function step(direction: -1 | 1) {
    let next = cursor + direction;
    while (next >= 0 && next < trail.length && !live(trail[next])) next += direction;
    if (next < 0 || next >= trail.length) return;
    stepping = true;
    cursor = next;
    app.activeTab = trail[next];
  }

  const canBack = $derived(trail.slice(0, Math.max(0, cursor)).some(live));
  const canForward = $derived(trail.slice(cursor + 1).some(live));

  function grow(node: HTMLElement): TransitionConfig {
    if (motion.reduced) return { duration: 0 };
    const width = node.offsetWidth;
    return {
      duration: 150,
      easing: cubicOut,
      css: (t) => `max-width:${t * width}px;opacity:${t}`,
    };
  }

  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);

  const isDirty = (tab: Tab) => tab.content !== tab.saved;

  let renaming = $state<string | null>(null);
  let draft = $state("");

  function startRename(tab: Tab) {
    app.activeTab = tab.id;
    draft = tab.name;
    renaming = tab.id;
  }

  function commitRename() {
    const id = renaming;
    renaming = null;
    if (id) renameTab(id, draft);
  }

  function renameKey(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === "Enter") commitRename();
    else if (event.key === "Escape") renaming = null;
  }

  function duplicate(tab: Tab) {
    const dot = tab.name.lastIndexOf(".");
    const stem = dot > 0 ? tab.name.slice(0, dot) : tab.name;
    const ext = dot > 0 ? tab.name.slice(dot) : ".lua";
    newTab(tab.content, `${stem} copy${ext}`);
  }

  async function copy(tab: Tab) {
    try {
      await navigator.clipboard.writeText(tab.content);
      toast("success", "Copied", undefined, 1600);
    } catch {
      toast("error", "Could not copy", "Select the code and press ⌘C instead.");
    }
  }

  const inAutoexec = (tab: Tab) => Boolean(tab.path && /\/Opiumware\/autoexec\//.test(tab.path));

  async function addToAutoexec(tab: Tab) {
    try {
      const added = await api.addAutoexec(tab.name, tab.content);
      const name = added.path.split("/").pop() ?? tab.name;
      if (added.fresh) report("success", `Added ${name} to Auto-Execute`, "It runs each time Roblox joins a game.");
      else report("info", `${name} is already in Auto-Execute`, "Nothing changed.");
    } catch (error) {
      toast("error", "Could not add to Auto-Execute", (error as Error).message);
    }
  }

  function closeMany(targets: Tab[]) {
    const kept = targets.filter(isDirty);
    for (const tab of targets) if (!isDirty(tab)) closeTab(tab.id);
    if (kept.length) {
      toast("info", kept.length === 1 ? "Kept 1 tab with unsaved changes" : `Kept ${kept.length} tabs with unsaved changes`, "Save or close them one at a time.");
    }
  }

  function openMenu(tab: Tab, x: number, y: number) {
    const index = app.tabs.findIndex((item) => item.id === tab.id);
    const current = tab.id === app.activeTab;
    menu = {
      x,
      y,
      items: [
        { label: "Execute tab", icon: "play", keys: current ? "⌘↩" : undefined, disabled: !tab.content.trim(), run: () => run(tab.content, tab.name, { path: tab.path }) },
        { label: "Save", icon: "save", keys: current ? "⌘S" : undefined, disabled: tab.path !== null && !isDirty(tab), run: () => saveTab(tab.id) },
        { label: "Add to Auto-Execute", icon: "flash", disabled: !tab.content.trim() || inAutoexec(tab), run: () => addToAutoexec(tab) },
        "separator",
        { label: "Rename", icon: "rename", run: () => startRename(tab) },
        { label: "Duplicate tab", icon: "documentAdd", run: () => duplicate(tab) },
        { label: "Copy contents", icon: "copy", disabled: !tab.content, run: () => copy(tab) },
        { label: "Reveal in Finder", icon: "open", disabled: !tab.path, run: () => tab.path && api.revealPath(tab.path).catch(() => {}) },
        "separator",
        { label: "Close tab", icon: "dismiss", keys: current ? "⌘W" : undefined, run: () => closeTab(tab.id) },
        { label: "Close other tabs", disabled: app.tabs.length < 2, run: () => closeMany(app.tabs.filter((item) => item.id !== tab.id)) },
        { label: "Close tabs to the right", disabled: index >= app.tabs.length - 1, run: () => closeMany(app.tabs.slice(index + 1)) },
      ],
    };
  }

  function contextMenu(event: MouseEvent, tab: Tab) {
    event.preventDefault();
    openMenu(tab, event.clientX, event.clientY);
  }

  function tabKey(event: KeyboardEvent, tab: Tab) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      app.activeTab = tab.id;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      cycleTab(event.key === "ArrowLeft" ? -1 : 1);
      tick().then(() => requestAnimationFrame(() => strip.querySelector<HTMLElement>(`[data-tab="${app.activeTab}"]`)?.focus()));
    } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu(tab, box.left, box.bottom + 4);
    } else if (event.key === "F2") {
      event.preventDefault();
      startRename(tab);
    }
  }

  function select(event: PointerEvent, tab: Tab) {
    if (event.button !== 0 || event.ctrlKey || (event.target as HTMLElement).closest(".close")) return;
    app.activeTab = tab.id;
  }

  function auxClick(event: MouseEvent, id: string) {
    if (event.button === 1) {
      event.preventDefault();
      closeTab(id);
    }
  }
</script>

<div class="tabbar" class:clear={lead}>
  <div class="nav" data-tauri-drag-region>
    <button
      class="tool"
      class:on={app.narrow ? app.peek : app.sidebar}
      data-sidebar-toggle
      onclick={toggleSidebar}
      aria-label="Toggle sidebar"
      aria-pressed={app.narrow ? app.peek : app.sidebar}
      use:tooltip={{ text: (app.narrow ? app.peek : app.sidebar) ? "Hide sidebar" : "Show sidebar", side: "bottom", keys: "⌘B" }}
    >
      <Icon name="panelLeft" size={16} />
    </button>
    <span class="sep" aria-hidden="true"></span>
    <button class="tool" disabled={!canBack} onclick={() => step(-1)} aria-label="Back" use:tooltip={{ text: "Back", side: "bottom" }}>
      <Icon name="back" size={16} />
    </button>
    <button class="tool" disabled={!canForward} onclick={() => step(1)} aria-label="Forward" use:tooltip={{ text: "Forward", side: "bottom" }}>
      <Icon name="forward" size={16} />
    </button>
    <button class="tool" onclick={() => newTab()} aria-label="New script" use:tooltip={{ text: "New script", side: "bottom", keys: "⌘N" }}>
      <Icon name="add" size={16} />
    </button>
  </div>
  <div
    class="strip"
    bind:this={strip}
    role="tablist"
    aria-label="Open scripts"
    style:--fade-start="{fadeStart}px"
    style:--fade-end="{fadeEnd}px"
    onscroll={measure}
    data-tauri-drag-region
  >
    {#each app.tabs as tab (tab.id)}
      <div
        class="tab"
        class:active={tab.id === app.activeTab}
        class:dirty={tab.content !== tab.saved}
        class:renaming={renaming === tab.id}
        data-tab={tab.id}
        animate:flip={calm(150)}
        transition:grow
        role="tab"
        tabindex={tab.id === app.activeTab ? 0 : -1}
        aria-selected={tab.id === app.activeTab}
        onpointerdown={(e) => select(e, tab)}
        onclick={() => (app.activeTab = tab.id)}
        onkeydown={(e) => tabKey(e, tab)}
        onauxclick={(e) => auxClick(e, tab.id)}
        oncontextmenu={(e) => contextMenu(e, tab)}
        ondblclick={(e) => !(e.target as HTMLElement).closest(".close, .rename") && startRename(tab)}
      >
        <span class="lead">
          <span class="file-icon"><Icon name="documentText" size={14} /></span>
          <button class="close" tabindex="-1" aria-label="Close {tab.name}" use:tooltip={{ text: "Close", side: "bottom", keys: "⌘W" }} onclick={(e) => (e.stopPropagation(), closeTab(tab.id))}>
            <Icon name="dismissSmall" size={11} />
          </button>
        </span>
        {#if renaming === tab.id}
          <input
            class="rename"
            aria-label="Tab name"
            spellcheck="false"
            autocomplete="off"
            bind:value={draft}
            style:width="{Math.min(22, Math.max(6, draft.length + 1))}ch"
            use:autofocus
            onpointerdown={(e) => e.stopPropagation()}
            onclick={(e) => e.stopPropagation()}
            onkeydown={renameKey}
            onblur={commitRename}
          />
        {:else}
          <span class="name" title={tab.path ?? tab.name}>{tab.name}</span>
        {/if}
        <span class="dot" aria-hidden="true"></span>
      </div>
    {/each}
  </div>
</div>

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menu.items} onclose={() => (menu = null)} />
{/if}

<style>
  .tabbar {
    display: flex;
    align-items: center;
    height: 44px;
    border-bottom: 0.5px solid var(--line);
    flex-shrink: 0;
  }

  .nav {
    position: relative;
    display: flex;
    align-items: center;
    align-self: stretch;
    gap: 2px;
    padding: 0 8px 0 10px;
  }

  .nav::after {
    content: "";
    position: absolute;
    top: 50%;
    right: 0;
    width: 0.5px;
    height: 16px;
    margin-top: -8px;
    background: var(--line-2);
  }

  .tool {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 7px;
    color: var(--text-2);
    transition:
      background 0.12s var(--ease),
      color 0.12s var(--ease),
      transform 0.12s var(--ease);
  }

  .tool:hover:not(:disabled) {
    background: rgb(var(--ink) / 0.06);
    color: var(--text);
  }

  .tool:active:not(:disabled) {
    transform: scale(0.96);
  }

  .tool:disabled {
    color: var(--text-4);
  }

  .tool.on {
    color: var(--text);
  }

  .sep {
    width: 0.5px;
    height: 16px;
    margin: 0 4px;
    background: var(--line-2);
  }

  .strip {
    display: flex;
    align-items: center;
    align-self: stretch;
    gap: 2px;
    flex: 1;
    min-width: 0;
    padding: 0 8px;
    scroll-padding: 0 32px;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-mask-image: linear-gradient(to right, transparent, #000 var(--fade-start), #000 calc(100% - var(--fade-end)), transparent);
    mask-image: linear-gradient(to right, transparent, #000 var(--fade-start), #000 calc(100% - var(--fade-end)), transparent);
  }

  .strip::-webkit-scrollbar {
    display: none;
  }

  .tab {
    position: relative;
    display: flex;
    align-items: center;
    gap: 7px;
    flex-shrink: 0;
    min-width: 0;
    max-width: 190px;
    height: 30px;
    padding: 0 11px 0 9px;
    border-radius: 8px;
    color: var(--text-3);
    white-space: nowrap;
    overflow: hidden;
    transition:
      color 0.2s var(--ease),
      background 0.2s var(--ease),
      box-shadow 0.2s var(--ease);
  }

  .tab:hover {
    color: var(--text-2);
    background: rgb(var(--ink) / 0.04);
  }

  .tab.active {
    color: var(--text);
    background: var(--row-selected);
    box-shadow:
      var(--row-selected-edge),
      0 4px 12px -6px rgb(0 0 0 / calc(0.6 * var(--shade)));
  }

  .tab:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.5);
  }

  .lead {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 16px;
    height: 16px;
  }

  .lead > * {
    grid-area: 1 / 1;
  }

  .file-icon {
    display: grid;
    opacity: 0.7;
    transition: opacity 0.15s var(--ease);
  }

  .tab.active .file-icon {
    opacity: 1;
  }

  .close {
    position: relative;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 5px;
    color: var(--text-2);
    opacity: 0;
    transform: scale(0.8);
    pointer-events: none;
    transition:
      opacity 0.15s var(--ease),
      transform 0.15s var(--ease),
      background 0.15s var(--ease),
      color 0.15s var(--ease);
  }

  .close::before {
    content: "";
    position: absolute;
    inset: -3px;
  }

  .tab:hover .close,
  .close:focus-visible {
    opacity: 1;
    transform: none;
    pointer-events: auto;
  }

  .tab:hover .file-icon,
  .lead:focus-within .file-icon {
    opacity: 0;
  }

  .close:hover {
    background: rgb(var(--ink) / 0.12);
    color: var(--text);
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
  }

  .rename {
    min-width: 0;
    height: 22px;
    margin: 0 -5px;
    padding: 0 5px;
    border-radius: 5px;
    background: var(--bg-sunken);
    box-shadow: 0 0 0 1px rgb(var(--ink) / 0.45);
    font-size: 13px;
    color: var(--text);
  }

  .rename:focus-visible {
    outline: none;
  }

  .tab.renaming .dot {
    display: none;
  }

  .dot {
    flex-shrink: 0;
    width: 0;
    height: 6px;
    margin-left: -7px;
    border-radius: 99px;
    background: var(--text-2);
    opacity: 0;
    transition:
      width 0.2s var(--ease),
      margin 0.2s var(--ease),
      opacity 0.2s var(--ease);
  }

  .tab.dirty .dot {
    width: 6px;
    margin-left: 0;
    opacity: 1;
  }
</style>
