<script lang="ts">
  import { untrack } from "svelte";
  import { app, navigate, newTab, openFile, run, toast } from "../lib/state.svelte";
  import { api, type Entry, type Root } from "../lib/api";
  import { greeting, displayName } from "../lib/time";
  import { tooltip, rise, fade } from "../lib/motion";
  import Icon from "../components/Icon.svelte";
  import Keys from "../components/Keys.svelte";
  import { homeImage } from "../lib/home-art";
  import { backdrops, loadBackdrop } from "../lib/backdrop.svelte";

  type RootId = "scripts" | "autoexec" | "workspace" | "unsaved";
  type Item = { key: string; name: string; root: RootId; path: string | null; code: string | null; at: number; kind: "ran" | "failed" | "edited" };

  const SCRIPT = /\.(lua|luau|txt|iy)$/i;
  const LIMIT = 12;
  const VERB = { ran: "Ran", failed: "Failed", edited: "Edited" } as const;
  const WHERE: Record<RootId, string> = { scripts: "", autoexec: " in Auto-Execute", workspace: " in Workspace", unsaved: ", not saved" };

  let now = $state(Date.now());
  let roots = $state<Root[]>([]);
  let files = $state<(Entry & { root: RootId })[]>([]);
  let selectedKey = $state<string | null>(null);
  const travel = { dir: 1 };
  const art = $derived(homeImage(app.settings.homeImage));
  const custom = $derived(app.settings.homeImage === "custom");
  const NEUTRAL = ["#f2f2f2", "#a3a3a3"];
  const ink = $derived(custom ? NEUTRAL : art.ink);
  const image = $derived(custom ? backdrops.home.image : null);
  const picture = $derived(image ? (app.settings.reduceMotion ? image.poster : image.url) : art.url);

  $effect(() => {
    if (custom) loadBackdrop("home");
  });

  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 20_000);
    return () => clearInterval(timer);
  });

  $effect(() => {
    app.fsTick;
    untrack(load);
  });

  async function load() {
    const found = await api.roots().catch(() => [] as Root[]);
    roots = found;
    const out: (Entry & { root: RootId })[] = [];
    await Promise.all(
      found
        .filter((root) => root.exists)
        .map(async (root) => {
          const entries = await api.listDir(root.path, root.scriptsOnly).catch(() => [] as Entry[]);
          for (const entry of entries) if (!entry.dir && SCRIPT.test(entry.name)) out.push({ ...entry, root: root.id as RootId });
        }),
    );
    files = out;
  }

  function rootOf(path: string): RootId {
    const match = [...roots].sort((a, b) => b.path.length - a.path.length).find((root) => path.startsWith(root.path + "/"));
    return (match?.id as RootId) ?? "unsaved";
  }

  const items = $derived.by(() => {
    const out: Item[] = files.map((file) => ({ key: file.path, name: file.name, root: file.root, path: file.path, code: null, at: file.modified, kind: "edited" }));
    const byPath = new Map(out.map((item) => [item.path as string, item]));
    const byName = new Map<string, Item[]>();
    for (const item of out) byName.set(item.name, [...(byName.get(item.name) ?? []), item]);
    const extra = new Map<string, Item>();
    for (const entry of app.history) {
      const kind = entry.ok ? "ran" : "failed";
      const named = byName.get(entry.name);
      const target = entry.path ? byPath.get(entry.path) : named?.length === 1 ? named[0] : undefined;
      if (target) {
        if (entry.at > target.at) {
          target.at = entry.at;
          target.kind = kind;
        }
        continue;
      }
      const key = entry.path ?? `run:${entry.name}`;
      if (extra.has(key)) continue;
      extra.set(key, { key, name: entry.name, root: entry.path ? rootOf(entry.path) : "unsaved", path: entry.path ?? null, code: entry.code, at: entry.at, kind });
    }
    return [...out, ...extra.values()].sort((a, b) => b.at - a.at);
  });

  const slides = $derived(items.slice(0, LIMIT));
  const total = $derived(slides.length + 1);
  const index = $derived(selectedKey ? slides.findIndex((slide) => slide.key === selectedKey) + 1 : 0);
  const current = $derived(index > 0 ? slides[index - 1] : null);

  const status = $derived.by(() => {
    const clients = app.roblox;
    if (!clients.length) return "Roblox is not open";
    if (clients.length === 1) return `Attached to Roblox, port ${clients[0].port}`;
    const route = app.settings.executeAll ? (clients.length === 2 ? "runs go to both" : `runs go to all ${clients.length}`) : `runs go to ${clients[0].port}`;
    return `Attached to ${clients.length} clients, ${route}`;
  });

  const brief = $derived(!app.roblox.length ? "Not attached" : app.roblox.length === 1 ? "Attached" : `${app.roblox.length} attached`);

  function since(at: number) {
    const minutes = Math.floor(Math.max(0, now - at) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return "yesterday";
    if (days < 7) return `${days} days ago`;
    return `on ${new Date(at).toLocaleDateString(undefined, { month: "long", day: "numeric" })}`;
  }

  function split(name: string) {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  }

  function step(delta: number) {
    const next = (index + delta + total) % total;
    travel.dir = delta < 0 ? -1 : 1;
    selectedKey = next ? slides[next - 1].key : null;
  }

  function create() {
    newTab();
    navigate("editor");
  }

  async function open(item: Item) {
    if (item.path) {
      const exists = await api.readFile(item.path).then(
        () => true,
        () => false,
      );
      if (exists || !item.code) {
        if (await openFile(item.path, item.name)) navigate("editor");
        return;
      }
    }
    newTab(item.code ?? "", item.name);
    navigate("editor");
  }

  async function runItem(item: Item) {
    if (!app.attached) {
      toast("info", "Roblox is not open", "Open Roblox with Opiumware, then run it again.");
      return;
    }
    const code = item.path ? await api.readFile(item.path).catch(() => item.code ?? "") : (item.code ?? "");
    await run(code, item.name, { path: item.path });
  }

  function revealScripts() {
    const root = roots.find((r) => r.id === "scripts");
    if (root) api.revealPath(root.path).catch(() => {});
  }

  function blocked(event: KeyboardEvent) {
    return event.defaultPrevented || app.route !== "home" || app.palette;
  }

  function windowKey(event: KeyboardEvent) {
    if (blocked(event)) return;
    if (event.metaKey && event.shiftKey && event.key.toLowerCase() === "o") {
      event.preventDefault();
      revealScripts();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable='true'], [role='menu'], [role='slider'], [role='radiogroup']")) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "Escape" && index) {
      event.preventDefault();
      travel.dir = -1;
      selectedKey = null;
    } else if (event.key === "Enter" && !target?.closest("button, a")) {
      event.preventDefault();
      if (current) open(current);
      else create();
    }
  }

  function runKey(event: KeyboardEvent) {
    if (blocked(event) || !current || !event.metaKey || event.shiftKey || event.altKey || event.key !== "Enter") return;
    event.preventDefault();
    runItem(current);
  }
