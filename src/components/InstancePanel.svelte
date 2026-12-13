<script lang="ts">
  import { onMount } from "svelte";
  import { flip } from "svelte/animate";
  import { app, run, setSetting, toast, applyExecutorSettings } from "../lib/state.svelte";
  import { api, type Client } from "../lib/api";
  import { scripts } from "../lib/opium";
  import { roster, linkAccount, unlinkAccount, toggleAccount, chosenAccounts, refreshHeadshots, dropHeadshot, headshotOf, MAX_ACCOUNTS, type Account } from "../lib/accounts.svelte";
  import { motion, fade, pop, calm, glide, sheet, smoothHeight, tooltip } from "../lib/motion";
  import { haptic } from "../lib/haptics";
  import Icon from "./Icon.svelte";
  import Toggle from "./Toggle.svelte";
  import ContextMenu, { type MenuItem } from "./ContextMenu.svelte";

  type Tile = { key: string; account: Account | null };

  const TINTS = [0.2, 0.11, 0.26, 0.15, 0.23, 0.09, 0.18, 0.13];
  const LEAVE_MS = 140;

  let panel: HTMLDivElement;
  let people = $state<HTMLDivElement>();
  const anchor: { rect: DOMRect | null } = { rect: null };
  let launching = $state(false);
  let scanning = $state(false);
  let editing = $state(false);
  let pictured = $state<Record<string, boolean>>({});
  let leaving = $state<Record<string, boolean>>({});
  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);

  const clients = $derived(app.roblox);
  const others = $derived(app.clients.filter((client) => !client.roblox));
  const accounts = $derived(roster.accounts);
  const chosen = $derived(chosenAccounts());
  const summary = $derived(!clients.length ? "Roblox is not open" : clients.length === 1 ? "1 client open" : `${clients.length} clients open`);
  const script = $derived(app.active?.name ?? "script");
  const label = $derived(
    !accounts.length ? "New instance" : !chosen.length ? "Choose an account" : chosen.length === 1 ? `Open as ${chosen[0].name}` : `Open ${chosen.length} instances`,
  );
  const tiles = $derived<Tile[]>([
    ...accounts.map((account) => ({ key: account.id, account })),
    ...(!editing && accounts.length < MAX_ACCOUNTS ? [{ key: "+", account: null }] : []),
  ]);

  $effect.pre(() => {
    tiles.length;
    anchor.rect = people?.getBoundingClientRect() ?? null;
  });

  $effect(() => {
    if (!accounts.length) editing = false;
  });

  $effect(() => {
    accounts.length;
    refreshHeadshots();
  });

  onMount(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.focus({ preventScroll: true });
    haptic("align");
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  });

  function close() {
    app.instances = false;
  }

  function scrim(event: PointerEvent) {
    if (event.target === event.currentTarget) close();
  }

  function key(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || menu) return;
    event.preventDefault();
    if (editing) editing = false;
    else close();
  }

  function failed(account: Account) {
    pictured[account.id] = false;
    if (account.userId) dropHeadshot(account.userId);
  }

  function tint(account: Account) {
    let sum = 0;
    for (let i = 0; i < account.handle.length; i++) sum = (sum * 31 + account.handle.charCodeAt(i)) >>> 0;
    return TINTS[sum % TINTS.length];
  }

  function link() {
    const first = !accounts.length;
    const added = linkAccount();
    if (!added) return;
    haptic("align");
    if (first) toast("info", "Sample account linked", "Real account linking is still a placeholder.");
  }

  function unlink(account: Account) {
    if (leaving[account.id]) return;
    haptic("generic");
    if (motion.reduced) return unlinkAccount(account.id);
    leaving[account.id] = true;
    setTimeout(() => {
      unlinkAccount(account.id);
      delete leaving[account.id];
    }, LEAVE_MS);
  }

  function press(account: Account) {
    if (editing) return unlink(account);
    haptic("align");
    toggleAccount(account.id);
  }

  function edit() {
    editing = !editing;
    haptic("align");
  }

  function names(list: Account[]) {
    if (list.length < 3) return list.map((item) => item.name).join(" and ");
    return `${list.slice(0, -1).map((item) => item.name).join(", ")} and ${list[list.length - 1].name}`;
  }

  async function launch() {
    if (launching) return;
    launching = true;
    haptic("level");
    const who = chosen;
    try {
      const started = await api.launchInstance(who.map((item) => item.handle));
      if (started) toast("success", who.length > 1 ? `Opening ${who.length} instances` : "Opening Roblox", "Each one attaches here once it is ready.");
      else toast("info", "Multi-instance is not set up yet", who.length ? `This would open as ${names(who)} once the launch code is added.` : "This button is a placeholder until the launch code is added.");
    } catch (error) {
      toast("error", "Could not open Roblox", String(error));
    } finally {
      launching = false;
    }
  }

  async function rescan() {
    if (scanning) return;
    scanning = true;
    haptic("generic");
    try {
      app.clients = await api.clients();
    } catch {
    } finally {
      setTimeout(() => (scanning = false), 500);
    }
  }

  function runHere(port: number) {
    const tab = app.active;
    if (!tab) {
      toast("info", "No script open", "Open a script in the editor first.");
      return;
    }
    haptic("level");
    run(tab.content, tab.name, { port, path: tab.path });
  }

  async function ping(port: number) {
    try {
      await api.execute(scripts.identify(), { port });
      toast("success", `Pinged port ${port}`, "Check the Roblox console for the reply.");
    } catch {
      toast("error", "Could not reach that client", "It may have closed. Scan again, then retry.");
    }
  }

  async function apply(port: number) {
    const ok = await applyExecutorSettings(port);
    if (ok) toast("success", "Settings applied");
    else toast("error", "Could not apply settings", "Check that Roblox is still open, then try again.");
  }

  function copy(text: string) {
    navigator.clipboard.writeText(text).catch(() => {});
  }

  function openMenu(event: MouseEvent, client: Client) {
    event.preventDefault();
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const fromButton = event.type === "click";
    menu = {
      x: fromButton ? box.right - 188 : event.clientX,
      y: fromButton ? box.bottom + 6 : event.clientY,
      items: [
        { label: "Ping", run: () => ping(client.port) },
        { label: "Apply settings", run: () => apply(client.port) },
        "separator",
        { label: "Copy port", run: () => copy(String(client.port)) },
        ...(client.pid ? [{ label: "Copy process ID", run: () => copy(String(client.pid)) }] : []),
      ],
    };
  }
