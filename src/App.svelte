<script lang="ts">
  import { onMount } from "svelte";
  import { app, init, navigate, newTab, closeTab, saveTab, run, toggleSidebar, cycleTab, setSetting } from "./lib/state.svelte";
  import { quintOut } from "svelte/easing";
  import { inTauri, win } from "./lib/api";
  import { motion } from "./lib/motion";
  import { backdrops, loadBackdrop } from "./lib/backdrop.svelte";
  import { applyTexture } from "./lib/textures";
  import { haptic } from "./lib/haptics";
  import { listenSelectAll, listenCloseTab, listenQuickScript } from "./lib/selectall";
  import Toasts from "./components/Toasts.svelte";
  import CommandPalette from "./components/CommandPalette.svelte";
  import DockHost from "./components/DockHost.svelte";
  import Home from "./views/Home.svelte";
  import Editor from "./views/Editor.svelte";
  import History from "./views/History.svelte";
  import Settings from "./views/Settings.svelte";
  import InstancePanel from "./components/InstancePanel.svelte";

  const ROUTES = ["home", "editor", "history", "settings"] as const;
  const VIEWS = { home: Home, history: History, settings: Settings };

  let visited = $state<Record<string, boolean>>({});
  let layers = $state<Record<string, HTMLElement>>({});

  $effect(() => {
    if (!app.ready) return;
    const { texture, textureDim, textureMask } = app.settings;
    const image = texture === "custom" ? backdrops.texture.image : null;
    if (texture === "custom" && !image) loadBackdrop("texture");
    applyTexture(texture, textureDim !== false, textureMask !== false, image);
  });

  $effect(() => {
    const route = app.route;
    visited[route] = true;
    requestAnimationFrame(() => {
      const layer = layers[route];
      const current = document.activeElement as HTMLElement | null;
      if (current && current !== document.body && !layer?.contains(current) && current.closest(".layer")) current.blur();
      if (route !== "editor" && layer && (!document.activeElement || document.activeElement === document.body)) layer.focus({ preventScroll: true });
    });
  });

  const REACH = 12;
  const RELEASE = 40;
  const LIFT = 14;
  const LIFT_MS = 300;

  let lift = $state(0);
  let lifted = false;
  let liftTimer = 0;
  let liftFrame = 0;

  function raise(on: boolean, instant = false) {
    clearTimeout(liftTimer);
    liftTimer = 0;
    if (lifted === on && (!instant || lift === (on ? LIFT : 0))) return;
    lifted = on;
    cancelAnimationFrame(liftFrame);
    const to = on ? LIFT : 0;
    const from = lift;
    if (on) haptic("align");
    if (instant || motion.reduced || from === to) {
      lift = to;
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / LIFT_MS);
      lift = Math.round((from + (to - from) * quintOut(t)) * 2) / 2;
      if (t < 1) liftFrame = requestAnimationFrame(step);
    };
    liftFrame = requestAnimationFrame(step);
  }

  let fullscreen = false;
  let fullscreenChecks: number[] = [];

  async function syncFullscreen() {
    const on = await win.fullscreen();
    if (on === fullscreen) return;
    fullscreen = on;
    document.documentElement.classList.toggle("fullscreen", on);
    if (on) raise(false, true);
  }

  function resized() {
    raise(false, true);
    fullscreenChecks.forEach(clearTimeout);
    fullscreenChecks = [120, 700, 1600].map((ms) => window.setTimeout(syncFullscreen, ms));
  }

  function hover(event: PointerEvent) {
    if (event.pointerType === "touch" || fullscreen) return;
    const y = window.innerHeight - event.clientY;
    if (lifted) {
      if (y > RELEASE) raise(false);
      return;
    }
    if (y > REACH || event.buttons || app.palette || app.instances) {
      clearTimeout(liftTimer);
      liftTimer = 0;
      return;
    }
    if (!liftTimer) liftTimer = window.setTimeout(() => raise(true), 90);
  }

  onMount(() => {
    if (!inTauri) document.documentElement.classList.add("web");
    syncFullscreen();
    const offSelectAll = listenSelectAll();
    const offCloseTab = listenCloseTab(() => {
      if (app.route === "editor" && app.active) closeTab(app.active.id);
      else win.close();
    });
    const offQuickScript = listenQuickScript((script) => run(script.code, script.name));
    init()
      .catch(() => {})
      .finally(() => win.show().catch(() => {}));
    return () => {
      offSelectAll();
      offCloseTab();
      offQuickScript();
    };
  });

  function key(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;
    const k = event.key.toLowerCase();
    const routes = { "1": "home", "2": "editor", "4": "history" } as const;
    const bracket = event.code === "BracketLeft" ? -1 : event.code === "BracketRight" ? 1 : 0;
    if (app.route === "editor" && ((event.shiftKey && event.metaKey && bracket) || (event.ctrlKey && k === "tab"))) {
      event.preventDefault();
      cycleTab(bracket ? (bracket as 1 | -1) : event.shiftKey ? -1 : 1);
    } else if (k === "y" && event.shiftKey) {
      event.preventDefault();
      const on = !app.settings.console;
      setSetting("console", on);
      if (on && app.route !== "editor") navigate("editor");
    } else if (k === "b" && app.route === "editor") {
      event.preventDefault();
      toggleSidebar();
    } else if (k === "k") {
      event.preventDefault();
      app.instances = false;
      app.palette = !app.palette;
    } else if (k === "3") {
      event.preventDefault();
      app.palette = false;
      app.instances = !app.instances;
    } else if (k in routes) {
      event.preventDefault();
      navigate(routes[k as keyof typeof routes]);
    } else if (k === ",") {
      event.preventDefault();
      navigate("settings");
    } else if (k === "n") {
      event.preventDefault();
      newTab();
      navigate("editor");
    } else if (k === "s" && app.active) {
      event.preventDefault();
      saveTab(app.active.id);
    } else if ((k === "enter" || k === "r") && app.active) {
      event.preventDefault();
      run(app.active.content, app.active.name, { path: app.active.path });
    } else if (k === "w" && app.route === "editor" && app.active) {
      event.preventDefault();
      closeTab(app.active.id);
    }
  }
