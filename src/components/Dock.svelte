<script lang="ts" module>
  export type DockRoute = "home" | "editor" | "history" | "settings";
  export type DockCommand = { type: "navigate"; route: DockRoute } | { type: "search" };
  export type DockModel = { route: DockRoute };
</script>

<script lang="ts">
  import type { IconName } from "../lib/icons";
  import Icon from "./Icon.svelte";
  import Logo from "./Logo.svelte";
  import { haptic } from "../lib/haptics";

  let {
    model,
    native = false,
    reduced = false,
    oncommand,
  }: { model: DockModel; native?: boolean; reduced?: boolean; oncommand: (command: DockCommand) => void } = $props();

  const ITEMS: { route: DockRoute; label: string; keys: string; filled: IconName }[] = [
    { route: "home", label: "Home", keys: "⌘1", filled: "homeFill" },
    { route: "editor", label: "Editor", keys: "⌘2", filled: "codeFill" },
    { route: "history", label: "History", keys: "⌘4", filled: "historyFill" },
    { route: "settings", label: "Settings", keys: "⌘,", filled: "settingsFill" },
  ];

  const WIDTH = 44;
  const HOLD_MS = 150;
  const DRAG_START = 6;

  let nav: HTMLElement;
  let puck: HTMLElement;
  let buttons: HTMLButtonElement[] = $state([]);
  let slots = $state<number[]>([]);
  let offset = $state(0);
  let ready = $state(false);
  let live = $state(false);
  let scrubbing = $state(false);
  let lens = $state({ x: 0, lift: 0, stretch: 0 });
  let pending = $state<number | null>(null);

  let held = false;
  let startX = 0;
  let pointerX = 0;
  let velocity = 0;
  let frame = 0;
  let holdTimer = 0;
  let swallow = false;
  let crossed = -1;

  const active = $derived(ITEMS.findIndex((item) => item.route === model.route));
  const x = $derived(live ? lens.x : offset);
  const hot = $derived(scrubbing ? nearest(lens.x) : (pending ?? active));

  $effect(() => {
    if (pending !== null && pending === active) pending = null;
  });

  $effect(() => {
    const el = buttons[pending ?? active];
    if (!el) return;
    offset = el.offsetLeft;
    slots = buttons.map((button) => button.offsetLeft);
    requestAnimationFrame(() => (ready = true));
  });

  function nearest(at: number) {
    let best = 0;
    let gap = Infinity;
    for (let i = 0; i < slots.length; i++) {
      const distance = Math.abs(slots[i] - at);
      if (distance < gap) {
        gap = distance;
        best = i;
      }
    }
    return best;
  }

  function clamp(at: number) {
    return Math.min(slots[slots.length - 1] ?? 0, Math.max(slots[0] ?? 0, at));
  }

  function fade(slot: number) {
    if (!live) return 1;
    const closeness = Math.max(0, 1 - Math.abs(slot - lens.x) / 38);
    return 1 - Math.min(1, closeness * 1.5) * Math.min(1, lens.lift * 1.4);
  }

  function current() {
    const match = /matrix\(([^)]+)\)/.exec(getComputedStyle(puck).transform);
    return match ? Number(match[1].split(",")[4]) : offset;
  }

  function wake() {
    clearTimeout(holdTimer);
    if (live) return;
    lens = { x: current(), lift: 0, stretch: 0 };
    velocity = 0;
    crossed = nearest(lens.x);
    live = true;
    frame = requestAnimationFrame(step);
  }

  function step() {
    const goal = scrubbing ? pointerX : offset;
    let next = lens.x;
    if (reduced) {
      next = goal;
      velocity = 0;
    } else if (scrubbing) {
      velocity = (goal - next) * 0.34;
      next += velocity;
    } else {
      velocity = (velocity + (goal - next) * 0.17) * 0.6;
      next += velocity;
    }
    const lift = reduced ? (held ? 1 : 0) : lens.lift + ((held ? 1 : 0) - lens.lift) * 0.22;
    lens = { x: next, lift, stretch: reduced ? 0 : Math.min(0.22, Math.abs(velocity) / 26) };
    if (scrubbing) {
      const over = nearest(next);
      if (over !== crossed) {
        crossed = over;
        haptic("align");
      }
    }
    if (!held && Math.abs(goal - next) < 0.25 && Math.abs(velocity) < 0.25 && lift < 0.02) {
      live = false;
      lens = { x: goal, lift: 0, stretch: 0 };
      return;
    }
    frame = requestAnimationFrame(step);
  }

  function down(event: PointerEvent) {
    if (event.button !== 0) return;
    const tab = (event.target as Element).closest<HTMLElement>("[data-tab]");
    if (!tab) return;
    const index = Number(tab.dataset.tab);
    try {
      nav.setPointerCapture(event.pointerId);
    } catch {}
    held = true;
    startX = event.clientX;
    pointerX = clamp(event.clientX - nav.getBoundingClientRect().left - WIDTH / 2);
    if (index !== active) {
      pending = index;
      oncommand({ type: "navigate", route: ITEMS[index].route });
    }
    clearTimeout(holdTimer);
    holdTimer = window.setTimeout(wake, HOLD_MS);
  }

  function move(event: PointerEvent) {
    if (!held) return;
    pointerX = clamp(event.clientX - nav.getBoundingClientRect().left - WIDTH / 2);
    if (scrubbing || Math.abs(event.clientX - startX) < DRAG_START) return;
    wake();
    scrubbing = true;
  }

  function release(event: PointerEvent, commit: boolean) {
    if (!held) return;
    try {
      nav.releasePointerCapture(event.pointerId);
    } catch {}
    clearTimeout(holdTimer);
    const dragged = scrubbing;
    held = false;
    scrubbing = false;
    swallow = true;
    setTimeout(() => (swallow = false), 0);
    if (!dragged) return;
    haptic("level");
    const index = commit ? nearest(pointerX) : active;
    if (index !== active) {
      pending = index;
      oncommand({ type: "navigate", route: ITEMS[index].route });
    }
  }

  function choose(route: DockRoute) {
    if (swallow) return;
    oncommand({ type: "navigate", route });
  }

  $effect(() => {
    const up = (event: PointerEvent) => release(event, true);
    const cancel = (event: PointerEvent) => release(event, false);
    nav.addEventListener("pointerdown", down);
    nav.addEventListener("pointermove", move);
    nav.addEventListener("pointerup", up);
    nav.addEventListener("pointercancel", cancel);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(holdTimer);
      nav.removeEventListener("pointerdown", down);
      nav.removeEventListener("pointermove", move);
      nav.removeEventListener("pointerup", up);
      nav.removeEventListener("pointercancel", cancel);
    };
  });
