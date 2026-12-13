<script lang="ts">
  import { haptic } from "../lib/haptics";

  let {
    checked = false,
    disabled = false,
    label = "",
    size = "regular",
    onchange,
  }: { checked?: boolean; disabled?: boolean; label?: string; size?: "regular" | "small"; onchange?: (value: boolean) => void } = $props();

  let pressed = $state(false);
  let slide = $state<number | null>(null);
  let squash = $state(0);

  let startX = 0;
  let moved = false;
  let swallow = false;

  const travel = $derived(size === "small" ? 10 : 14);
  const progress = $derived(slide ?? (checked ? 1 : 0));
  const fill = $derived(Math.min(1, Math.max(0, progress)));

  function down(event: PointerEvent) {
    if (disabled || event.button !== 0) return;
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {}
    pressed = true;
    moved = false;
    startX = event.clientX;
  }

  function move(event: PointerEvent) {
    if (!pressed) return;
    const delta = event.clientX - startX;
    if (!moved && Math.abs(delta) < 3) return;
    moved = true;
    const raw = (checked ? 1 : 0) + delta / travel;
    const before = (slide ?? (checked ? 1 : 0)) > 0.5;
    const over = raw < 0 ? raw : raw > 1 ? raw - 1 : 0;
    slide = Math.min(1, Math.max(0, raw));
    squash = Math.sign(over) * (1 - 1 / (Math.abs(over) * 0.5 + 1));
    if (slide > 0.5 !== before) haptic("align");
  }

  function up(commit: boolean) {
    if (!pressed) return;
    const next = moved ? (slide ?? 0) > 0.5 : !checked;
    pressed = false;
    slide = null;
    squash = 0;
    swallow = true;
    setTimeout(() => (swallow = false), 0);
    if (commit && next !== checked) {
      if (!moved) haptic("level");
      onchange?.(next);
    }
  }

  function click() {
    if (disabled || swallow) return;
    onchange?.(!checked);
  }
</script>

<button
  class="switch"
  class:on={checked}
  class:pressed
  class:sliding={slide !== null}
  class:disabled
  class:small={size === "small"}
  role="switch"
  aria-checked={checked}
  aria-label={label}
  {disabled}
  style:--p={progress}
  style:--fill={fill}
  style:--squash={squash}
  style:--press={Math.abs(squash)}
  onclick={click}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={() => up(true)}
  onpointercancel={() => up(false)}
>
  <span class="tint"></span>
  <span class="knob"></span>
</button>

<style>
  .switch {
    --travel: 14px;
    --half: 1.2px;
    position: relative;
    width: 42px;
    height: 22px;
    border-radius: 11px;
    background: rgb(var(--ink) / 0.13);
    box-shadow: inset 0 0 0 0.5px rgb(var(--ink) / 0.08);
    flex-shrink: 0;
    touch-action: none;
  }

  .switch::after {
    content: "";
    position: absolute;
    top: -4px;
    right: -3px;
    bottom: -4px;
    left: -3px;
  }

  .tint {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    border-radius: inherit;
    background: rgb(var(--ink) / 0.52);
    opacity: var(--fill);
    transition: opacity 0.28s var(--ease);
  }

  .sliding .tint {
    transition: none;
  }

  .knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 24px;
    height: 18px;
    border-radius: 9px;
    background: #ffffff;
    box-shadow:
      0 0 0 0.5px rgb(0 0 0 / 0.08),
      0 1px 1px rgb(0 0 0 / 0.14),
      0 3px 6px rgb(0 0 0 / 0.2);
    transform: translateX(calc(var(--p) * var(--travel)));
    transition:
      transform 0.46s cubic-bezier(0.3, 1.36, 0.46, 1),
      box-shadow 0.2s var(--ease),
      background 0.2s var(--ease);
  }

  .pressed .knob {
    transform: translateX(calc(var(--p) * var(--travel) + var(--squash) * var(--half))) scale(calc(1.12 - var(--press) * 0.1), calc(1.16 + var(--press) * 0.04));
    background: rgb(255 255 255 / 0.86);
    box-shadow:
      inset 0 1px 0.5px rgb(255 255 255 / 0.9),
      inset 0 0 0 0.5px rgb(255 255 255 / 0.5),
      0 0 0 0.5px rgb(0 0 0 / 0.1),
      0 6px 12px -2px rgb(0 0 0 / 0.32);
    transition:
      transform 0.22s var(--spring),
      box-shadow 0.2s var(--ease),
      background 0.2s var(--ease);
  }

  .sliding .knob {
    transition:
      box-shadow 0.2s var(--ease),
      background 0.2s var(--ease);
  }

  .switch:focus-visible {
    outline-offset: 3px;
    border-radius: 11px;
  }

  .switch.disabled {
    opacity: 0.4;
  }

  .switch.small {
    --travel: 10px;
    --half: 0.7px;
    width: 28px;
    height: 16px;
    border-radius: 8px;
  }

  .small .knob {
    width: 14px;
    height: 12px;
    border-radius: 6px;
  }
</style>