</script>

<svelte:window onkeydown={key} />

<div class="overlay" role="presentation" onpointerdown={scrim} transition:fade={{ duration: 170 }}>
  <div class="sheet" bind:this={panel} role="dialog" aria-modal="true" aria-label="Multi-instance" tabindex="-1" in:sheet out:sheet={{ duration: 160 }}>
    <header class="head">
      <span class="tile"><Icon name="roblox" size={16} /></span>
      <div class="titles">
        <h2>Multi-instance</h2>
        <p class="sub">{summary}</p>
      </div>
      <button class="round" onclick={close} aria-label="Close" use:tooltip={{ text: "Close", side: "bottom", keys: "esc" }}>
        <Icon name="dismiss" size={14} />
      </button>
    </header>

    <div class="scroll">
      <section aria-label="Clients">
        <div class="block-head">
          <h3>Clients</h3>
          <button class="text" onclick={rescan} disabled={scanning}>{scanning ? "Scanning" : "Scan"}</button>
        </div>
        <div class="group">
          {#each clients as client (client.port)}
            <div class="client" role="group" aria-label="{client.command ?? 'Roblox'}, port {client.port}" oncontextmenu={(event) => openMenu(event, client)} in:fade animate:flip={calm(240)}>
              <span class="glyph"><Icon name="games" size={17} /></span>
              <div class="meta">
                <p class="name">{client.command ?? "Roblox"}</p>
                <p class="sub">{client.port === app.linked ? `Port ${client.port}, linked to the editor` : `Port ${client.port}`}</p>
              </div>
              <button class="capsule run" onclick={() => runHere(client.port)} disabled={app.executing || !app.active} use:tooltip={{ text: `Run ${script} here`, side: "top" }}>
                <Icon name="playSmall" size={12} />
                Run
              </button>
              <button class="round" onclick={(event) => openMenu(event, client)} aria-label="More actions for port {client.port}">
                <Icon name="more" size={16} />
              </button>
            </div>
          {:else}
            <div class="client">
              <span class="glyph off"><Icon name="games" size={17} /></span>
              <div class="meta">
                <p class="name">Waiting for Roblox</p>
                <p class="sub">Open it with Opiumware and it attaches here.</p>
              </div>
            </div>
          {/each}
          {#each others as client (client.port)}
            <div class="row">
              <span class="label quiet">{client.command ?? "Unknown app"}</span>
              <span class="value">Port {client.port}</span>
            </div>
          {/each}
          <div class="row">
            <span class="label">Run on every client</span>
            <Toggle label="Run scripts on every client" checked={app.settings.executeAll} onchange={(on) => setSetting("executeAll", on)} />
          </div>
        </div>
      </section>

      <section aria-label="Accounts">
        <div class="block-head">
          <h3>{accounts.length ? "Open as" : "Accounts"}</h3>
          {#if accounts.length}
            <button class="text" onclick={edit} aria-pressed={editing}>{editing ? "Done" : "Edit"}</button>
          {/if}
        </div>
        <div class="group">
          <div class="who-stage" use:smoothHeight>
            <div class="who-body">
              {#if accounts.length}
                <div class="people" class:editing role="group" aria-label={editing ? "Unlink accounts" : "Choose accounts"} bind:this={people}>
                  {#each tiles as tile (tile.key)}
                    {@const account = tile.account}
                    {@const on = account ? roster.selected.includes(account.id) : false}
                    {@const shot = account ? headshotOf(account) : undefined}
                    <button
                      class="person"
                      class:add={!account}
                      class:on={on && !editing}
                      class:leaving={account && leaving[account.id]}
                      aria-pressed={!account || editing ? undefined : on}
                      aria-label={!account ? "Link another account" : editing ? `Unlink ${account.name}` : account.name}
                      title={account ? `@${account.handle}` : undefined}
                      onclick={() => (account ? press(account) : link())}
                      in:pop
                      animate:glide={{ origin: anchor.rect }}
                    >
                      {#if account}
                        <span class="face" class:pictured={shot && pictured[account.id]} style:--tint={tint(account)}>
                          <span class="letter">{account.name.slice(0, 1).toUpperCase()}</span>
                          {#if shot}
                            <img class="shot" src={shot} alt="" draggable="false" onload={() => (pictured[account.id] = true)} onerror={() => failed(account)} />
                          {/if}
                          {#if editing}
                            <span class="mark" in:pop><Icon name="dismissSmall" size={9} /></span>
                          {:else if on}
                            <span class="mark" in:pop><Icon name="checkSmall" size={9} /></span>
                          {/if}
                        </span>
                        <span class="pname">{account.name}</span>
                      {:else}
                        <span class="face plus"><Icon name="add" size={16} /></span>
                        <span class="pname">Link</span>
                      {/if}
                    </button>
                  {/each}
                </div>
              {:else}
                <button class="link-row" onclick={link}>
                  <span class="face plus small"><Icon name="add" size={14} /></span>
                  <span class="label">Link a Roblox account</span>
                </button>
              {/if}
            </div>
          </div>
        </div>
      </section>
    </div>

    <div class="foot">
      <button class="capsule launch" onclick={launch} disabled={launching || (accounts.length > 0 && !chosen.length)}>
        {#if launching}
          <span class="spinner"></span>
        {:else if chosen.length}
          <span class="stack" aria-hidden="true">
            {#each chosen.slice(0, 3) as account (account.id)}
              {@const shot = headshotOf(account)}
              <span class="mini" class:pictured={shot && pictured[account.id]} in:pop animate:flip={calm(200)}>
                <span class="letter">{account.name.slice(0, 1).toUpperCase()}</span>
                {#if shot && pictured[account.id]}<img class="shot" src={shot} alt="" draggable="false" />{/if}
              </span>
            {/each}
          </span>
        {:else if !accounts.length}
          <Icon name="add" size={14} />
        {/if}
        <span class="launch-label">{label}</span>
      </button>
    </div>
  </div>
</div>

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menu.items} onclose={() => (menu = null)} />
{/if}

<style>
  .overlay {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 44px 16px 24px;
    background: var(--scrim);
  }

  .sheet {
    display: flex;
    flex-direction: column;
    width: min(432px, 100%);
    max-height: 100%;
    border-radius: 20px;
    background: var(--surface-float);
    backdrop-filter: var(--float-blur);
    -webkit-backdrop-filter: var(--float-blur);
    box-shadow:
      inset 0 0 0 0.5px var(--line-2),
      inset 0 1px 0 rgb(var(--ink) / 0.05),
      0 30px 70px -14px rgb(0 0 0 / calc(0.8 * var(--shade))),
      0 10px 24px -10px rgb(0 0 0 / calc(0.6 * var(--shade)));
    overflow: hidden;
  }

  .sheet:focus-visible {
    outline: none;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 16px 14px 12px 16px;
    flex: none;
  }

  .tile {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    flex: none;
    border-radius: 9px;
    background: linear-gradient(180deg, rgb(var(--ink) / 0.13), rgb(var(--ink) / 0.06));
    box-shadow: inset 0 0 0 0.5px rgb(var(--ink) / 0.12);
    color: var(--text);
  }

  .titles {
    flex: 1;
    min-width: 0;
  }

  h2 {
    font: 600 15px/1.25 var(--font-display);
    letter-spacing: -0.01em;
    color: var(--text);
  }

  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    line-height: 1.3;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }

  .round {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex: none;
    border-radius: 14px;
    color: var(--text-2);
    transition:
      background 0.15s var(--ease),
      color 0.15s var(--ease),
      transform 0.12s var(--spring);
  }

  .round:hover {
    background: rgb(var(--ink) / 0.08);
    color: var(--text);
  }

  .round:active {
    transform: scale(0.94);
  }

  .head .round {
    background: rgb(var(--ink) / 0.07);
  }

  .head .round:hover {
    background: rgb(var(--ink) / 0.12);
  }

  .scroll {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    padding: 2px 12px 14px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .block-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 28px;
    padding: 0 2px 0 6px;
  }

  h3 {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-3);
  }

  .text {
    height: 24px;
    padding: 0 8px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-2);
    transition:
      background 0.15s var(--ease),
      color 0.15s var(--ease);
  }

  .text:hover:not(:disabled),
  .text[aria-pressed="true"] {
    background: rgb(var(--ink) / 0.07);
    color: var(--text);
  }

  .text:disabled {
    color: var(--text-3);
  }

  .group {
    border-radius: 13px;
    background: rgb(var(--ink) / 0.04);
    box-shadow: inset 0 0 0 0.5px var(--line);
    overflow: hidden;
  }

  .client {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 54px;
    padding: 0 8px 0 11px;
  }

  .client + .client,
  .group > .row {
    box-shadow: inset 0 0.5px 0 var(--line);
  }

  .glyph {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    flex: none;
    border-radius: 16px;
    background: rgb(var(--ink) / 0.08);
    color: var(--text);
  }

  .glyph.off {
    color: var(--text-3);
  }

  .meta {
    flex: 1;
    min-width: 0;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.3;
    color: var(--text);
  }

  .run {
    flex: none;
    gap: 5px;
    height: 26px;
    padding: 0 12px 0 9px;
    border-radius: 13px;
    font-size: 12px;
  }

  .run:disabled,
  .launch:disabled {
    opacity: 0.5;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 40px;
    padding: 0 11px 0 13px;
  }

  .label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    color: var(--text);
  }

  .label.quiet {
    color: var(--text-2);
  }

  .value {
    flex: none;
    font-size: 12px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }

  .who-stage {
    overflow: hidden;
  }

  .people {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 2px 0;
    padding: 6px;
  }

  .person {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 8px 2px 6px;
    border-radius: 10px;
    transition: background 0.15s var(--ease);
  }

  .person:hover {
    background: rgb(var(--ink) / 0.05);
  }

  .person.leaving {
    opacity: 0;
    transform: scale(0.6);
    pointer-events: none;
    transition:
      opacity 0.14s var(--ease),
      transform 0.14s var(--ease);
  }

  .face {
    position: relative;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    flex: none;
    border-radius: 19px;
    background: linear-gradient(180deg, rgb(var(--ink) / calc(var(--tint) + 0.05)), rgb(var(--ink) / var(--tint)));
    box-shadow: inset 0 0 0 0.5px rgb(var(--ink) / 0.14);
    font: 600 14px/1 var(--font-display);
    color: var(--text);
    transition: transform 0.12s var(--spring);
  }

  .letter {
    transition: opacity 0.2s var(--ease);
  }

  .shot {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
    opacity: 0;
    transition: opacity 0.25s var(--ease);
    pointer-events: none;
  }

  .pictured .letter {
    opacity: 0;
  }

  .pictured .shot {
    opacity: 1;
  }

  .person:active .face {
    transform: scale(0.94);
  }

  .face::after {
    content: "";
    position: absolute;
    top: -3.5px;
    right: -3.5px;
    bottom: -3.5px;
    left: -3.5px;
    border: 1.5px solid var(--text);
    border-radius: 50%;
    opacity: 0;
    transform: scale(0.88);
    transition:
      opacity 0.15s var(--ease),
      transform 0.22s var(--spring);
    pointer-events: none;
  }

  .person.on .face::after {
    opacity: 1;
    transform: none;
    -webkit-mask-image: radial-gradient(circle at 37px 37px, transparent 9.5px, #000 10.5px);
    mask-image: radial-gradient(circle at 37px 37px, transparent 9.5px, #000 10.5px);
  }

  .face.plus {
    --tint: 0;
    background: none;
    box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.2);
    color: var(--text-2);
  }

  .face.plus::after {
    display: none;
  }

  .face.small {
    width: 26px;
    height: 26px;
  }

  .mark {
    position: absolute;
    right: -3px;
    bottom: -3px;
    display: grid;
    place-items: center;
    z-index: 1;
    width: 15px;
    height: 15px;
    border-radius: 8px;
    background: var(--accent);
    box-shadow:
      0 0 0 2px rgb(var(--ink) / 0.04),
      0 0 0 2px var(--surface-solid);
    color: var(--on-accent);
  }

  .person:hover .mark {
    box-shadow:
      0 0 0 2px rgb(var(--ink) / 0.09),
      0 0 0 2px var(--surface-solid);
  }

  .editing .mark {
    top: -3px;
    bottom: auto;
  }

  .pname {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    line-height: 13px;
    color: var(--text-2);
    transition: color 0.15s var(--ease);
  }

  .person.on .pname,
  .person:hover .pname {
    color: var(--text);
  }

  .link-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 46px;
    padding: 0 13px 0 11px;
    text-align: left;
    transition: background 0.15s var(--ease);
  }

  .link-row:hover {
    background: rgb(var(--ink) / 0.04);
  }

  .foot {
    padding: 12px;
    flex: none;
    box-shadow: inset 0 0.5px 0 var(--line);
  }

  .launch {
    justify-content: center;
    width: 100%;
    height: 36px;
    border-radius: 18px;
  }

  .launch-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .stack {
    display: flex;
    flex: none;
    padding-left: 3px;
  }

  .mini {
    display: grid;
    place-items: center;
    width: 17px;
    height: 17px;
    position: relative;
    margin-left: -3px;
    border-radius: 9px;
    background: #55555b;
    box-shadow: 0 0 0 1.5px var(--exec-bottom);
    font: 700 9px/1 var(--font-display);
    color: #f5f5f7;
  }

  .spinner {
    width: 12px;
    height: 12px;
    border-radius: 6px;
    border: 1.5px solid rgb(127 127 127 / 0.35);
    border-top-color: currentColor;
    animation: spin 0.7s linear infinite;
  }
</style>
