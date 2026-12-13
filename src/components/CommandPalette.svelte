<script lang="ts">
  import {
    app,
    navigate,
    newTab,
    run,
    saveTab,
    setSetting,
    setOpium,
    applyExecutorSettings,
    toast,
    clearHistory,
    toggleSidebar,
    THEMES,
  } from "../lib/state.svelte";
  import { scripts } from "../lib/opium";
  import { api } from "../lib/api";
  import { autofocus, fade } from "../lib/motion";
  import type { IconName } from "../lib/icons";
  import Icon from "./Icon.svelte";
  import Keys from "./Keys.svelte";

  type Action = { id: string; label: string; group: string; icon: IconName; keys?: string; hint?: string; run: () => void };

  let query = $state("");
  let index = $state(0);
  let list: HTMLDivElement;

  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const origin = app.route;

  let overlay: HTMLDivElement;

  const close = () => {
    app.palette = false;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && overlay?.contains(focused)) focused.blur();
    requestAnimationFrame(() => {
      if (app.route === origin && opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
    });
  };

  const executor = async (code: string, title: string) => {
    try {
      await api.execute(code, { all: true });
      toast("success", title);
    } catch (error) {
      toast("error", "Could not reach Roblox", "Make sure Roblox is open with Opiumware, then try again.");
    }
  };

  const actions = $derived.by<Action[]>(() => {
    const active = app.active;
    const items: Action[] = [
      { id: "home", group: "Go to", label: "Home", icon: "home", keys: "⌘1", run: () => navigate("home") },
      { id: "editor", group: "Go to", label: "Editor", icon: "code", keys: "⌘2", run: () => navigate("editor") },
      { id: "instances", group: "Go to", label: "Multi-instance", icon: "roblox", keys: "⌘3", run: () => (app.instances = true) },
      { id: "history", group: "Go to", label: "History", icon: "history", keys: "⌘4", run: () => navigate("history") },
      { id: "settings", group: "Go to", label: "Settings", icon: "settings", keys: "⌘,", run: () => navigate("settings") },
      {
        id: "new",
        group: "Script",
        label: "New script",
        icon: "documentAdd",
        keys: "⌘N",
        run: () => {
          newTab();
          navigate("editor");
        },
      },
    ];
    if (active) {
      items.push(
        { id: "run", group: "Script", label: `Execute ${active.name}`, icon: "play", keys: "⌘↩", run: () => run(active.content, active.name, { path: active.path }) },
        { id: "save", group: "Script", label: `Save ${active.name}`, icon: "save", keys: "⌘S", run: () => saveTab(active.id) },
      );
    }
    for (const item of app.history.slice(0, 3)) {
      items.push({ id: `again-${item.id}`, group: "Run again", label: item.name, icon: "sync", hint: `${item.code.length} chars`, run: () => run(item.code, item.name, { path: item.path ?? null }) });
    }
    if (app.opium) {
      items.push({
        id: "fps",
        group: "Executor",
        label: app.fpsUnlocked ? "Cap frame rate" : "Unlock FPS",
        icon: "speed",
        hint: "setfpscap",
        run: () => setOpium({ fpsCapEnabled: app.fpsUnlocked }),
      });
    }
    items.push(
      { id: "afk", group: "Executor", label: app.settings.antiAfk ? "Turn off Anti-AFK" : "Turn on Anti-AFK", icon: "away", hint: "getconnections", run: () => setSetting("antiAfk", !app.settings.antiAfk) },
      {
        id: "console",
        group: "Executor",
        label: app.settings.console ? "Hide console" : "Show console",
        icon: "console",
        keys: "⇧⌘Y",
        run: () => {
          const on = !app.settings.console;
          setSetting("console", on);
          if (on) navigate("editor");
        },
      },
      { id: "queue", group: "Executor", label: "Clear teleport queue", icon: "broom", hint: "cleartpqueue", run: () => executor(scripts.clearTeleportQueue(), "Teleport queue cleared") },
      {
        id: "apply",
        group: "Executor",
        label: "Re-apply settings to Roblox",
        icon: "refresh",
        run: async () => {
          if (!app.attached) return toast("info", "No Roblox client attached", "Open Roblox with Opiumware first.");
          const ok = await applyExecutorSettings();
          if (ok) toast("success", "Settings applied to Roblox");
          else toast("error", "Could not apply settings", "Check that Roblox is still open, then try again.");
        },
      },
      {
        id: "sidebar",
        group: "Interface",
        label: (app.narrow ? app.peek : app.sidebar) && app.route === "editor" ? "Hide sidebar" : "Show sidebar",
        icon: "panelLeft",
        keys: "⌘B",
        run: () => {
          if (app.route !== "editor") {
            navigate("editor");
            if (!app.sidebar && !app.narrow) toggleSidebar();
            return;
          }
          toggleSidebar();
        },
      },
      ...THEMES.filter((theme) => theme.id !== app.settings.theme && (theme.id !== "custom" || app.settings.customTheme)).map((theme) => ({
        id: `theme-${theme.id}`,
        group: "Appearance",
        label: theme.id === "custom" ? `Use ${app.settings.customTheme?.name ?? "custom"} theme` : `Use ${theme.label} theme`,
        icon: "theme" as const,
        run: () => setSetting("theme", theme.id),
      })),
      { id: "top", group: "Interface", label: app.settings.alwaysOnTop ? "Stop floating on top" : "Float on top", icon: "pin", run: () => setSetting("alwaysOnTop", !app.settings.alwaysOnTop) },
      { id: "motion", group: "Interface", label: app.settings.reduceMotion ? "Turn on animations" : "Reduce motion", icon: "sparkle", run: () => setSetting("reduceMotion", !app.settings.reduceMotion) },
    );
    if (app.history.length) {
      items.push({ id: "clear", group: "Interface", label: "Clear history", icon: "trash", run: clearHistory });
    }
    return items;
  });

  function score(label: string, q: string) {
    if (!q) return 1;
    const text = label.toLowerCase();
    const needle = q.toLowerCase();
    if (text.startsWith(needle)) return 3;
    if (text.includes(needle)) return 2;
    let at = 0;
    for (const ch of needle) {
      at = text.indexOf(ch, at);
      if (at < 0) return 0;
      at++;
    }
    return 1;
  }

  const filtered = $derived(
    actions
      .map((action) => ({ action, score: score(`${action.label} ${action.group} ${action.hint ?? ""}`, query.trim()) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.action),
  );

  $effect(() => {
    query;
    index = 0;
  });

  $effect(() => {
    const el = list?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    el?.scrollIntoView({ block: "nearest" });
  });

  function choose(action: Action | undefined) {
    if (!action) return;
    close();
    action.run();
  }

  function key(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      index = Math.min(filtered.length - 1, index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      index = Math.max(0, index - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(filtered[index]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      event.preventDefault();
    }
  }
</script>

<div class="overlay" bind:this={overlay} onpointerdown={close} role="presentation" out:fade|global={{ duration: 120 }}>
  <div class="palette" onpointerdown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Command palette" tabindex="-1">
    <div class="search">
      <Icon name="search" size={16} />
      <input
        placeholder="Search commands"
        bind:value={query}
        onkeydown={key}
        use:autofocus={false}
        spellcheck="false"
        autocomplete="off"
        role="combobox"
        aria-expanded="true"
        aria-controls="cmd-list"
        aria-autocomplete="list"
        aria-activedescendant={filtered[index] ? `cmd-${filtered[index].id}` : undefined}
      />
    </div>
    <div class="list" id="cmd-list" bind:this={list} role="listbox" aria-label="Commands">
      {#each filtered as action, i (action.id)}
        {#if i === 0 || filtered[i - 1].group !== action.group}
          <div class="group" role="presentation">{action.group}</div>
        {/if}
        <button
          class="row"
          class:selected={i === index}
          id="cmd-{action.id}"
          data-index={i}
          role="option"
          tabindex="-1"
          aria-selected={i === index}
          onpointermove={() => (index = i)}
          onclick={() => choose(action)}
        >
          <span class="glyph"><Icon name={action.icon} size={16} /></span>
          <span class="label" title={action.label}>{action.label}</span>
          {#if action.hint}<span class="hint mono">{action.hint}</span>{/if}
          {#if action.keys}<span class="shortcut"><Keys combo={action.keys} /></span>{/if}
        </button>
      {:else}
        <div class="empty">No commands match "{query}" <button class="clear" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={() => (query = "")}>Clear</button></div>
      {/each}
    </div>
    <footer class="foot">
      <span><Keys combo="↑" variant="cap" /><Keys combo="↓" variant="cap" /> Navigate</span>
      <span><Keys combo="↩" variant="cap" /> Run</span>
      <span><Keys combo="esc" variant="cap" /> Close</span>
    </footer>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding: 64px 24px 24px;
    background: var(--scrim);
    animation: fade-in 0.16s ease-out;
  }

  .palette {
    width: min(520px, 100%);
    max-height: min(400px, 100%);
    display: flex;
    flex-direction: column;
    border-radius: var(--r-panel);
    background: var(--surface-float);
    backdrop-filter: var(--float-blur);
    -webkit-backdrop-filter: var(--float-blur);
    box-shadow:
      inset 0 0 0 0.5px var(--line-2),
      inset 0 1px 0 rgb(var(--ink) / 0.04),
      0 24px 60px -12px rgb(0 0 0 / calc(0.75 * var(--shade))),
      0 8px 20px -8px rgb(0 0 0 / calc(0.6 * var(--shade)));
    overflow: hidden;
    transform-origin: 50% 0%;
    animation: drop-in 0.24s var(--ease);
  }

  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 46px;
    padding: 0 16px;
    flex: none;
    color: var(--text-3);
    border-bottom: 0.5px solid var(--line);
  }

  .search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    font-size: 14px;
    color: var(--text);
  }

  .search input:focus-visible {
    outline: none;
  }

  .search input::placeholder {
    color: var(--text-3);
  }

  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 6px 6px;
  }

  .group {
    padding: 10px 10px 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-3);
  }

  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 32px;
    padding: 0 10px;
    border-radius: 8px;
    color: var(--text-2);
    font-size: 13px;
    text-align: left;
  }

  .row:focus-visible {
    outline: none;
  }

  .row.selected {
    background: var(--row-selected);
    box-shadow: var(--row-selected-edge);
    color: var(--text);
  }

  .glyph {
    display: grid;
    place-items: center;
    width: 16px;
    color: var(--text-3);
  }

  .selected .glyph {
    color: var(--text);
  }

  .label {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hint {
    font-size: 11px;
    color: var(--text-3);
  }

  .selected .hint {
    color: var(--text-2);
  }

  .shortcut {
    display: flex;
    margin-left: 12px;
  }

  .selected .shortcut :global(.keys) {
    color: var(--text-2);
  }

  .empty {
    padding: 28px 16px;
    text-align: center;
    font-size: 13px;
    color: var(--text-3);
  }

  .clear {
    padding: 4px 6px;
    margin: -4px -6px -4px -2px;
    color: var(--text-2);
    transition: color 0.12s var(--ease);
  }

  .clear:hover {
    color: var(--text);
  }

  .foot {
    display: flex;
    align-items: center;
    gap: 16px;
    height: 32px;
    padding: 0 16px;
    flex: none;
    border-top: 0.5px solid var(--line);
    font-size: 11px;
    color: var(--text-3);
  }

  .foot span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .foot span :global(.keys.cap + .keys.cap) {
    margin-left: -3px;
  }

</style>