</script>

<svelte:window onkeydown={windowKey} onkeydowncapture={runKey} />

<section class="home" data-theme="midnight" aria-label="Home" style:--ink-a={ink[0]} style:--ink-b={ink[1]}>
  <picture>
    {#if image}
      <source srcset={image.poster} media="(prefers-reduced-motion: reduce)" />
    {/if}
    <img class="art" src={picture} style:object-position={custom ? "50% 50%" : art.focus} alt="" decoding="async" draggable="false" />
  </picture>
  <div class="shade"></div>

  <header class="top" data-tauri-drag-region>
    <button class="status" class:off={!app.attached} onclick={() => (app.instances = true)} aria-label="{status}. Open multi-instance" use:tooltip={{ text: "Multi-instance", side: "bottom", keys: "⌘3" }}>
      <span class="status-text">{brief}</span>
    </button>
    <button class="capsule round" onclick={revealScripts} aria-label="Show scripts folder in Finder" use:tooltip={{ text: "Show scripts folder", side: "bottom", keys: "⇧⌘O" }}>
      <Icon name="folderOpen" size={16} />
    </button>
  </header>

  <div class="copy">
    <div aria-live="polite">
      {#key current?.key ?? ""}
        <div in:rise={{ x: travel.dir * 16, y: 0, duration: 320 }}>
          {#if current}
            {@const parts = split(current.name)}
            <h1 class="headline" title={current.name}>{parts[0]}<span class="ext">{parts[1]}</span></h1>
            <p class="sub" class:bad={current.kind === "failed"}>{VERB[current.kind]} {since(current.at)}{WHERE[current.root]}</p>
          {:else}
            <h1 class="headline greet"><span class="tone">{greeting(new Date(now))},</span><span class="name">{displayName(app.user?.username)}</span></h1>
          {/if}
        </div>
      {/key}
    </div>
    <div class="actions">
      {#if current}
        <button class="capsule large" onclick={() => current && open(current)} in:fade>
          <span>Open</span>
          <Keys combo="↩" />
        </button>
        <button
          class="capsule round large play"
          disabled={!app.attached}
          aria-label="Run {current.name}"
          onclick={() => current && runItem(current)}
          use:tooltip={{ text: "Run", side: "top", keys: "⌘↩" }}
          in:fade
        >
          <Icon name="playSmall" size={16} />
        </button>
      {:else}
        <button class="capsule large" onclick={create} in:fade>
          <span>New script</span>
          <Keys combo="⌘N" />
        </button>
      {/if}
    </div>
  </div>
  {#if slides.length}
    <div class="arrows">
      {#if current}<span class="position" in:fade>{index} of {slides.length}</span>{/if}
      <button class="capsule round large" onclick={() => step(-1)} aria-label="Previous" use:tooltip={{ text: "Previous", side: "top", keys: "←" }}>
        <Icon name="back" size={20} />
      </button>
      <button class="capsule round large" onclick={() => step(1)} aria-label="Next" use:tooltip={{ text: "Next", side: "top", keys: "→" }}>
        <Icon name="forward" size={20} />
      </button>
    </div>
  {/if}
</section>

<style>
  .home {
    position: relative;
    height: 100%;
    overflow: hidden;
    container-type: size;
    border-radius: var(--r-panel);
    background: var(--base-solid);
    box-shadow:
      var(--panel-edge),
      0 10px 30px -20px rgb(0 0 0 / calc(0.8 * var(--shade)));
    color: var(--text);
    isolation: isolate;
  }

  .art {
    position: absolute;
    inset: 0;
    z-index: -2;
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }

  .shade {
    position: absolute;
    inset: 0;
    z-index: -1;
    background:
      linear-gradient(to bottom, rgb(0 0 0 / 0.3) 0%, rgb(0 0 0 / 0) 24%),
      linear-gradient(to top, rgb(0 0 0 / 0.5) 0%, rgb(0 0 0 / 0.18) 38%, rgb(0 0 0 / 0) 60%),
      linear-gradient(to right, rgb(0 0 0 / 0.3) 0%, rgb(0 0 0 / 0) 50%);
    pointer-events: none;
  }

  .top {
    --status-inset: 10px;
    --status-clear: var(--status-inset);
    --status-lift: calc(var(--dock-inset) - var(--home-dock-inset));
    position: absolute;
    top: var(--home-dock-inset);
    left: calc(var(--chrome-gutter) + var(--lights) - var(--status-inset));
    right: var(--chrome-gutter);
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: var(--dock-height);
  }

  :global(html.fullscreen) .top {
    --status-clear: 0px;
    --status-lift: 0px;
  }

  .top .capsule.round {
    width: 36px;
    height: 36px;
    border-radius: 10px;
  }

  .status {
    position: relative;
    top: var(--status-lift);
    display: flex;
    align-items: center;
    min-width: 0;
    max-width: calc(50cqi - var(--dock-width) / 2 - 2 * var(--chrome-gutter) - var(--lights) + var(--status-inset) - var(--status-clear));
    margin-inline-start: var(--status-clear);
    height: 32px;
    padding-inline: var(--status-inset);
    border-radius: 9px;
    font-size: 13px;
    font-weight: 500;
    letter-spacing: -0.08px;
    color: var(--text);
    text-align: start;
    transition: background 0.15s var(--ease);
  }

  .status:hover {
    background: rgb(var(--ink) / 0.1);
  }

  .status.off {
    color: rgb(255 255 255 / 0.82);
  }

  .status-text {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }

  .copy {
    position: absolute;
    left: 30px;
    bottom: 30px;
    max-width: min(560px, 62cqi);
  }

  .headline {
    display: -webkit-box;
    overflow: hidden;
    font: 600 clamp(30px, 5.6cqi, 52px) / 1.04 var(--font-display);
    letter-spacing: -0.028em;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .greet {
    display: block;
    overflow: visible;
    font-size: clamp(34px, 6.6cqi, 64px);
    line-height: 1.02;
    letter-spacing: -0.035em;
  }

  .tone,
  .name {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .tone {
    margin-bottom: -0.16em;
    padding-bottom: 0.16em;
    background: linear-gradient(180deg, var(--ink-a) 8%, var(--ink-b) 92%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    -webkit-text-fill-color: transparent;
  }

  .name {
    padding-bottom: 0.12em;
    color: #fff;
  }

  .ext {
    color: var(--text-3);
  }

  .sub {
    margin-top: 10px;
    overflow: hidden;
    font-size: 15px;
    line-height: 20px;
    letter-spacing: -0.15px;
    color: var(--text-2);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .sub.bad {
    color: var(--danger);
  }


  .actions,
  .arrows {
    display: flex;
    align-items: center;
    gap: 8px;
    pointer-events: auto;
  }

  .arrows {
    position: absolute;
    right: 30px;
    bottom: 30px;
    height: 36px;
  }

  .actions {
    height: 36px;
    margin-top: 20px;
  }

  .position {
    margin-inline-end: 8px;
    font-size: 13px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .play :global(.icon) {
    transform: translateX(1px);
  }

  @container (max-height: 430px) {
    .copy,
    .arrows {
      bottom: 24px;
    }

    .sub {
      margin-top: 8px;
      font-size: 14px;
    }

    .actions {
      margin-top: 16px;
    }
  }
</style>
