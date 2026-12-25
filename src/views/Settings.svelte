<script lang="ts">
  import { onMount, tick } from "svelte";
  import { getVersion } from "@tauri-apps/api/app";
  import { app, setSetting, setOpium, toast, clearConsole, loadTheme, copyThemeFormat, showPane, refreshRoblox, THEMES, TEXTURES, FIXES, fixes, fixBusy, runFix, resetFix, type ThemeId, type FixId, type SettingsPane } from "../lib/state.svelte";
  import { api, inTauri, type BackgroundSlot } from "../lib/api";
  import { scripts } from "../lib/opium";
  import type { IconName } from "../lib/icons";
  import { fade, pop, rise, smoothHeight } from "../lib/motion";
  import { HOME_IMAGES, homeImage } from "../lib/home-art";
  import { backdrops, loadBackdrop } from "../lib/backdrop.svelte";
  import ContextMenu, { type MenuItem } from "../components/ContextMenu.svelte";
  import CustomImage from "../components/CustomImage.svelte";
  import Toggle from "../components/Toggle.svelte";
  import Slider from "../components/Slider.svelte";
  import Icon from "../components/Icon.svelte";
  import midnightThumb from "../assets/themes/midnight.jpg";
  import graphiteThumb from "../assets/themes/graphite.jpg";
  import blackThumb from "../assets/themes/black.jpg";
  import glassThumb from "../assets/themes/glass.jpg";
  import lightThumb from "../assets/themes/light.jpg";

  const THUMBS: Record<Exclude<ThemeId, "custom">, string> = {
    midnight: midnightThumb,
    graphite: graphiteThumb,
    black: blackThumb,
    glass: glassThumb,
    light: lightThumb,
  };

  let liveCap = $state<number | null>(null);
  let liveFont = $state<number | null>(null);
  let confirming = $state<FixId | null>(null);
  let version = $state("0.1.0");

  onMount(() => {
    if (inTauri) getVersion().then((value) => (version = value)).catch(() => {});
    refreshRoblox();
  });

  const chip = $derived(app.caps.arch === "aarch64" ? "Apple Silicon" : app.caps.arch === "x86_64" ? "Intel" : app.caps.arch || "Unknown");
  const macos = $derived(/^\d/.test(app.caps.os) ? `macOS ${app.caps.os}` : "Unknown");

  function clearOutput() {
    clearConsole();
    if (app.attached) action(scripts.clearConsole(), "Console cleared");
    else toast("success", "Console cleared", undefined, 2000);
  }

  async function action(code: string, done: string) {
    if (!app.attached) {
      toast("info", "Roblox is not open", "Open Roblox with Opiumware first.");
      return;
    }
    try {
      await api.execute(code, { all: true });
      toast("success", done, undefined, 2000);
    } catch {
      toast("error", "Could not reach Roblox", "Make sure Roblox is open with Opiumware, then try again.");
    }
  }

  async function revealRoot() {
    const roots = await api.roots().catch(() => []);
    const base = roots.find((root) => root.id === "scripts");
    if (base) api.revealPath(base.path).catch(() => {});
  }

  function resetTutorial() {
    app.flags = { visitedSettings: false, openedScript: false, dismissedTutorial: false };
    localStorage.setItem("ow.flags", JSON.stringify(app.flags));
    toast("success", "Tutorial reset");
  }

  function start(id: FixId) {
    confirming = null;
    runFix(id);
  }

  function phase(id: FixId, index: number) {
    const state = fixes[id];
    const steps = FIXES.find((fix) => fix.id === id)!.steps;
    if (state.status === "done") return "done";
    const at = Math.max(0, steps.findIndex((step) => step.id === state.step));
    if (index < at) return "done";
    if (index > at) return "next";
    return state.status === "failed" ? "failed" : "now";
  }

  const opium = $derived(app.opium);
  const robloxNote = $derived(!app.robloxVersion ? "Checking Roblox…" : app.robloxVersion.upToDate ? "Up to date" : app.robloxVersion.latest ? "Update available" : "Could not check");

  const SECTIONS: { id: SettingsPane; label: string; icon: IconName }[] = [
    { id: "appearance", label: "Appearance", icon: "theme" },
    { id: "editor", label: "Editor", icon: "code" },
    { id: "roblox", label: "Roblox", icon: "roblox" },
    { id: "fixes", label: "Fixes", icon: "wrench" },
    { id: "about", label: "About", icon: "laptop" },
  ];

  let nav = $state<HTMLDivElement>();

  function navKey(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const index = SECTIONS.findIndex((section) => section.id === app.pane);
    const next = SECTIONS[(index + (event.key === "ArrowDown" ? 1 : -1) + SECTIONS.length) % SECTIONS.length];
    showPane(next.id);
    requestAnimationFrame(() => nav?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus());
  }

  let themeGroup = $state<HTMLDivElement>();
  let chooser = $state<HTMLInputElement>();

  const custom = $derived(app.settings.customTheme);
  const customStyle = $derived(custom ? custom.vars.map(([name, value]) => `${name}:${value}`).join(";") : "");

  function themeKey(event: KeyboardEvent) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    const choices = THEMES.filter((t) => t.id !== "custom" || custom);
    const index = choices.findIndex((t) => t.id === app.settings.theme);
    const next = choices[(index + step + choices.length) % choices.length];
    setSetting("theme", next.id);
    requestAnimationFrame(() => themeGroup?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus());
  }

  function pickTheme(id: ThemeId) {
    if (id === "custom" && !custom) chooser?.click();
    else setSetting("theme", id);
  }

  async function chosen(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) await loadTheme(file);
  }

  const art = $derived(homeImage(app.settings.homeImage));
  const customArt = $derived(app.settings.homeImage === "custom");
  const saved = $derived(app.settings.background);
  const artThumb = $derived(customArt ? backdrops.home.image?.poster : art.thumb);
  let artMenu = $state<{ x: number; y: number } | null>(null);
  let customSlot = $state<BackgroundSlot | null>(null);
  let artPicker = $state<HTMLButtonElement>();
  let texturePicker = $state<HTMLButtonElement>();

  $effect(() => {
    if (saved && (customArt || artMenu)) loadBackdrop("home");
    if (app.settings.textureBackground && textureMenu) loadBackdrop("texture");
  });

  function customItems(slot: BackgroundSlot, available: boolean, active: boolean): MenuItem[] {
    return [
      "separator",
      ...(available ? [{
        label: "Custom",
        image: backdrops[slot].image?.poster,
        checked: active,
        run: () => {
          customSlot = null;
          if (slot === "home") setSetting("homeImage", "custom");
          else setSetting("texture", "custom");
        },
      }] : []),
      { label: available ? "Edit custom image..." : "Custom...", run: () => (customSlot = slot) },
    ];
  }

  const artItems = $derived<MenuItem[]>([
    ...HOME_IMAGES.map((item) => ({
      label: item.label,
      image: item.thumb,
      checked: !customArt && item.id === art.id,
      run: () => {
        customSlot = null;
        setSetting("homeImage", item.id);
        const warm = new Image();
        warm.src = item.url;
        warm.decode().catch(() => {});
      },
    })),
    ...customItems("home", Boolean(saved), customArt),
  ]);

  async function closeCustom(slot: BackgroundSlot) {
    if (customSlot !== slot) return;
    customSlot = null;
    await tick();
    if (app.route === "settings" && app.pane === "appearance") {
      (slot === "home" ? artPicker : texturePicker)?.focus({ preventScroll: true });
    }
  }

  function openArt(event: MouseEvent) {
    const picker = event.currentTarget as HTMLButtonElement;
    picker.focus({ preventScroll: true });
    if (artMenu) {
      artMenu = null;
      return;
    }
    const box = picker.getBoundingClientRect();
    artMenu = { x: box.right, y: box.bottom + 6 };
  }

  const texture = $derived(TEXTURES.find((item) => item.id === app.settings.texture) ?? TEXTURES[0]);
  let textureMenu = $state<{ x: number; y: number } | null>(null);
  let textureOpen = $state(false);

  const customTexture = $derived(app.settings.texture === "custom");
  const textureArt = $derived(customTexture || texture.id === "none" ? null : homeImage(texture.id));
  const textureThumb = $derived(customTexture ? backdrops.texture.image?.poster : textureArt?.thumb);

  const textureItems = $derived<MenuItem[]>([
    ...TEXTURES.map((item) => ({
      label: item.label,
      image: item.id === "none" ? undefined : homeImage(item.id).thumb,
      checked: !customTexture && item.id === texture.id,
      run: () => {
        customSlot = null;
        setSetting("texture", item.id);
      },
    })),
    ...customItems("texture", Boolean(app.settings.textureBackground), customTexture),
  ]);

  function openTexture(event: MouseEvent) {
    const picker = event.currentTarget as HTMLButtonElement;
    picker.focus({ preventScroll: true });
    if (textureMenu) {
      textureMenu = null;
      return;
    }
    const box = picker.getBoundingClientRect();
    textureMenu = { x: box.right, y: box.bottom + 6 };
  }