</script>

<svelte:window onkeydown={key} onpointermove={hover} onblur={() => raise(false)} onresize={resized} />
<svelte:document onmouseleave={() => raise(false)} />

<div class="shell" class:ready={app.ready} data-tauri-drag-region>
  <main class="stage" style:--stage-lift="{lift}px" data-tauri-drag-region>
    {#if app.ready}
      {#each ROUTES as route (route)}
        {#if visited[route] || app.route === route}
          <div class="layer" class:shown={app.route === route} aria-hidden={app.route !== route} tabindex="-1" bind:this={layers[route]} data-tauri-drag-region>
            {#if route === "editor"}
              <Editor active={app.route === "editor"} />
            {:else}
              {@const View = VIEWS[route]}
              <View />
            {/if}
          </div>
        {/if}
      {/each}
    {/if}
  </main>
  <DockHost />
  <Toasts />
  {#if app.instances}
    <InstancePanel />
  {/if}
  {#if app.palette}
    <CommandPalette />
  {/if}
</div>

<style>
  .shell {
    position: relative;
    height: 100%;
    overflow: hidden;
    opacity: 0;
    transition: opacity 0.4s var(--ease);
  }

  .shell.ready {
    opacity: 1;
  }

  .stage {
    position: absolute;
    top: 10px;
    right: 10px;
    bottom: calc(10px + var(--stage-lift, 0px));
    left: 10px;
  }

  .layer {
    position: absolute;
    inset: 0;
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
    transition:
      opacity 0.12s linear,
      visibility 0s linear 0.12s;
  }

  .layer.shown {
    visibility: visible;
    opacity: 1;
    pointer-events: auto;
    transition: none;
    animation: rise-in 0.28s var(--ease);
  }

  .layer:focus-visible {
    outline: none;
  }

  :global(.ow-tip) {
    position: fixed;
    z-index: 100;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 9px;
    border-radius: 7px;
    background: var(--surface-float);
    backdrop-filter: var(--float-blur);
    -webkit-backdrop-filter: var(--float-blur);
    box-shadow: var(--shadow-float);
    color: var(--text);
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.12s var(--ease);
  }

  :global(.ow-tip[data-side="right"]) {
    transform: translate(0, -50%);
  }

  :global(.ow-tip[data-side="bottom"]) {
    transform: translate(-50%, 0);
  }

  :global(.ow-tip[data-side="top"]) {
    transform: translate(-50%, -100%);
  }

  :global(.ow-tip.show) {
    opacity: 1;
  }

  :global(.ow-tip .keys) {
    color: var(--text-3);
  }
</style>
