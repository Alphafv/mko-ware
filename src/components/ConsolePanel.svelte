<script lang="ts">
  import { tick } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { app, clearConsole, setSetting, type ConsoleLine } from "../lib/state.svelte";
  import { motion, tooltip } from "../lib/motion";
  import Icon from "./Icon.svelte";

  type Problem = { from: number; line: number; message: string; error: boolean };

  let { max = 0, problems = null, onjump }: { max?: number; problems?: Problem[] | null; onjump?: (from: number) => void } = $props();

  const MIN = 96;
  const KEY = "ow.console.height";

  type Filter = "all" | "warning" | "error";
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "warning", label: "Warnings" },
    { id: "error", label: "Errors" },
  ];

  let height = $state(readHeight());
  let filter = $state<Filter>("all");
  let resizing = $state(false);
  let copied = $state(false);
  let list = $state<HTMLDivElement>();
  let pinned = true;
  let copyTimer = 0;

  const ceiling = $derived(Math.max(MIN, max > 0 ? max : Infinity));
  const size = $derived(Math.round(Math.min(Math.max(height, MIN), ceiling)));
  const visible = $derived(filter === "all" ? app.consoleLines : app.consoleLines.filter((line) => line.kind === filter));
  const found = $derived(!problems ? [] : filter === "all" ? problems : problems.filter((item) => item.error === (filter === "error")));

  function readHeight() {
    try {
      const saved = Number(localStorage.getItem(KEY));
      if (Number.isFinite(saved) && saved >= MIN) return saved;
    } catch {}
    return 180;
  }

  function saveHeight() {
    try {
      localStorage.setItem(KEY, String(Math.round(size)));
    } catch {}
  }

  function grow(node: HTMLElement, { duration = 200, easing = cubicOut } = {}) {
    if (motion.reduced) return { duration: 0 };
    const full = node.offsetHeight;
    return {
      duration,
      easing,
      css: (t: number) => `height:${t * full}px;opacity:${Math.min(1, t * 1.6)}`,
    };
  }

  function pad(value: number) {
    return String(value).padStart(2, "0");
  }

  function clock(at: number) {
    const date = new Date(at);
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function atBottom() {
    if (!list) return true;
    return list.scrollTop + list.clientHeight >= list.scrollHeight - 6;
  }

  function track() {
    pinned = atBottom();
  }

  function stick() {
    if (list) list.scrollTop = list.scrollHeight;
  }

  $effect.pre(() => {
    visible;
    if (!pinned && !atBottom()) return;
    pinned = true;
    tick().then(stick);
  });

  function startResize(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    resizing = true;
    const startY = event.clientY;
    const startHeight = size;
    const body = document.body.style;
    const previous = { cursor: body.cursor, select: body.userSelect };
    body.cursor = "row-resize";
    body.userSelect = "none";
    const move = (e: PointerEvent) => {
      height = Math.min(ceiling, Math.max(MIN, startHeight + startY - e.clientY));
      if (pinned) requestAnimationFrame(stick);
    };
    const up = () => {
      resizing = false;
      body.cursor = previous.cursor;
      body.userSelect = previous.select;
      height = size;
      saveHeight();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function nudge(event: KeyboardEvent) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    height = Math.min(ceiling, Math.max(MIN, size + (event.key === "ArrowUp" ? 10 : -10)));
    saveHeight();
    if (pinned) requestAnimationFrame(stick);
  }

  function plain(lines: ConsoleLine[]) {
    return lines.map((line) => `${clock(line.at)}  ${line.text}`).join("\n");
  }

  async function copy() {
    if (!visible.length) return;
    try {
      await navigator.clipboard.writeText(plain(visible));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => (copied = false), 1400);
    } catch {}
  }

  function clear() {
    clearConsole();
    pinned = true;
  }
</script>

<section
  class="console"
  class:resizing
  style:height="{size}px"
  in:grow
  out:grow={{ duration: 150 }}
  aria-label="Console"
>
  <div
    class="handle"
    onpointerdown={startResize}
    onkeydown={nudge}
    role="slider"
    tabindex="0"
    aria-orientation="vertical"
    aria-label="Console height"
    aria-valuenow={size}
    aria-valuemin={MIN}
    aria-valuemax={Number.isFinite(ceiling) ? Math.round(ceiling) : undefined}
  ></div>

  <header>
    <span class="title">Console</span>
    <div class="filters" role="group" aria-label="Filter output">
      {#each filters as item (item.id)}
        <button class="filter" class:selected={filter === item.id} aria-pressed={filter === item.id} onpointerdown={(e) => e.button === 0 && (filter = item.id)} onclick={() => (filter = item.id)}>
          {item.label}
        </button>
      {/each}
    </div>
    <span class="spacer"></span>
    <button class="icon-btn" onclick={copy} disabled={!visible.length} aria-label="Copy output" use:tooltip={{ text: copied ? "Copied" : "Copy", side: "top" }}>
      <Icon name={copied ? "check" : "copy"} size={15} />
    </button>
    <button class="icon-btn" onclick={clear} disabled={!app.consoleLines.length} aria-label="Clear console" use:tooltip={{ text: "Clear", side: "top" }}>
      <Icon name="broom" size={15} />
    </button>
    <button class="icon-btn" onclick={() => setSetting("console", false)} aria-label="Close console" use:tooltip={{ text: "Close", side: "top", keys: "⇧⌘Y" }}>
      <Icon name="dismiss" size={15} />
    </button>
  </header>

  {#if found.length}
    <div class="problems" role="group" aria-label="Problems in this script">
      {#each found as item, i (i)}
        <button class="line problem" class:error={item.error} onclick={() => onjump?.(item.from)} aria-label="Line {item.line}. {item.message}">
          <span class="time">Ln {item.line}</span>
          <span class="text"><span class="mark"><Icon name={item.error ? "dismiss" : "warning"} size={12} /></span>{item.message}</span>
        </button>
      {/each}
    </div>
  {/if}

  <div class="list" bind:this={list} onscroll={track} role="log">
    {#if visible.length}
      {#each visible as line (line.id)}
        <div class="line {line.kind}">
          <span class="time">{clock(line.at)}</span>
          <span class="text">{#if line.kind === "warning" || line.kind === "error"}<span class="mark"><Icon name={line.kind === "error" ? "dismiss" : "warning"} size={12} /></span>{/if}{line.text}</span>
        </div>
      {/each}
    {:else if !found.length}
      <div class="empty">
        {#if app.consoleLines.length}
          <span>{filter === "warning" ? "No warnings." : "No errors."} <button class="show-all" onclick={() => (filter = "all")}>Show all</button></span>
        {:else if app.attached}
          Output from Roblox shows up here.
        {:else}
          Open Roblox to see its output.
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .console {
    position: relative;
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
    min-height: 0;
    border-top: 0.5px solid var(--line);
    overflow: hidden;
  }

  .handle {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 2;
    height: 6px;
    cursor: row-resize;
  }

  .handle::after {
    content: "";
    position: absolute;
    top: 1px;
    left: 50%;
    width: 36px;
    height: 3px;
    margin-left: -18px;
    border-radius: 3px;
    background: rgb(var(--ink) / 0.18);
    opacity: 0;
    transition: opacity 0.12s var(--ease);
  }

  .handle:hover::after,
  .handle:focus-visible::after,
  .resizing .handle::after {
    opacity: 1;
  }

  .handle:focus-visible {
    outline: none;
  }

  .handle:focus-visible::after {
    background: rgb(var(--ink) / 0.6);
  }

  header {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 32px;
    padding: 0 8px 0 16px;
    flex-shrink: 0;
  }

  .title {
    margin-right: 10px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2);
  }

  .filters {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .filter {
    position: relative;
    height: 22px;
    padding: 0 8px;
    border-radius: 6px;
    font-size: 12px;
    color: var(--text-3);
    transition:
      background 0.2s var(--ease),
      color 0.2s var(--ease),
      box-shadow 0.2s var(--ease);
  }

  .filter::before {
    content: "";
    position: absolute;
    inset: -1px 0;
  }

  .filter:hover {
    background: rgb(var(--ink) / 0.045);
    color: var(--text-2);
  }

  .filter.selected {
    background: rgb(var(--ink) / 0.075);
    box-shadow: inset 0 0 0 0.5px rgb(var(--ink) / 0.09);
    color: var(--text);
  }

  .spacer {
    flex: 1;
  }

  .icon-btn {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 7px;
    color: var(--text-2);
    transition:
      background 0.2s var(--ease),
      color 0.2s var(--ease),
      opacity 0.2s var(--ease),
      transform 0.12s var(--spring);
  }

  .icon-btn:hover:not(:disabled) {
    background: rgb(var(--ink) / 0.06);
    color: var(--text);
  }

  .icon-btn:active:not(:disabled) {
    transform: scale(0.96);
  }

  .icon-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 8px 16px 12px;
    font: 12px/1.55 var(--mono);
    user-select: text;
    -webkit-user-select: text;
    cursor: text;
  }

  .problems {
    flex: none;
    max-height: 42%;
    overflow-y: auto;
    padding: 6px 10px;
    border-bottom: 0.5px solid var(--line);
    font: 12px/1.55 var(--mono);
  }

  .problem {
    width: 100%;
    padding: 2px 6px;
    border-radius: 6px;
    font: inherit;
    text-align: left;
    transition: background-color 0.15s var(--ease);
  }

  .problem:hover {
    background: rgb(var(--ink) / 0.06);
  }

  .problem:active {
    background: rgb(var(--ink) / 0.1);
  }

  .line {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 12px;
    color: var(--text);
  }

  .time {
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
    user-select: none;
    -webkit-user-select: none;
  }

  .text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .line.info {
    color: var(--text-2);
  }

  .line.app {
    color: var(--text-3);
  }

  .line.error {
    color: var(--danger);
  }

  .line.error .mark {
    color: var(--danger);
  }

  .mark {
    display: inline-flex;
    margin-right: 6px;
    color: var(--text-2);
    vertical-align: -1px;
  }

  .empty {
    display: grid;
    place-items: center;
    height: 100%;
    font: 12px var(--font);
    color: var(--text-3);
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }

  .show-all {
    padding: 4px 6px;
    margin: -4px -6px -4px -2px;
    color: var(--text-2);
    transition: color 0.12s var(--ease);
  }

  .show-all:hover {
    color: var(--text);
  }
</style>