</script>

<div class="settings">
  <header class="titlebar" data-tauri-drag-region>
    <h1 class="title">Settings</h1>
  </header>

  <div class="body">
    <div class="nav" role="tablist" aria-label="Settings sections" aria-orientation="vertical" tabindex="-1" bind:this={nav} onkeydown={navKey}>
      {#each SECTIONS as section (section.id)}
        {@const on = app.pane === section.id}
        <button class="nav-item" class:on role="tab" id="tab-{section.id}" aria-selected={on} aria-controls="pane" tabindex={on ? 0 : -1} data-id={section.id} onclick={() => showPane(section.id)}>
          <Icon name={section.icon} size={16} />
          <span>{section.label}</span>
        </button>
      {/each}
    </div>

    <div class="pane" role="tabpanel" id="pane" aria-labelledby="tab-{app.pane}">
      {#key app.pane}
        <div class="sheet" in:rise={{ y: 8, duration: 240 }}>
          {#if app.pane === "appearance"}
            <section class="card appearance-card">
              <div class="themes" role="radiogroup" aria-label="Theme" tabindex="-1" bind:this={themeGroup} onkeydown={themeKey}>
                {#each THEMES as theme (theme.id)}
                  {@const empty = theme.id === "custom" && !custom}
                  {@const on = app.settings.theme === theme.id && !empty}
                  {@const blocked = theme.id === "glass" && !app.caps.glass}
                  <button
                    class="theme"
                    class:on
                    role="radio"
                    aria-checked={on}
                    aria-label={empty ? "Custom theme, choose a file" : undefined}
                    aria-disabled={blocked}
                    disabled={blocked}
                    title={blocked ? "Needs macOS 26 or later" : undefined}
                    tabindex={on ? 0 : -1}
                    data-id={theme.id}
                    onclick={() => pickTheme(theme.id)}
                  >
                    <span class="thumb">
                      {#if theme.id !== "custom"}
                        <img src={THUMBS[theme.id]} alt="" draggable="false" />
                        {#if theme.id === "midnight" && art.tint}<i class="wash" data-theme="midnight" data-art={art.id}></i>{/if}
                      {:else if custom}
                        <span class="mini" data-theme={custom.light ? "light" : "midnight"} style={customStyle}>
                          <span class="mini-side"><i></i><i></i><i></i></span>
                          <span class="mini-main">
                            <span><i class="k"></i><i class="v"></i><i class="g"></i></span>
                            <span><i class="k"></i><i class="v short"></i><i class="s"></i></span>
                            <span><i class="c wide"></i></span>
                            <span class="in"><i class="f"></i><i class="n"></i></span>
                            <span class="in"><i class="g"></i><i class="s short"></i></span>
                            <span><i class="k short"></i></span>
                          </span>
                          <span class="mini-dock"></span>
                          <span class="mini-run"></span>
                        </span>
                      {:else}
                        <span class="mini blank"><Icon name="upload" size={16} /></span>
                      {/if}
                    </span>
                    <span class="theme-name">{theme.id === "custom" ? (custom?.name ?? "Custom") : theme.label}</span>
                  </button>
                {/each}
              </div>
              <div class="row roomy">
                <span class="pair">
                  <span class="label">Custom theme</span>
                  <span class="sub">A .json file of hex colors</span>
                </span>
                <span class="actions">
                  <button class="text-btn" onclick={copyThemeFormat}>Copy theme format</button>
                  <button class="text-btn" onclick={() => chooser?.click()}>{custom ? "Replace file" : "Choose file"}</button>
                </span>
                <input class="chooser" type="file" accept=".json,application/json" tabindex="-1" aria-hidden="true" bind:this={chooser} onchange={chosen} />
              </div>
              <div class="row roomy">
                <span class="pair">
                  <span class="label">Home image</span>
                  {#if !customArt}
                    <span class="sub">{art.by ? `Photo by ${art.by} on Unsplash` : "Photo from Unsplash"}{art.tint ? ". Midnight follows its colors." : ""}</span>
                  {/if}
                </span>
                <button class="picker" class:plain={!artThumb} bind:this={artPicker} aria-haspopup="menu" aria-expanded={artMenu !== null} aria-label="Home image, {customArt ? 'Custom' : art.label}" onclick={openArt}>
                  {#if artThumb}<img src={artThumb} alt="" draggable="false" />{/if}
                  <span class="picker-name">{customArt ? "Custom" : art.label}</span>
                  <Icon name="chevronUpDown" size={12} />
                </button>
              </div>
              <CustomImage slot="home" open={customSlot === "home"} onclose={() => closeCustom("home")} />
              <div class="row roomy">
                <span class="pair">
                  <span class="label">Texture</span>
                  <span class="sub">{textureArt ? (textureArt.by ? `Photo by ${textureArt.by} on Unsplash` : "Photo from Unsplash") : "Image overlay for panels and the dock"}</span>
                </span>
                <button class="picker" class:plain={!textureThumb} bind:this={texturePicker} aria-haspopup="menu" aria-expanded={textureMenu !== null} aria-label="Texture, {customTexture ? 'Custom' : texture.label}" onclick={openTexture}>
                  {#if textureThumb}<img src={textureThumb} alt="" draggable="false" />{/if}
                  <span class="picker-name">{customTexture ? "Custom" : texture.label}</span>
                  <Icon name="chevronUpDown" size={12} />
                </button>
              </div>
              <CustomImage slot="texture" open={customSlot === "texture"} onclose={() => closeCustom("texture")} />
              {#if textureArt || customTexture}
                <button class="row disclose" aria-expanded={textureOpen} aria-controls="texture-options" onclick={() => (textureOpen = !textureOpen)}>
                  <span class="label">Texture options</span>
                  <Icon name="chevronRight" size={12} />
                </button>
                <div class="fold" class:open={textureOpen} id="texture-options" inert={!textureOpen}>
                  <div>
                    <div class="row">
                      <span class="label">Dim</span>
                      <Toggle label="Dim texture" checked={app.settings.textureDim !== false} onchange={(on) => setSetting("textureDim", on)} />
                    </div>
                    <div class="row">
                      <span class="label">Mask</span>
                      <Toggle label="Mask texture" checked={app.settings.textureMask !== false} onchange={(on) => setSetting("textureMask", on)} />
                    </div>
                  </div>
                </div>
              {/if}
            </section>
            <div class="group">
              <h2>Window</h2>
              <section class="card">
                <div class="row">
                  <span class="label">Float on top</span>
                  <Toggle label="Float on top" checked={app.settings.alwaysOnTop} onchange={(on) => setSetting("alwaysOnTop", on)} />
                </div>
                <div class="row">
                  <span class="label">Reduce motion</span>
                  <Toggle label="Reduce motion" checked={app.settings.reduceMotion} onchange={(on) => setSetting("reduceMotion", on)} />
                </div>
              </section>
            </div>
          {:else if app.pane === "editor"}
            <div class="duo">
              <div class="group">
                <h2>Text</h2>
                <section class="card">
                  <div class="row tall">
                    <div class="line">
                      <span class="label">Font size</span>
                      <span class="value">{liveFont ?? app.settings.fontSize} pt</span>
                    </div>
                    <Slider
                      label="Font size"
                      suffix=" pt"
                      value={app.settings.fontSize}
                      min={11}
                      max={20}
                      step={1}
                      oninput={(v) => (liveFont = v)}
                      onchange={(v) => {
                        liveFont = null;
                        setSetting("fontSize", v);
                      }}
                    />
                  </div>
                  <div class="row">
                    <span class="label">Wrap lines</span>
                    <Toggle label="Wrap lines" checked={app.settings.wordWrap} onchange={(on) => setSetting("wordWrap", on)} />
                  </div>
                  <div class="row">
                    <span class="label">Line numbers</span>
                    <Toggle label="Line numbers" checked={app.settings.lineNumbers} onchange={(on) => setSetting("lineNumbers", on)} />
                  </div>
                </section>
              </div>
              <div class="stack">
                <div class="group">
                  <h2>Language</h2>
                  <section class="card">
                    <div class="row">
                      <span class="label">Language server</span>
                      <Toggle label="Language server" checked={app.settings.languageServer} onchange={(on) => setSetting("languageServer", on)} />
                    </div>
                    <div class="row" class:muted={!app.settings.languageServer}>
                      <span class="label">Live game data</span>
                      <Toggle label="Live game data" checked={app.settings.liveGame} disabled={!app.settings.languageServer} onchange={(on) => setSetting("liveGame", on)} />
                    </div>
                  </section>
                </div>
                <div class="group">
                  <h2>Workspace</h2>
                  <section class="card">
                    <div class="row">
                      <span class="label">Console panel</span>
                      <Toggle label="Console panel" checked={app.settings.console} onchange={(on) => setSetting("console", on)} />
                    </div>
                    <div class="row">
                      <span class="label">Scripts folder</span>
                      <button class="text-btn" onclick={revealRoot}>Show</button>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          {:else if app.pane === "roblox"}
            <div class="duo">
              <div class="stack">
              <div class="group">
                <h2>Roblox</h2>
                <section class="card">
                  <div class="row">
                    <span class="label">Installed version</span>
                    <span class="value">{app.robloxVersion?.installed ?? "Not installed"}</span>
                  </div>
                  <div class="row">
                    <span class="label">Newest version</span>
                    <span class="value">{app.robloxVersion?.latest ?? "Unknown"}</span>
                  </div>
                  <div class="row">
                    <span class="label">{robloxNote}</span>
                    <button class="text-btn" onclick={() => refreshRoblox()}>Check</button>
                  </div>
                  {#if app.robloxVersion && !app.robloxVersion.upToDate && app.robloxVersion.latest}
                    <div class="row">
                      <span class="label quiet">Use Fixes → Update Roblox to install the newest version.</span>
                    </div>
                  {/if}
                </section>
              </div>
              <div class="group">
                <h2>Mko ware</h2>
                <section class="card">
                  {#if opium}
                    <div class="row">
                      <span class="label">Unlock FPS</span>
                      <Toggle label="Unlock FPS" checked={app.fpsUnlocked} onchange={(on) => setOpium({ fpsCapEnabled: !on })} />
                    </div>
                    <div class="row tall" class:muted={app.fpsUnlocked}>
                      <div class="line">
                        <span class="label">Frame rate cap</span>
                        <span class="value">{liveCap ?? app.fpsCap} fps</span>
                      </div>
                      <Slider
                        label="Frame rate cap"
                        suffix=" fps"
                        value={app.fpsCap}
                        min={30}
                        max={360}
                        step={5}
                        disabled={app.fpsUnlocked}
                        oninput={(v) => (liveCap = v)}
                        onchange={(v) => {
                          liveCap = null;
                          setOpium({ fpsCap: v });
                        }}
                      />
                    </div>
                    <div class="row">
                      <span class="label">Redirect errors</span>
                      <Toggle label="Redirect errors" checked={opium.redirectErrors === true} onchange={(on) => setOpium({ redirectErrors: on })} />
                    </div>
                    <div class="row">
                      <span class="label">Streamproof</span>
                      <Toggle label="Streamproof" checked={opium.streamproof === true} onchange={(on) => setOpium({ streamproof: on })} />
                    </div>
                    <div class="row">
                      <span class="label">RakNet</span>
                      <Toggle label="RakNet" checked={opium.raknet === true} onchange={(on) => setOpium({ raknet: on })} />
                    </div>
                  {:else}
                    <div class="row">
                      <span class="label quiet">Open Opiumware once to create its settings.</span>
                    </div>
                  {/if}
                </section>
              </div>
              </div>
              <div class="stack">
                <div class="group">
                  <h2>In game</h2>
                  <section class="card">
                    <div class="row">
                      <span class="label">Anti-AFK</span>
                      <Toggle label="Anti-AFK" checked={app.settings.antiAfk} onchange={(on) => setSetting("antiAfk", on)} />
                    </div>
                    <div class="row">
                      <span class="label">Apply settings on launch</span>
                      <Toggle label="Apply settings when Roblox opens" checked={app.settings.autoApply} onchange={(on) => setSetting("autoApply", on)} />
                    </div>
                    <div class="row">
                      <span class="label">Run on every client</span>
                      <Toggle label="Run scripts on every client" checked={app.settings.executeAll} onchange={(on) => setSetting("executeAll", on)} />
                    </div>
                  </section>
                </div>
                <div class="group">
                  <h2>Clean up</h2>
                  <section class="card">
                    <div class="row">
                      <span class="label">Console output</span>
                      <button class="text-btn" onclick={clearOutput}>Clear</button>
                    </div>
                    <div class="row">
                      <span class="label">Teleport queue</span>
                      <button class="text-btn" onclick={() => action(scripts.clearTeleportQueue(), "Teleport queue cleared")}>Clear</button>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          {:else if app.pane === "fixes"}
            <div class="card">
              {#each FIXES as meta (meta.id)}
                {@const state = fixes[meta.id]}
                {@const reviewing = confirming === meta.id}
                <section class="fix" aria-labelledby={`fix-title-${meta.id}`} use:smoothHeight>
                  <div class="fix-inner">
                    <div class="fix-head">
                      <span class="fix-icon"><Icon name={meta.id === "launch" ? "lock" : meta.id === "update-roblox" ? "roblox" : "unplug"} size={16} /></span>
                      <div class="fix-text">
                        <h2 class="fix-title" id={`fix-title-${meta.id}`}>{meta.title}</h2>
                        <p class="fix-blurb">{meta.blurb}</p>
                      </div>
                      {#if state.status === "idle"}
                        <button
                          class="text-btn fix-trigger"
                          disabled={fixBusy() && !reviewing}
                          aria-expanded={reviewing}
                          aria-controls={`fix-detail-${meta.id}`}
                          aria-label={`${reviewing ? "Cancel" : "Run fix"}: ${meta.title}`}
                          onclick={() => (confirming = reviewing ? null : meta.id)}
                        >{reviewing ? "Cancel" : "Run fix"}</button>
                      {/if}
                    </div>
                    <div class="fix-detail" id={`fix-detail-${meta.id}`}>
                      {#if state.status !== "idle" || reviewing}
                        <div class="fix-body" in:fade>
                          {#if state.status === "idle"}
                            <div class="confirm">
                              <span>{meta.confirm}</span>
                              <button class="capsule" onclick={() => start(meta.id)}>{meta.action}</button>
                            </div>
                          {:else}
                            <ol class="steps" aria-live="polite">
                              {#each meta.steps as step, i (step.id)}
                                {@const p = phase(meta.id, i)}
                                <li class={p}>
                                  <span class="mark">
                                    {#if p === "done"}
                                      <span class="glyph" in:pop><Icon name="check" size={11} /></span>
                                    {:else if p === "failed"}
                                      <span class="glyph" in:pop><Icon name="warning" size={12} /></span>
                                    {:else if p === "now"}
                                      <span class="spinner" in:fade></span>
                                    {:else}
                                      <span class="dot"></span>
                                    {/if}
                                  </span>
                                  {step.label}
                                </li>
                              {/each}
                            </ol>
                            {#if state.status === "failed" && state.last}
                              <p class="fix-error" in:fade>{state.last}</p>
                            {/if}
                            {#if state.status !== "running"}
                              <button class="text-btn fix-close" onclick={() => resetFix(meta.id)} in:fade>{state.status === "done" ? "Done" : "Dismiss"}</button>
                            {/if}
                          {/if}
                        </div>
                      {/if}
                    </div>
                  </div>
                </section>
              {/each}
            </div>
          {:else}
            <div class="duo">
              <div class="group">
                <h2>This Mac</h2>
                <section class="card">
                  <dl class="facts">
                    <div><dt>System</dt><dd>{macos}</dd></div>
                    <div><dt>Chip</dt><dd>{chip}</dd></div>
                    <div><dt>Liquid Glass</dt><dd>{app.caps.glass ? "Available" : "Needs macOS 26"}</dd></div>
                    <div><dt>Mko ware</dt><dd>{version}</dd></div>
                  </dl>
                </section>
              </div>
              <div class="stack">
                <div class="group">
                  <h2>Help</h2>
                  <section class="card">
                    <div class="row">
                      <span class="label">Tutorial</span>
                      <button class="text-btn" onclick={resetTutorial}>Reset</button>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          {/if}
        </div>
      {/key}
    </div>
  </div>
</div>

{#if artMenu}
  <ContextMenu x={artMenu.x} y={artMenu.y} end anchor={artPicker} items={artItems} onclose={() => (artMenu = null)} />
{/if}

{#if textureMenu}
  <ContextMenu x={textureMenu.x} y={textureMenu.y} end anchor={texturePicker} items={textureItems} onclose={() => (textureMenu = null)} />
{/if}

<style>
  .settings {
    position: relative;
    isolation: isolate;
    display: flex;
    flex-direction: column;
    height: calc(100% - var(--dock-lane));
    margin-top: var(--dock-lane);
    overflow: hidden;
    border-radius: var(--r-panel);
    background: var(--panel);
    box-shadow: 0 10px 30px -20px rgb(0 0 0 / calc(0.8 * var(--shade)));
  }

  :global(:root[data-texture]) .settings::before {
    content: "";
    position: absolute;
    inset: 0 0 calc(-1 * var(--stage-lift, 0px));
    z-index: -1;
    pointer-events: none;
    background: var(--panel-sheen);
  }

  .settings::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px var(--line);
    pointer-events: none;
  }

  .body {
    display: grid;
    grid-template-columns: 168px minmax(0, 1fr);
    flex: 1;
    min-height: 0;
  }

  .nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 4px 6px 12px 12px;
  }

  .nav:focus-visible {
    outline: none;
  }

  .nav-item {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 32px;
    padding: 0 10px;
    border-radius: 9px;
    font-size: 13px;
    color: var(--text-2);
    text-align: left;
    transition:
      background 0.15s var(--ease),
      color 0.15s var(--ease);
  }

  .nav-item:hover {
    background: rgb(var(--ink) / 0.05);
    color: var(--text);
  }

  .nav-item.on {
    background: var(--row-selected);
    box-shadow: var(--row-selected-edge);
    color: var(--text);
    font-weight: 500;
  }

  .nav-item:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.5);
  }

  .pane {
    min-width: 0;
    overflow-y: auto;
    padding: 4px 14px 14px 8px;
    container-type: inline-size;
  }

  .sheet,
  .stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  .sheet {
    max-width: 720px;
  }

  .duo {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: 16px 12px;
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-width: 0;
  }

  .card {
    border-radius: 14px;
    background: rgb(var(--ink) / 0.035);
    box-shadow: inset 0 0 0 0.5px var(--line);
  }

  .appearance-card {
    overflow: hidden;
  }

  h2 {
    padding: 0 4px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-3);
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 40px;
    padding: 0 14px;
    box-shadow: inset 0 0.5px 0 var(--line);
  }

  .card > .row:first-child,
  .facts div:first-child {
    box-shadow: none;
  }

  .row.tall {
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 8px;
    padding: 10px 14px 12px;
  }

  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    color: var(--text);
  }

  .who {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }

  .face {
    display: grid;
    place-items: center;
    flex: none;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    object-fit: cover;
    box-shadow: 0 0 0 0.5px rgb(var(--ink) / 0.16);
  }

  .face.blank {
    background: rgb(var(--ink) / 0.1);
    font-size: 11px;
    font-weight: 600;
    color: var(--text);
  }

  .label.quiet {
    white-space: normal;
    color: var(--text-3);
  }

  .row.tall {
    transition: opacity 0.3s var(--ease);
  }

  .row.muted {
    opacity: 0.4;
  }

  .value {
    font-size: 12px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }

  .text-btn {
    flex: none;
    height: 26px;
    padding: 0 11px;
    border-radius: 13px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
    background: rgb(var(--ink) / 0.07);
    transition:
      background 0.2s var(--ease),
      transform 0.12s var(--spring);
  }

  .text-btn:hover {
    background: rgb(var(--ink) / 0.12);
  }

  .text-btn:active {
    background: rgb(var(--ink) / 0.16);
    transform: scale(0.96);
  }

  .themes {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 10px;
    padding: 14px;
  }

  .themes:focus-visible {
    outline: none;
  }

  .theme {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 7px;
    min-width: 0;
    border-radius: 10px;
  }

  .theme:focus-visible {
    outline: none;
  }

  .thumb {
    position: relative;
    display: block;
    height: 0;
    padding-top: calc((100% - 12px) / 1.535 + 12px);
    border-radius: 9px;
    background: rgb(var(--ink) / 0.06);
    box-shadow:
      inset 0 0 0 0.5px rgb(var(--ink) / 0.1),
      0 0 0 2px transparent;
    transition: box-shadow 0.15s var(--ease);
  }

  .thumb img {
    position: absolute;
    top: 6px;
    left: 6px;
    width: calc(100% - 12px);
    height: calc(100% - 12px);
    border-radius: 4px;
    box-shadow:
      0 0 0 0.5px rgb(var(--ink) / 0.18),
      0 2px 6px rgb(0 0 0 / calc(0.45 * var(--shade)));
  }

  .wash {
    position: absolute;
    top: 6px;
    left: 6px;
    width: calc(100% - 12px);
    height: calc(100% - 12px);
    border-radius: 4px;
    background: var(--panel-2);
    mix-blend-mode: color;
    pointer-events: none;
  }

  .mini {
    position: absolute;
    top: 6px;
    left: 6px;
    width: calc(100% - 12px);
    height: calc(100% - 12px);
    border-radius: 4px;
    overflow: hidden;
    background: var(--base-solid);
    box-shadow:
      0 0 0 0.5px rgb(var(--ink) / 0.18),
      0 2px 6px rgb(0 0 0 / calc(0.45 * var(--shade)));
  }

  .mini > span {
    position: absolute;
  }

  .mini-side,
  .mini-main {
    top: 7%;
    bottom: 23%;
    border-radius: 2px;
    background: var(--panel);
    box-shadow: inset 0 0 0 0.5px var(--line-2);
  }

  .mini-side {
    left: 4%;
    width: 27%;
    display: flex;
    flex-direction: column;
    gap: 9%;
    padding: 16% 12% 0;
  }

  .mini-side i {
    height: 1.5px;
    border-radius: 1px;
    background: var(--text-3);
    opacity: 0.55;
  }

  .mini-side i:nth-child(2) {
    width: 70%;
  }

  .mini-main {
    left: 34%;
    right: 4%;
    display: flex;
    flex-direction: column;
    gap: 8.5%;
    padding: 7% 6% 0;
  }

  .mini-main span {
    display: flex;
    gap: 2px;
  }

  .mini-main .in {
    padding-left: 10%;
  }

  .mini-main i {
    width: 22%;
    height: 1.5px;
    border-radius: 1px;
    background: var(--syn-variable);
  }

  .mini-main .short {
    width: 12%;
  }

  .mini-main .wide {
    width: 46%;
  }

  .mini-main .k {
    width: 13%;
    background: var(--syn-keyword);
  }

  .mini-main .g {
    background: var(--syn-global);
  }

  .mini-main .s {
    background: var(--syn-string);
  }

  .mini-main .c {
    background: var(--syn-comment);
  }

  .mini-main .f {
    background: var(--syn-function);
  }

  .mini-main .n {
    width: 8%;
    background: var(--syn-number);
  }

  .mini-dock,
  .mini-run {
    bottom: 7%;
    height: 9%;
    border-radius: 99px;
  }

  .mini-dock {
    left: 36%;
    width: 28%;
    background: var(--panel-2);
    box-shadow: inset 0 0 0 0.5px var(--line-2);
  }

  .mini-run {
    right: 4%;
    width: 15%;
    background: linear-gradient(var(--exec-top), var(--exec-bottom));
  }

  .mini.blank {
    display: grid;
    place-items: center;
    background: none;
    box-shadow: inset 0 0 0 0.5px rgb(var(--ink) / 0.1);
    color: var(--text-3);
    transition: color 0.15s var(--ease);
  }

  .theme:hover .blank {
    color: var(--text);
  }

  .disclose {
    position: relative;
    width: 100%;
    border-radius: 0;
    text-align: left;
    color: var(--text-3);
    transition: background-color 0.15s var(--ease);
  }

  @media (hover: hover) {
    .disclose:hover {
      background-color: rgb(var(--ink) / 0.04);
    }
  }

  .disclose:focus-visible {
    outline: none;
  }

  .disclose:focus-visible::after {
    content: "";
    position: absolute;
    inset: 3px;
    border: 2px solid rgb(var(--ink) / 0.5);
    border-radius: 10px;
    pointer-events: none;
  }

  .disclose :global(svg) {
    flex: none;
    transition: transform 0.28s var(--spring-soft);
  }

  .disclose[aria-expanded="true"] :global(svg) {
    transform: rotate(90deg);
  }

  .text-btn:disabled {
    opacity: 0.45;
    pointer-events: none;
  }

  .fold {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition:
      grid-template-rows 0.3s var(--ease),
      opacity 0.22s var(--ease);
  }

  .fold.open {
    grid-template-rows: 1fr;
    opacity: 1;
  }

  .fold > div {
    min-height: 0;
    overflow: hidden;
  }

  .row.roomy {
    flex-wrap: wrap;
    padding-top: 9px;
    padding-bottom: 9px;
  }

  .pair {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .sub {
    font-size: 12px;
    color: var(--text-3);
  }

  .actions {
    display: flex;
    flex: none;
    gap: 6px;
  }

  .chooser {
    display: none;
  }

  .picker {
    display: flex;
    align-items: center;
    flex: none;
    gap: 7px;
    height: 26px;
    padding: 0 8px 0 5px;
    border-radius: 13px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
    background: rgb(var(--ink) / 0.07);
    transition:
      background 0.2s var(--ease),
      transform 0.12s var(--spring);
  }

  .picker.plain {
    padding-left: 12px;
  }

  .picker:hover,
  .picker[aria-expanded="true"] {
    background: rgb(var(--ink) / 0.12);
  }

  .picker:active {
    background: rgb(var(--ink) / 0.16);
    transform: scale(0.97);
  }

  .picker img {
    width: 28px;
    height: 16px;
    border-radius: 8px 4px 4px 8px;
    object-fit: cover;
    box-shadow: 0 0 0 0.5px rgb(var(--ink) / 0.16);
  }

  .picker :global(.icon) {
    color: var(--text-3);
  }

  .theme:hover .thumb {
    box-shadow:
      inset 0 0 0 0.5px rgb(var(--ink) / 0.1),
      0 0 0 2px var(--panel),
      0 0 0 3px var(--line-2);
  }

  .theme.on .thumb,
  .theme:focus-visible .thumb {
    box-shadow:
      inset 0 0 0 0.5px rgb(var(--ink) / 0.1),
      0 0 0 2px var(--panel),
      0 0 0 3.5px var(--text);
  }

  .theme-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--text-2);
    text-align: center;
  }

  .theme:disabled {
    opacity: 0.4;
  }

  .theme.on .theme-name {
    color: var(--text);
    font-weight: 500;
  }

  .fix + .fix {
    border-block-start: 1px solid var(--line);
  }

  .fix-inner {
    padding: 12px 14px;
  }

  .fix-head {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
  }

  .fix-icon {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: rgb(var(--ink) / 0.07);
    color: var(--text-2);
  }

  .fix-title {
    padding: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
  }

  .fix-blurb {
    margin-top: 2px;
    font-size: 12px;
    line-height: 1.35;
    color: var(--text-2);
    overflow-wrap: anywhere;
  }

  .fix-detail {
    margin-inline-start: 44px;
  }

  .fix-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 12px;
  }

  .fix-trigger {
    min-width: 66px;
    white-space: nowrap;
  }

  .fix-trigger:focus-visible {
    outline-offset: -2px;
  }

  .fix-trigger[aria-expanded="true"] {
    background: rgb(var(--ink) / 0.12);
  }

  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    font-size: 12px;
    color: var(--text-2);
  }

  .steps {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0;
    padding: 2px 0 0;
    list-style: none;
  }

  .steps li {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 12.5px;
    color: var(--text-3);
    transition: color 0.2s var(--ease);
  }

  .steps li.done {
    color: var(--text-2);
  }

  .steps li.now {
    color: var(--text);
    font-weight: 500;
  }

  .steps li.failed {
    color: var(--danger);
  }

  .mark {
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    flex: none;
    border-radius: 8px;
    transition: background 0.2s var(--ease);
  }

  .done .mark {
    background: rgb(var(--ink) / 0.12);
    color: var(--text);
  }

  .glyph {
    display: grid;
  }

  .dot {
    width: 5px;
    height: 5px;
    border-radius: 3px;
    background: var(--text-4);
  }

  .spinner {
    width: 12px;
    height: 12px;
    border-radius: 6px;
    border: 1.5px solid rgb(var(--ink) / 0.2);
    border-top-color: var(--text);
    animation: spin 0.7s linear infinite;
  }

  .fix-error {
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--danger-fill);
    box-shadow: inset 0 0 0 0.5px var(--danger-edge);
    color: var(--danger);
    font-size: 12px;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .fix-close {
    align-self: flex-end;
  }

  .facts {
    margin: 0;
    padding: 3px 0;
  }

  .facts div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 32px;
    padding: 0 14px;
    box-shadow: inset 0 0.5px 0 var(--line);
    font-size: 12.5px;
  }

  .facts dt {
    color: var(--text-2);
  }

  .facts dd {
    margin: 0;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }

  @container (max-width: 520px) {
    .duo {
      grid-template-columns: minmax(0, 1fr);
    }

    .themes {
      gap: 8px;
    }
  }

  @container (max-width: 430px) {
    .themes {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 759px) {
    .body {
      grid-template-columns: 150px minmax(0, 1fr);
    }
  }
</style>
