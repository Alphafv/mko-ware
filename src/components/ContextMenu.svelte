<script lang="ts" module>
  import type { IconName } from "../lib/icons";
  export type MenuItem = { label: string; icon?: IconName; danger?: boolean; disabled?: boolean; keys?: string; detail?: string; checked?: boolean; image?: string; run: () => void } | "separator";
</script>

<script lang="ts">
  import { clickOutside } from "../lib/motion";
  import Icon from "./Icon.svelte";
  import Keys from "./Keys.svelte";

  let { x, y, items, onclose, anchor, above = false, end = false }: { x: number; y: number; items: MenuItem[]; onclose: () => void; anchor?: HTMLElement; above?: boolean; end?: boolean } = $props();

  let menu: HTMLDivElement;
  let left = $state(0);
  let top = $state(0);
  let origin = $state<string>();

  const indent = $derived(items.some((item) => item !== "separator" && (item.icon || item.checked !== undefined)));
  const pictured = $derived(items.some((item) => item !== "separator" && item.image));
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  $effect(() => {
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const box = anchor?.getBoundingClientRect();
    const bottom = window.innerHeight - height - 8;
    let nextTop = above ? Math.max(8, y - height) : Math.max(8, Math.min(y, bottom));
    let nextLeft = Math.max(8, Math.min(end ? x - width : x, window.innerWidth - width - 8));
    let nextOrigin: string | undefined;
    if (box && y > bottom) {
      if (box.top >= height + 14) {
        nextTop = box.top - height - 6;
        nextOrigin = "100% 100%";
      } else if (box.left >= width + 14) {
        nextLeft = box.left - width - 6;
        nextTop = Math.max(8, Math.min(box.top, bottom));
        nextOrigin = `100% ${box.top + box.height / 2 - nextTop}px`;
      }
    }
    left = nextLeft;
    top = nextTop;
    origin = nextOrigin;
    menu.focus({ preventScroll: true });
  });

  function dismiss() {
    const inside = menu?.contains(document.activeElement);
    onclose();
    if (inside && opener?.isConnected) opener.focus({ preventScroll: true });
  }

  function choose(item: MenuItem) {
    if (item === "separator" || item.disabled) return;
    dismiss();
    item.run();
  }

  function key(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      dismiss();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>(".item:not(:disabled)")];
    if (!buttons.length) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = current < 0 ? (step > 0 ? 0 : buttons.length - 1) : (current + step + buttons.length) % buttons.length;
    buttons[next].focus();
  }
</script>

<svelte:window onkeydown={key} onblur={dismiss} />

<div
  class="menu"
  class:above
  class:end
  bind:this={menu}
  style:left="{left}px"
  style:top="{top}px"
  style:transform-origin={origin}
  use:clickOutside={(event) => {
    if (!anchor?.contains(event.target as Node)) dismiss();
  }}
  oncontextmenu={(e) => e.preventDefault()}
  role="menu"
  aria-label={anchor?.getAttribute("aria-label") ?? undefined}
  tabindex="-1"
>
  {#each items as item, i (i)}
    {#if item === "separator"}
      <div class="separator" role="separator"></div>
    {:else}
      <button class="item" class:danger={item.danger} disabled={item.disabled} onclick={() => choose(item)} role={item.checked === undefined ? "menuitem" : "menuitemradio"} aria-checked={item.checked}>
        {#if item.checked}
          <span class="glyph"><Icon name="checkSmall" size={12} /></span>
        {:else if item.icon}
          <span class="glyph"><Icon name={item.icon} size={15} /></span>
        {:else if indent}
          <span class="glyph spacer"></span>
        {/if}
        {#if item.image}
          <img class="swatch" src={item.image} alt="" draggable="false" />
        {:else if pictured}
          <span class="swatch blank"></span>
        {/if}
        <span class="label">{item.label}</span>
        {#if item.detail}<span class="detail">{item.detail}</span>{/if}
        {#if item.keys}<span class="shortcut"><Keys combo={item.keys} /></span>{/if}
      </button>
    {/if}
  {/each}
</div>

<style>
  .menu {
    position: fixed;
    z-index: 90;
    min-width: 200px;
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 4px;
    border-radius: 10px;
    background: var(--surface-float);
    backdrop-filter: var(--float-blur);
    -webkit-backdrop-filter: var(--float-blur);
    box-shadow:
      inset 0 0 0 0.5px var(--line-2),
      inset 0 1px 0 rgb(var(--ink) / 0.04),
      0 18px 40px -12px rgb(0 0 0 / calc(0.75 * var(--shade))),
      0 6px 14px -6px rgb(0 0 0 / calc(0.6 * var(--shade)));
    transform-origin: 0 0;
    animation: pop-in 0.16s var(--ease);
  }

  .menu.above {
    transform-origin: 0 100%;
  }

  .menu.end {
    transform-origin: 100% 0;
  }

  .menu.end.above {
    transform-origin: 100% 100%;
  }

  .menu:focus-visible {
    outline: none;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 28px;
    padding: 0 8px;
    border-radius: 6px;
    color: var(--text);
    font-size: 13px;
    text-align: left;
  }

  .item:focus-visible {
    outline: none;
  }

  .glyph {
    display: grid;
    place-items: center;
    width: 15px;
    flex: none;
    color: var(--text-3);
  }

  .swatch {
    flex: none;
    width: 30px;
    height: 17px;
    border-radius: 4px;
    object-fit: cover;
    box-shadow: 0 0 0 0.5px rgb(var(--ink) / 0.16);
  }

  .swatch.blank {
    background: var(--panel);
  }

  .item:hover:not(:disabled) {
    background: var(--row-selected);
    box-shadow: var(--row-selected-edge);
  }

  .item:focus-visible {
    background: var(--row-selected);
    box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.5);
  }

  .item:hover:not(:disabled) .glyph,
  .item:focus-visible .glyph {
    color: var(--text);
  }

  .item:disabled {
    color: var(--text-4);
  }

  .item:disabled .glyph {
    color: var(--text-4);
  }

  .label {
    flex: 1;
    white-space: nowrap;
  }

  .shortcut,
  .detail {
    display: flex;
    margin-left: 18px;
  }

  .detail {
    font: 11px var(--mono);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }

  .item:disabled .shortcut :global(.keys) {
    color: var(--text-4);
  }

  .separator {
    height: 0.5px;
    margin: 4px 8px;
    background: var(--line-2);
  }
</style>
