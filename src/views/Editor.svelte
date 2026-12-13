<script lang="ts">
  import { app, run, newTab, setSetting } from "../lib/state.svelte";
  import { api, type Root } from "../lib/api";
  import { motion, tooltip, rise, pop } from "../lib/motion";
  import { haptic } from "../lib/haptics";
  import FileTree from "../components/FileTree.svelte";
  import TabBar from "../components/TabBar.svelte";
  import CodeEditor from "../components/CodeEditor.svelte";
  import ConsolePanel from "../components/ConsolePanel.svelte";
  import Icon from "../components/Icon.svelte";
  import Keys from "../components/Keys.svelte";
  import Logo from "../components/Logo.svelte";

  let { active = true }: { active?: boolean } = $props();

  const DOCK = 251;
  const SNAP = 6;

  let chosen = $state(readWidth());
  let resizing = $state(false);
  let roots = $state<Root[]>([]);
  let flashOk = $state(false);
  let flashFail = $state(false);
  let viewWidth = $state(0);
  let mainHeight = $state(0);
  let explorer: HTMLElement;
  let editor = $state<CodeEditor>();
  let problems = $state.raw<import("../lib/luau").Problem[] | null>(null);

  function jump(from: number) {
    haptic("align");
    editor?.revealProblem(from);
  }

  let game = $state<HTMLElement>();
  let turned = app.turns;

  $effect(() => {
    const turns = app.turns;
    if (turns === turned) return;
    turned = turns;
    if (active && !motion.reduced) game?.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(90deg)" }], { duration: 620, easing: "cubic-bezier(0.3, 1.4, 0.4, 1)" });
  });

  const narrow = $derived(viewWidth > 0 && viewWidth < 640);
  const fit = $derived(Math.min(380, Math.max(200, Math.round((viewWidth || window.innerWidth - 20) / 2 - DOCK / 2 - 10))));
  const width = $derived(chosen ?? fit);
  const docked = $derived(app.sidebar && !narrow);
  const shown = $derived(narrow ? app.peek : app.sidebar);

  $effect(() => {
    app.narrow = narrow;
    if (!narrow) app.peek = false;
  });

  $effect(() => {
    app.activeTab;
    app.peek = false;
  });

  function outside(event: PointerEvent) {
    if (!app.peek) return;
    const target = event.target as HTMLElement;
    if (explorer?.contains(target) || target.closest("[data-sidebar-toggle]")) return;
    app.peek = false;
  }

  function escape(event: KeyboardEvent) {
    if (event.key === "Escape" && app.peek) app.peek = false;
  }

  function readWidth() {
    const saved = Number(localStorage.getItem("ow.explorer"));
    return Number.isFinite(saved) && saved >= 200 && saved <= 380 ? saved : null;
  }

  function settle(next: number) {
    const held = Math.min(380, Math.max(200, next));
    return Math.abs(held - fit) <= SNAP ? null : held;
  }

  function keep() {
    if (chosen === null) localStorage.removeItem("ow.explorer");
    else localStorage.setItem("ow.explorer", String(chosen));
  }

  $effect(() => {
    api.roots().then((list) => (roots = list)).catch(() => {});
  });

  let lastSeen = 0;
  let flashTimer = 0;
  $effect(() => {
    const result = app.lastRun;
    if (!result || result.at === lastSeen) return;
    lastSeen = result.at;
    clearTimeout(flashTimer);
    flashOk = result.ok;
    flashFail = !result.ok;
    flashTimer = window.setTimeout(
      () => {
        flashOk = false;
        flashFail = false;
      },
      result.ok ? 1400 : 4000,
    );
  });

  const tab = $derived(app.active);

  const crumbs = $derived.by(() => {
    if (!tab) return [];
    if (!tab.path) return ["Unsaved", tab.name];
    const root = [...roots].sort((a, b) => b.path.length - a.path.length).find((r) => tab.path!.startsWith(r.path + "/"));
    if (!root) return [tab.name];
    return [root.name, ...tab.path.slice(root.path.length + 1).split("/")];
  });

  function nudge(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    chosen = settle(width + (event.key === "ArrowRight" ? 10 : -10));
    keep();
  }

  function startResize(event: PointerEvent) {
    resizing = true;
    const startX = event.clientX;
    const startWidth = width;
    const move = (e: PointerEvent) => {
      const next = settle(startWidth + e.clientX - startX);
      if (next === null && chosen !== null) haptic("align");
      chosen = next;
    };
    const up = () => {
      resizing = false;
      keep();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function execute() {
    if (!tab || app.executing) return;
    clearTimeout(flashTimer);
    flashFail = false;
    run(tab.content, tab.name, { path: tab.path });
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={escape} />

<div class="editor-view" class:resizing class:narrow bind:clientWidth={viewWidth}>
  <aside
    class="panel explorer"
    class:collapsed={!shown}
    class:overlay={narrow}
    style:--w="{width}px"
    bind:this={explorer}
    aria-hidden={!shown}
    inert={!shown}
  >
    <div class="explorer-inner"><FileTree /></div>
  </aside>

  <div
    class="divider"
    class:collapsed={!docked}
    onpointerdown={startResize}
    onkeydown={nudge}
    role="slider"
    tabindex={docked ? 0 : -1}
    aria-orientation="horizontal"
    aria-label="Explorer width"
    aria-valuenow={width}
    aria-valuemin={200}
    aria-valuemax={380}
  ></div>

  <section class="panel main" bind:clientHeight={mainHeight}>
    <TabBar lead={!docked} />

    <div class="work">
    <div class="code" class:hidden={!tab}>
      <CodeEditor {active} bind:this={editor} onproblems={(summary) => (problems = summary)} />
    </div>

    {#if !tab}
      <div class="empty" in:rise>
        <div class="empty-logo"><Logo size={56} /></div>
        <h2>No script open</h2>
        <p>Open a file from the explorer, or start a new one.</p>
        <button class="primary" onclick={() => newTab()}>
          <Icon name="add" size={14} /> New script <Keys combo="⌘N" />
        </button>
      </div>
    {/if}
    </div>

    {#if tab && app.settings.console}
      <ConsolePanel max={mainHeight - 70 - 176} problems={app.settings.languageServer ? problems : null} onjump={jump} />
    {/if}

  </section>
</div>

{#if tab}
  <div class="lane" data-tauri-drag-region>
    <nav class="lane-start crumbs" aria-label="Path" title={tab.path ?? tab.name} data-tauri-drag-region>
      {#if app.note}
        <span class="line note" role="status" in:rise={{ y: 8 }} out:rise={{ y: -8, duration: 180 }} data-tauri-drag-region>{app.note}</span>
      {:else}
        <span class="line" in:rise={{ y: 8 }} out:rise={{ y: -8, duration: 180 }} data-tauri-drag-region>
          {#if crumbs.length > 1}
            <span class="ancestors" data-tauri-drag-region>
              {#each crumbs.slice(0, -1) as part, i (i)}
                {#if i > 0}<span class="sep" data-tauri-drag-region><Icon name="chevronRight" size={12} /></span>{/if}
                <span class="part" data-tauri-drag-region>{part}</span>
              {/each}
            </span>
            <span class="sep" data-tauri-drag-region><Icon name="chevronRight" size={12} /></span>
          {/if}
          <span class="last" data-tauri-drag-region>{crumbs.at(-1)}</span>
        </span>
      {/if}
    </nav>
    <div class="lane-end" data-tauri-drag-region>
      <button
        class="lane-icon"
        onclick={() => setSetting("console", !app.settings.console)}
        aria-label="Toggle console"
        aria-pressed={app.settings.console}
        use:tooltip={{ text: app.settings.console ? "Hide console" : "Show console", side: "bottom", keys: "⇧⌘Y" }}
      >
        <Icon name="console" size={20} />
      </button>
      <button
        class="lane-icon"
        class:on={app.attached}
        onclick={() => (app.instances = !app.instances)}
        aria-label={app.linked !== null ? "Multi-instance, game linked" : "Multi-instance"}
        aria-haspopup="dialog"
        aria-expanded={app.instances}
        use:tooltip={{ text: app.linked !== null ? "Multi-instance, game linked" : "Multi-instance", side: "bottom", keys: "⌘3" }}
      >
        <span class="game" bind:this={game}><Icon name="roblox" size={20} /></span>
      </button>
      <button
        class="execute capsule"
        class:running={app.executing}
        class:ok={flashOk}
        class:fail={flashFail}
        onclick={execute}
        aria-busy={app.executing}
        aria-label="Execute"
        use:tooltip={{ text: app.attached ? "Execute in Roblox" : "Open Roblox first", side: "bottom", keys: "⌘↩" }}
      >
        <span class="ex-icon">
          {#key app.executing ? "run" : flashOk ? "ok" : flashFail ? "fail" : "idle"}
            <span class="ex-glyph" in:pop>
              {#if app.executing}
                <span class="spinner"></span>
              {:else if flashOk}
                <Icon name="check" size={16} />
              {:else if flashFail}
                <Icon name="warning" size={16} />
              {:else}
                <Icon name="playSmall" size={16} />
              {/if}
            </span>
          {/key}
        </span>
        <span class="label">{flashFail ? "Failed" : flashOk ? "Sent" : "Execute"}</span>
      </button>
    </div>
  </div>
{/if}

<style>
  .crumbs .sep :global(*) {
    pointer-events: none;
  }

  .editor-view {
    display: flex;
    height: calc(100% - var(--dock-lane));
    margin-top: var(--dock-lane);
    gap: 0;
  }

  .editor-view.resizing {
    cursor: col-resize;
    user-select: none;
  }

  .panel {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    border-radius: var(--r-panel);
    background: var(--panel-sheen), var(--panel);
    box-shadow:
      var(--panel-edge),
      0 10px 30px -20px rgb(0 0 0 / calc(0.8 * var(--shade)));
    overflow: hidden;
  }

  .explorer {
    flex-shrink: 0;
    width: var(--w);
    transition:
      width 0.2s var(--spring-soft),
      opacity 0.15s var(--ease),
      transform 0.2s var(--spring-soft);
  }

  .explorer-inner {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    width: var(--w);
  }

  .explorer.collapsed {
    width: 0;
    opacity: 0;
    pointer-events: none;
  }

  .explorer.overlay {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 6;
    width: min(var(--w), 78%);
    background: var(--panel-2);
    box-shadow: var(--shadow-float);
  }

  .explorer.overlay .explorer-inner {
    width: 100%;
  }

  .explorer.overlay.collapsed {
    width: min(var(--w), 78%);
    transform: translate3d(-10px, 0, 0);
  }

  .resizing .explorer {
    transition: none;
  }

  .editor-view.narrow {
    position: relative;
  }

  .main {
    flex: 1;
  }

  .divider {
    position: relative;
    width: 10px;
    flex-shrink: 0;
    cursor: col-resize;
    transition: width 0.2s var(--spring-soft);
  }

  .divider:focus-visible {
    outline: none;
  }

  .divider.collapsed {
    width: 0;
    pointer-events: none;
  }

  .divider::after {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    width: 3px;
    height: 36px;
    margin: -18px 0 0 -1.5px;
    border-radius: 3px;
    background: rgb(var(--ink) / 0.18);
    opacity: 0;
    transition: opacity 0.12s var(--ease);
  }

  .divider:hover::after,
  .divider:focus-visible::after,
  .resizing .divider::after {
    opacity: 1;
  }

  .divider:focus-visible::after {
    background: rgb(var(--ink) / 0.6);
  }

  .crumbs {
    display: grid;
    align-items: center;
    padding-inline-start: var(--lights);
    font-size: 13px;
    color: var(--text-3);
    white-space: nowrap;
    overflow: hidden;
  }

  .line {
    grid-area: 1 / 1;
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
  }

  .ancestors {
    display: flex;
    align-items: center;
    flex: none;
    gap: 4px;
    min-width: 0;
    max-width: 40%;
  }

  .ancestors .part,
  .line .last {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .line .last {
    color: var(--text-2);
  }

  @container (max-width: 136px) {
    .line .ancestors,
    .line > .sep {
      display: none;
    }
  }

  .note {
    display: block;
    text-overflow: ellipsis;
    color: var(--text-2);
  }

  .game {
    display: grid;
  }

  .lane-icon.on {
    color: var(--text);
  }

  .sep {
    display: grid;
    flex: none;
    color: var(--text-4);
  }

  .execute.ok::after {
    opacity: 1;
  }

  .execute.running .label {
    opacity: 0.7;
  }

  .execute.fail {
    background: var(--danger-fill);
    color: var(--danger);
    box-shadow: 0 0 0 0.5px var(--danger-edge);
  }

  .execute.fail::before,
  .execute.fail::after {
    display: none;
  }

  .ex-icon,
  .ex-glyph {
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
  }

  .execute .label {
    min-width: 50px;
    text-align: left;
  }

  @container (max-width: 192px) {
    .execute {
      justify-content: center;
      width: 36px;
      padding: 0;
    }

    .execute .label {
      display: none;
    }
  }

  .spinner {
    width: 14px;
    height: 14px;
    border-radius: 99px;
    border: 1.5px solid rgb(127 127 127 / 0.35);
    border-top-color: currentColor;
    animation: spin 0.7s linear infinite;
  }

  .work {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .code {
    flex: 1;
    min-height: 0;
    border-top: 0.5px solid var(--line);
  }

  .code.hidden {
    display: none;
  }

  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--text-3);
  }

  .empty-logo {
    color: var(--text);
    opacity: 0.9;
    margin-bottom: 8px;
  }

  .empty h2 {
    font: 600 17px var(--font-display);
    color: var(--text);
  }

  .empty p {
    font-size: 13px;
    margin-bottom: 10px;
  }

  .primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 12px 0 10px;
    border-radius: 9px;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    font-size: 13px;
    transition:
      transform 0.12s var(--spring),
      background 0.2s var(--ease);
  }

  .primary:hover {
    background: var(--accent-hover);
  }

  .primary:active {
    transform: scale(0.96);
  }

  .primary :global(.keys) {
    margin-left: 2px;
    color: rgb(var(--on-accent-rgb) / 0.5);
  }
</style>
