<script lang="ts">
  import { onMount, untrack, tick } from "svelte";
  import { slide } from "svelte/transition";
  import { flip } from "svelte/animate";
  import { cubicOut } from "svelte/easing";
  import { api, type Entry, type Root } from "../lib/api";
  import { app, openFile, run, toast, retargetTabs, dropTabsUnder } from "../lib/state.svelte";
  import { tooltip, autofocus, calm, motion } from "../lib/motion";
  import ContextMenu, { type MenuItem } from "./ContextMenu.svelte";
  import Icon from "./Icon.svelte";

  const SCRIPT = /\.(lua|luau|txt|iy)$/i;

  let roots = $state<Root[]>([]);
  let children = $state<Record<string, Entry[]>>({});
  let expanded = $state<string[]>(load());
  let query = $state("");
  let luaOnly = $state(false);
  let renaming = $state<string | null>(null);
  let draft = $state("");
  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);
  let flash = $state<string | null>(null);
  let focusPath = $state<string | null>(null);
  let tree = $state<HTMLDivElement>();
  let rootOrder = $state<string[]>(loadOrder());
  let drag = $state<{ path: string; name: string; dir: boolean; root: string | null; x: number; y: number; target: string | null; slot: number | null; line: number | null } | null>(null);
  let press: { entry: Entry; depth: number; root: Root | undefined; x: number; y: number } | null = null;
  let swallow = false;
  let hover: { path: string; timer: number } | null = null;

  function loadOrder(): string[] {
    try {
      const saved = JSON.parse(localStorage.getItem("ow.rootOrder") || "null");
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  }

  const shown = $derived.by(() => {
    const rank = (id: string, index: number) => {
      const at = rootOrder.indexOf(id);
      return at === -1 ? 100 + index : at;
    };
    return roots.map((root, index) => ({ root, rank: rank(root.id, index) })).sort((a, b) => a.rank - b.rank).map((item) => item.root);
  });

  const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
  const rootAt = (path: string) => roots.find((root) => root.path === path);
  const listsScriptsOnly = (path: string) => rootAt(path)?.scriptsOnly ?? false;
  const keyFor = (path: string) => rootAt(path)?.id ?? path;

  function accepts(dir: string) {
    if (!drag || drag.root) return false;
    if (dir === drag.path || dir.startsWith(drag.path + "/")) return false;
    if (dir === parentOf(drag.path)) return false;
    if (drag.dir && listsScriptsOnly(dir)) return false;
    return true;
  }

  function rowDown(event: PointerEvent, entry: Entry, depth: number, root: Root | undefined) {
    if (event.button !== 0 || renaming || query.trim()) return;
    if ((event.target as HTMLElement).closest("button, input")) return;
    press = { entry, depth, root, x: event.clientX, y: event.clientY };
    window.addEventListener("pointermove", dragMove);
    window.addEventListener("pointerup", dragEnd);
    window.addEventListener("pointercancel", dragStop);
    window.addEventListener("keydown", dragKey, true);
  }

  function dragMove(event: PointerEvent) {
    if (!press) return;
    if (!drag) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5) return;
      const { entry, depth, root } = press;
      drag = { path: entry.path, name: entry.name, dir: entry.dir, root: depth === 0 && root ? root.id : null, x: event.clientX, y: event.clientY, target: null, slot: null, line: null };
      menu = null;
      window.getSelection()?.removeAllRanges();
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.root) aimRoot(event.clientY);
    else aimEntry(event.clientX, event.clientY);
  }

  function aimRoot(y: number) {
    if (!drag || !tree) return;
    const blocks = [...tree.querySelectorAll<HTMLElement>(".block")].filter((block) => block.dataset.root !== drag!.root);
    let slot = blocks.length;
    for (let i = 0; i < blocks.length; i++) {
      const head = (blocks[i].querySelector(".row") ?? blocks[i]).getBoundingClientRect();
      if (y < head.top + head.height / 2) {
        slot = i;
        break;
      }
    }
    const ids = shown.map((root) => root.id);
    const next = ids.filter((id) => id !== drag!.root);
    next.splice(slot, 0, drag.root!);
    if (next.join() === ids.join()) {
      drag.slot = null;
      drag.line = null;
      return;
    }
    drag.slot = slot;
    const edge = slot < blocks.length ? blocks[slot].getBoundingClientRect().top : blocks[blocks.length - 1].getBoundingClientRect().bottom;
    drag.line = Math.round(edge);
  }

  function aimEntry(x: number, y: number) {
    if (!drag) return;
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-path]");
    let target: string | null = null;
    if (el && tree?.contains(el)) {
      const path = el.dataset.path!;
      const dir = el.dataset.dir === "1" ? path : parentOf(path);
      if (accepts(dir)) target = dir;
    }
    drag.target = target;
    const folder = el?.dataset.dir === "1" ? el.dataset.path! : null;
    if (folder !== hover?.path) {
      if (hover) clearTimeout(hover.timer);
      hover = folder ? { path: folder, timer: window.setTimeout(() => openWhileDragging(folder), 650) } : null;
    }
  }

  function openWhileDragging(path: string) {
    if (!drag || hover?.path !== path) return;
    const key = keyFor(path);
    if (!isOpen(key)) expand(key, path, listsScriptsOnly(path));
  }

  function dragKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || !drag) return;
    event.preventDefault();
    event.stopPropagation();
    swallow = true;
    dragStop();
  }

  function dragStop() {
    press = null;
    drag = null;
    if (hover) clearTimeout(hover.timer);
    hover = null;
    window.removeEventListener("pointermove", dragMove);
    window.removeEventListener("pointerup", dragEnd);
    window.removeEventListener("pointercancel", dragStop);
    window.removeEventListener("keydown", dragKey, true);
  }

  function dragEnd() {
    const done = drag ? { ...drag } : null;
    dragStop();
    if (!done) return;
    swallow = true;
    setTimeout(() => (swallow = false), 60);
    if (done.root && done.slot !== null) {
      const next = shown.map((root) => root.id).filter((id) => id !== done.root);
      next.splice(done.slot, 0, done.root);
      rootOrder = next;
      try {
        localStorage.setItem("ow.rootOrder", JSON.stringify(next));
      } catch {}
    } else if (!done.root && done.target) {
      moveEntry(done.path, done.name, done.target);
    }
  }

  function clickGuard(event: MouseEvent) {
    if (!swallow) return;
    swallow = false;
    event.stopPropagation();
    event.preventDefault();
  }

  async function moveEntry(path: string, name: string, dir: string) {
    try {
      const next = await api.movePath(path, dir);
      if (next === path) return;
      retargetTabs(path, next);
      const shift = (item: string) => (item === path || item.startsWith(path + "/") ? next + item.slice(path.length) : item);
      expanded = expanded.map(shift);
      persist();
      for (const key of Object.keys(children)) if (key === path || key.startsWith(path + "/")) delete children[key];
      const from = parentOf(path);
      await Promise.all([fetch(from, listsScriptsOnly(from)), fetch(dir, listsScriptsOnly(dir))]);
      await expand(keyFor(dir), dir, listsScriptsOnly(dir));
      flash = next;
      setTimeout(() => (flash = null), 1200);
    } catch (error) {
      toast("error", `Could not move ${name}`, (error as Error).message);
    }
  }

  function load(): string[] {
    try {
      return JSON.parse(localStorage.getItem("ow.expanded") || "null") ?? ["scripts"];
    } catch {
      return ["scripts"];
    }
  }

  function persist() {
    try {
      localStorage.setItem("ow.expanded", JSON.stringify(expanded));
    } catch {}
  }

  const rootFor = (path: string) =>
    [...roots].sort((a, b) => b.path.length - a.path.length).find((root) => path === root.path || path.startsWith(root.path + "/"));

  const isOpen = (key: string) => expanded.includes(key);

  async function fetch(path: string, scriptsOnly: boolean) {
    try {
      children[path] = await api.listDir(path, scriptsOnly);
    } catch {
      children[path] = [];
    }
  }

  async function refresh() {
    roots = await api.roots().catch(() => []);
    const jobs: Promise<void>[] = [];
    for (const root of roots) {
      if (!root.exists) continue;
      if (isOpen(root.id) || children[root.path]) jobs.push(fetch(root.path, root.scriptsOnly));
    }
    for (const path of Object.keys(children)) {
      if (roots.some((root) => root.path === path)) continue;
      if (isOpen(path)) jobs.push(fetch(path, false));
    }
    await Promise.all(jobs);
  }

  onMount(() => {
    refresh();
  });

  let refreshTimer = 0;
  $effect(() => {
    app.fsTick;
    untrack(() => {
      clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(refresh, 120);
    });
  });

  async function toggle(key: string, path: string, scriptsOnly: boolean) {
    if (isOpen(key)) {
      expanded = expanded.filter((item) => item !== key);
    } else {
      if (!children[path]) await fetch(path, scriptsOnly);
      expanded = [...expanded, key];
    }
    persist();
  }

  async function expand(key: string, path: string, scriptsOnly: boolean) {
    if (!children[path]) await fetch(path, scriptsOnly);
    if (!isOpen(key)) {
      expanded = [...expanded, key];
      persist();
    }
  }

  const visible = (entries: Entry[] | undefined, root: Root | undefined) =>
    (entries ?? []).filter((entry) => entry.dir || !luaOnly || root?.scriptsOnly || SCRIPT.test(entry.name));

  const results = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const all: Entry[] = [];
    for (const list of Object.values(children)) for (const entry of list) if (!entry.dir && entry.name.toLowerCase().includes(q)) all.push(entry);
    const seen = new Set<string>();
    return all.filter((entry) => (seen.has(entry.path) ? false : (seen.add(entry.path), true))).slice(0, 80);
  });

  let indexed = false;
  $effect(() => {
    if (!query.trim() || indexed) return;
    indexed = true;
    untrack(async () => {
      for (const root of roots) {
        if (!root.exists) continue;
        if (!children[root.path]) await fetch(root.path, root.scriptsOnly);
        for (const entry of (children[root.path] ?? []).filter((e) => e.dir).slice(0, 40)) {
          if (!children[entry.path]) await fetch(entry.path, false);
        }
      }
    });
  });

  function where(path: string) {
    const root = rootFor(path);
    if (!root) return "";
    const rel = path.slice(root.path.length + 1).split("/").slice(0, -1);
    return [root.name, ...rel].join(" / ");
  }

  async function createIn(dir: string, rootKey: string, scriptsOnly: boolean, folder = false) {
    try {
      const path = folder ? await api.createFolder(dir, "New Folder") : await api.createFile(dir, "new-script.lua", "");
      await fetch(dir, scriptsOnly);
      await expand(rootKey, dir, scriptsOnly);
      flash = path;
      setTimeout(() => (flash = null), 1200);
      if (!folder) await openFile(path, path.split("/").pop() ?? "new-script.lua");
      startRename(path);
    } catch (error) {
      toast("error", folder ? "Could not create folder" : "Could not create script", (error as Error).message);
    }
  }

  function startRename(path: string) {
    renaming = path;
    draft = path.split("/").pop() ?? "";
  }

  async function commitRename() {
    const path = renaming;
    renaming = null;
    if (!path) return;
    const name = draft.trim();
    if (!name || name === path.split("/").pop()) return;
    try {
      const next = await api.renamePath(path, name);
      retargetTabs(path, next);
      if (expanded.includes(path)) expanded = expanded.map((item) => (item === path ? next : item));
      const parent = path.slice(0, path.lastIndexOf("/"));
      await fetch(parent, rootFor(parent)?.path === parent ? (rootFor(parent)?.scriptsOnly ?? false) : false);
    } catch (error) {
      toast("error", "Could not rename", (error as Error).message);
    }
  }

  async function trash(entry: Entry) {
    try {
      await api.trashPath(entry.path);
      dropTabsUnder(entry.path);
      const parent = entry.path.slice(0, entry.path.lastIndexOf("/"));
      const root = rootFor(parent);
      await fetch(parent, root?.path === parent ? root.scriptsOnly : false);
      toast("info", `Moved ${entry.name} to Trash`, undefined, 2400);
    } catch (error) {
      toast("error", `Could not move ${entry.name} to Trash`, (error as Error).message);
    }
  }

  async function runFile(entry: Entry) {
    try {
      const code = await api.readFile(entry.path);
      await run(code, entry.name, { path: entry.path });
    } catch (error) {
      toast("error", `Could not read ${entry.name}`, (error as Error).message);
    }
  }

  function openMenu(event: MouseEvent, entry: Entry, root?: Root) {
    event.preventDefault();
    openMenuAt(event.clientX, event.clientY, entry, root);
  }

  function openMenuAt(x: number, y: number, entry: Entry, root?: Root) {
    const items: MenuItem[] = [];
    if (entry.dir) {
      const key = root ? root.id : entry.path;
      const scriptsOnly = root?.scriptsOnly ?? false;
      items.push(
        { label: "New script", icon: "documentAdd", run: () => createIn(entry.path, key, scriptsOnly) },
        ...(root?.scriptsOnly ? [] : [{ label: "New folder", icon: "folderAdd" as const, run: () => createIn(entry.path, key, scriptsOnly, true) }]),
        "separator",
        { label: "Reveal in Finder", icon: "open", run: () => api.revealPath(entry.path) },
      );
      if (!root) {
        items.push("separator", { label: "Rename", icon: "rename", run: () => startRename(entry.path) }, { label: "Move to Trash", icon: "trash", danger: true, run: () => trash(entry) });
      }
    } else {
      items.push(
        { label: "Open", icon: "documentText", run: () => openFile(entry.path, entry.name) },
        { label: "Execute", icon: "play", keys: "⌘↩", run: () => runFile(entry) },
        "separator",
        { label: "Rename", icon: "rename", run: () => startRename(entry.path) },
        { label: "Reveal in Finder", icon: "open", run: () => api.revealPath(entry.path) },
        "separator",
        { label: "Move to Trash", icon: "trash", danger: true, run: () => trash(entry) },
      );
    }
    menu = { x, y, items };
  }

  const activePath = $derived(app.active?.path ?? null);
  const rootEntry = (root: Root): Entry => ({ name: root.name, path: root.path, dir: true, size: 0, modified: 0 });

  const order = $derived.by(() => {
    if (query.trim()) return results.map((entry) => entry.path);
    const out: string[] = [];
    const walk = (entry: Entry, depth: number, root: Root) => {
      out.push(entry.path);
      const key = depth === 0 ? root.id : entry.path;
      if (entry.dir && isOpen(key)) for (const child of visible(children[entry.path], root)) walk(child, depth + 1, root);
    };
    for (const root of shown) if (root.exists) walk(rootEntry(root), 0, root);
    return out;
  });

  const current = $derived(focusPath && order.includes(focusPath) ? focusPath : (order[0] ?? null));

  async function focusRow(path: string | undefined) {
    if (!path) return;
    focusPath = path;
    await tick();
    tree?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.focus();
  }

  function rowKey(event: KeyboardEvent, entry: Entry, depth: number, root: Root | undefined) {
    if (event.target !== event.currentTarget) return;
    const index = order.indexOf(entry.path);
    const key = root && depth === 0 ? root.id : entry.path;
    const scriptsOnly = depth === 0 ? (root?.scriptsOnly ?? false) : false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      focusRow(order[Math.max(0, Math.min(order.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))]);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      focusRow(order[event.key === "Home" ? 0 : order.length - 1]);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (!entry.dir) return;
      if (!isOpen(key)) toggle(key, entry.path, scriptsOnly);
      else if (order[index + 1]?.startsWith(entry.path + "/")) focusRow(order[index + 1]);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (entry.dir && isOpen(key)) toggle(key, entry.path, scriptsOnly);
      else if (depth > 0) focusRow(order.slice(0, index).reverse().find((path) => entry.path.startsWith(path + "/")));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (entry.dir) toggle(key, entry.path, scriptsOnly);
      else openFile(entry.path, entry.name);
    } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
      openMenuAt(box.left + 24, box.bottom + 4, entry, depth === 0 ? root : undefined);
    }
  }