</script>

<nav class="dock" class:native aria-label="Navigation" bind:this={nav}>
  {#each ITEMS as item, i (item.route)}
    <button
      class="item"
      class:active={hot === i}
      bind:this={buttons[i]}
      data-tab={i}
      title="{item.label}  {item.keys}"
      aria-label={item.label}
      aria-current={model.route === item.route ? "page" : undefined}
      style:opacity={fade(slots[i])}
      onclick={() => choose(item.route)}
    >
      {#if item.route === "home"}
        <Logo size={24} />
      {:else}
        <Icon name={item.filled} size={20} />
      {/if}
    </button>
  {/each}
  <span class="sep" aria-hidden="true"></span>
  <button class="item search" title="Search  ⌘K" aria-label="Search" onclick={() => oncommand({ type: "search" })}>
    <Icon name="search" size={19} />
  </button>

  <span class="puck" class:ready={ready && !reduced && !live} bind:this={puck} style:transform="translateX({x}px)" aria-hidden="true">
    <span class="pill" style:opacity={1 - lens.lift * 0.8}></span>
    {#if live}
      <span class="glass" style:opacity={Math.min(1, lens.lift * 1.6)} style:transform="scale({1 + 0.16 * lens.lift + lens.stretch}, {1 + 0.12 * lens.lift - lens.stretch * 0.4})">
        <span class="mirror">
          {#each ITEMS as item, i (item.route)}
            <span class="ghost" style:left="{slots[i] - lens.x}px">
              {#if item.route === "home"}
                <Logo size={24} />
              {:else}
                <Icon name={item.filled} size={20} />
              {/if}
            </span>
          {/each}
        </span>
        <span class="sheen"></span>
      </span>
    {/if}
  </span>
</nav>

<style>
  .dock {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    width: 100%;
    height: 100%;
    padding: 0 6px;
    border-radius: 16px;
    user-select: none;
    -webkit-user-select: none;
  }

  .dock:not(.native) {
    background: var(--panel-sheen), var(--surface-float);
    backdrop-filter: var(--float-blur);
    -webkit-backdrop-filter: var(--float-blur);
    box-shadow:
      var(--shadow-float),
      inset 0 0 0 1px rgb(var(--ink) / 0.1);
  }

  .puck {
    position: absolute;
    top: 6px;
    left: 0;
    width: 44px;
    height: 36px;
    pointer-events: none;
  }

  .puck.ready {
    transition: transform 0.34s cubic-bezier(0.3, 1.22, 0.5, 1);
  }

  .pill {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    border-radius: 11px;
    background: linear-gradient(180deg, rgb(var(--ink) / 0.27), rgb(var(--ink) / 0.21));
    box-shadow:
      inset 0 1px 0 rgb(var(--ink) / 0.14),
      0 1px 2px rgb(0 0 0 / calc(0.4 * var(--shade))),
      0 5px 12px -5px rgb(0 0 0 / calc(0.7 * var(--shade)));
  }

  .glass {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: 11px;
    background: linear-gradient(180deg, rgb(var(--ink) / 0.07), rgb(var(--ink) / 0.02) 55%, rgb(var(--ink) / 0.05));
    backdrop-filter: blur(7px);
    -webkit-backdrop-filter: blur(7px);
    box-shadow:
      0 9px 18px -9px rgb(0 0 0 / calc(0.75 * var(--shade))),
      0 1px 3px rgb(0 0 0 / calc(0.3 * var(--shade)));
    will-change: transform;
  }

  .mirror {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    transform: scale(1.2);
    color: var(--text);
  }

  .ghost {
    position: absolute;
    top: 0;
    display: grid;
    place-items: center;
    width: 44px;
    height: 36px;
  }

  .sheen {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background:
      radial-gradient(70% 46% at 26% -6%, rgb(255 255 255 / 0.2), transparent 70%),
      radial-gradient(60% 40% at 78% 106%, rgb(255 255 255 / 0.1), transparent 70%);
    box-shadow:
      inset 0 1px 0.5px rgb(255 255 255 / 0.55),
      inset 0 -1px 0.5px rgb(255 255 255 / 0.2),
      inset 1px 0 0.5px rgb(255 255 255 / 0.1),
      inset -1px 0 0.5px rgb(255 255 255 / 0.1),
      inset 0 0 0 0.5px rgb(var(--ink) / 0.2);
  }

  .item {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 36px;
    border-radius: 11px;
    color: var(--text-2);
    transition: color 0.12s var(--ease);
  }

  .item:hover {
    color: var(--text);
  }

  .item :global(.logo) {
    color: inherit;
  }

  .item.search {
    transition:
      color 0.12s var(--ease),
      transform 0.12s var(--ease);
  }

  .item.search:active {
    transform: scale(0.96);
  }

  .item.active {
    color: var(--text);
  }

  .item:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1px rgb(var(--ink) / 0.5);
  }

  .sep {
    flex: none;
    width: 0.5px;
    height: 20px;
    margin: 0 4px;
    background: var(--line-2);
  }
</style>