</script>

{#snippet label(entry: Entry)}
  {#if renaming === entry.path}
    <input
      class="rename"
      bind:value={draft}
      use:autofocus
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => {
        if (e.key === "Enter") commitRename();
        if (e.key === "Escape") renaming = null;
        e.stopPropagation();
      }}
      onblur={commitRename}
    />
  {:else}
    <span class="name" title={entry.name}>{entry.name}</span>
  {/if}
{/snippet}

{#snippet node(entry: Entry, depth: number, root: Root | undefined)}
  {@const key = root && depth === 0 ? root.id : entry.path}
  {@const open = entry.dir && isOpen(key)}
  <div
    class="row"
    class:dir={entry.dir}
    class:active={!entry.dir && entry.path === activePath}
    class:flash={flash === entry.path}
    class:root={depth === 0}
    class:lifted={drag?.path === entry.path}
    class:target={drag?.target === entry.path}
    style:padding-left="{10 + depth * 14}px"
    data-path={entry.path}
    data-dir={entry.dir ? "1" : undefined}
    role="treeitem"
    aria-selected={!entry.dir && entry.path === activePath}
    aria-expanded={entry.dir ? open : undefined}
    aria-level={depth + 1}
    tabindex={entry.path === current ? 0 : -1}
    onclick={() =>
      entry.dir ? toggle(key, entry.path, depth === 0 ? (root?.scriptsOnly ?? false) : false) : openFile(entry.path, entry.name)}
    ondblclick={() => !entry.dir && runFile(entry)}
    oncontextmenu={(e) => openMenu(e, entry, depth === 0 ? root : undefined)}
    onfocus={() => (focusPath = entry.path)}
    onkeydown={(e) => rowKey(e, entry, depth, root)}
    onpointerdown={(e) => rowDown(e, entry, depth, root)}
  >
    {#if entry.dir}
      <span class="chevron" class:open><Icon name="chevronRight" size={10} /></span>
      <span class="glyph"><Icon name={open ? "folderOpen" : "folder"} size={16} /></span>
    {:else}
      <span class="chevron spacer"></span>
      <span class="glyph"><Icon name="documentText" size={16} /></span>
    {/if}
    {@render label(entry)}
    {#if entry.dir && depth === 0}
      <button
        class="row-add"
        tabindex="-1"
        aria-label="New script in {entry.name}"
        onclick={(e) => {
          e.stopPropagation();
          createIn(entry.path, key, root?.scriptsOnly ?? false);
        }}
      >
        <Icon name="add" size={13} />
      </button>
    {/if}
  </div>
  {#if open}
    <div class="children" class:zone={drag?.target === entry.path} role="group" transition:slide={calm(200)}>
      {#each visible(children[entry.path], root) as child (child.path)}
        {@render node(child, depth + 1, root)}
      {:else}
        <div class="empty-row" style:padding-left="{38 + depth * 14}px">Empty folder</div>
      {/each}
    </div>
  {/if}
{/snippet}

<div class="explorer">
  <div class="search" data-tauri-drag-region>
    <Icon name="search" size={14} />
    <input placeholder="Search" bind:value={query} spellcheck="false" />
    {#if query}
      <button class="mini" onclick={() => (query = "")} aria-label="Clear search"><Icon name="dismissSmall" size={11} /></button>
    {/if}
    <button
      class="mini filter"
      class:on={luaOnly}
      onclick={() => (luaOnly = !luaOnly)}
      aria-pressed={luaOnly}
      aria-label="Show scripts only"
      use:tooltip={{ text: luaOnly ? "Showing scripts only" : "Show scripts only", side: "bottom" }}
    >
      <Icon name="filter" size={14} />
    </button>
  </div>

  <div class="tree" class:dragging={drag !== null} role="tree" aria-label="Files" tabindex="-1" bind:this={tree} onclickcapture={clickGuard}>
    {#if query.trim()}
      {#each results as entry (entry.path)}
        <div
          class="row result"
          class:active={entry.path === activePath}
          data-path={entry.path}
          role="treeitem"
          aria-selected={entry.path === activePath}
          tabindex={entry.path === current ? 0 : -1}
          onclick={() => openFile(entry.path, entry.name)}
          oncontextmenu={(e) => openMenu(e, entry)}
          onfocus={() => (focusPath = entry.path)}
          onkeydown={(e) => rowKey(e, entry, 1, undefined)}
        >
          <span class="glyph"><Icon name="documentText" size={16} /></span>
          <span class="name" title={entry.name}>{entry.name}</span>
          <span class="where" title={where(entry.path)}>{where(entry.path)}</span>
        </div>
      {:else}
        <div class="no-results">No files match "{query}"</div>
      {/each}
    {:else}
      {#each shown.filter((root) => root.exists) as root (root.id)}
        <div class="block" class:lifted={drag?.root === root.id} data-root={root.id} animate:flip={{ duration: motion.reduced ? 0 : 280, easing: cubicOut }}>
          {@render node(rootEntry(root), 0, root)}
        </div>
      {/each}
    {/if}
  </div>
</div>

{#if drag}
  {#if drag.line !== null && tree}
    {@const box = tree.getBoundingClientRect()}
    <div class="insert" style:top="{drag.line - 1}px" style:left="{box.left + 10}px" style:width="{box.width - 20}px"></div>
  {/if}
  <div class="ghost" style:transform="translate({drag.x + 12}px, {drag.y + 10}px)">
    <span class="ghost-card">
      <Icon name={drag.dir ? "folder" : "documentText"} size={15} />
      <span>{drag.name}</span>
    </span>
  </div>
{/if}

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menu.items} onclose={() => (menu = null)} />
{/if}

<style>
  .explorer {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    padding: 0 8px 0 14px;
    color: var(--text-3);
    border-bottom: 0.5px solid var(--line);
    flex-shrink: 0;
  }

  .search input {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    color: var(--text);
  }

  .search input::placeholder {
    color: var(--text-3);
  }

  .mini {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--text-3);
    transition:
      background 0.2s var(--ease),
      color 0.2s var(--ease);
  }

  .mini:hover {
    background: rgb(var(--ink) / 0.06);
    color: var(--text);
  }

  .filter.on {
    background: var(--accent);
    color: var(--on-accent);
  }

  .tree {
    flex: 1;
    overflow-y: auto;
    padding: 6px 6px 8px;
    -webkit-user-select: none;
    user-select: none;
  }

  .tree:focus-visible {
    outline: none;
  }

  .tree.dragging,
  .tree.dragging .row {
    cursor: grabbing;
  }

  .tree.dragging .row:hover:not(.target) {
    background: transparent;
  }

  .row.lifted,
  .block.lifted {
    opacity: 0.38;
  }

  .row.target {
    background: rgb(var(--ink) / 0.11);
    color: var(--text);
    box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.22);
  }

  .children {
    border-radius: 8px;
    transition: background 0.18s var(--ease);
  }

  .children.zone {
    background: rgb(var(--ink) / 0.035);
  }

  .insert {
    position: fixed;
    z-index: 60;
    height: 2px;
    border-radius: 1px;
    background: rgb(var(--ink) / 0.7);
    pointer-events: none;
    animation: insert-in 0.16s var(--ease);
  }

  @keyframes insert-in {
    from {
      opacity: 0;
      transform: scaleX(0.6);
    }
  }

  .ghost {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 70;
    pointer-events: none;
    will-change: transform;
  }

  .ghost-card {
    display: flex;
    align-items: center;
    gap: 7px;
    max-width: 220px;
    height: 30px;
    padding: 0 11px 0 9px;
    border-radius: 9px;
    font-size: 13px;
    white-space: nowrap;
    color: var(--text);
    background: var(--surface-float);
    box-shadow:
      0 0 0 0.5px var(--line-2),
      0 10px 28px rgb(0 0 0 / 0.32),
      0 2px 6px rgb(0 0 0 / 0.2);
    animation: ghost-lift 0.32s var(--spring);
  }

  .ghost-card span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @keyframes ghost-lift {
    from {
      opacity: 0;
      transform: scale(0.92) rotate(-1.5deg);
    }
    60% {
      opacity: 1;
      transform: scale(1.04) rotate(0.6deg);
    }
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding-right: 6px;
    border-radius: 8px;
    color: var(--text-2);
    font-size: 13px;
    white-space: nowrap;
    transition:
      background 0.18s var(--ease),
      color 0.18s var(--ease);
  }

  .row:hover {
    background: rgb(var(--ink) / 0.04);
    color: var(--text);
  }

  .row.active {
    background: rgb(var(--ink) / 0.075);
    color: var(--text);
  }

  .row.root {
    color: var(--text);
  }

  .row:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.5);
  }

  .row.flash {
    animation: flash 1.2s var(--ease);
  }

  @keyframes flash {
    0% {
      background: rgb(var(--ink) / 0.14);
    }
  }

  .chevron {
    display: grid;
    place-items: center;
    width: 12px;
    color: var(--text-3);
    transition: transform 0.2s var(--spring);
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .glyph {
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .row.dir .glyph {
    color: var(--text-2);
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rename {
    flex: 1;
    min-width: 0;
    height: 22px;
    padding: 0 6px;
    margin-left: -6px;
    border-radius: 5px;
    background: var(--bg-sunken);
    box-shadow: 0 0 0 1px rgb(var(--ink) / 0.45);
    font-size: 13px;
  }

  .rename:focus-visible {
    outline: none;
  }

  .row-add {
    position: relative;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 5px;
    color: var(--text-3);
    opacity: 0;
    transition:
      opacity 0.12s var(--ease),
      background 0.12s var(--ease);
  }

  .row-add::before {
    content: "";
    position: absolute;
    inset: -2px;
  }

  .row:hover .row-add,
  .row:focus-visible .row-add {
    opacity: 1;
  }

  .row-add:hover {
    background: rgb(var(--ink) / 0.1);
    color: var(--text);
  }

  .empty-row {
    height: 26px;
    display: flex;
    align-items: center;
    font-size: 12px;
    color: var(--text-3);
  }

  .result {
    padding-left: 10px;
  }

  .where {
    font-size: 11px;
    color: var(--text-3);
    max-width: 45%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .no-results {
    padding: 24px 12px;
    text-align: center;
    font-size: 12px;
    color: var(--text-3);
  }
</style>
