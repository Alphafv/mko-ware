<script lang="ts">
  import { haptic } from "../lib/haptics";

  let {
    value = 0,
    min = 0,
    max = 100,
    step = 1,
    disabled = false,
    suffix = "",
    label = "",
    oninput,
    onchange,
  }: {
    value?: number;
    min?: number;
    max?: number;
    step?: number;
    disabled?: boolean;
    suffix?: string;
    label?: string;
    oninput?: (value: number) => void;
    onchange?: (value: number) => void;
  } = $props();

  let track: HTMLDivElement;
  let dragging = $state(false);
  let local = $state<number | null>(null);

  const detents = $derived((max - min) / step <= 24);
  const shown = $derived(local ?? value);
  const ratio = $derived(Math.min(1, Math.max(0, (shown - min) / (max - min))));

  function at(clientX: number) {
    const rect = track.getBoundingClientRect();
    const raw = min + ((clientX - rect.left) / rect.width) * (max - min);
    const snapped = Math.round(raw / step) * step;
    return Math.min(max, Math.max(min, snapped));
  }

  function down(event: PointerEvent) {
    if (disabled) return;
    dragging = true;
    track.setPointerCapture(event.pointerId);
    local = at(event.clientX);
    oninput?.(local);
  }

  function move(event: PointerEvent) {
    if (!dragging) return;
    const next = at(event.clientX);
    if (next !== local) {
      local = next;
      if (next === min || next === max) haptic("level");
      else if (detents) haptic("align");
      oninput?.(next);
    }
  }

  function up() {
    if (!dragging) return;
    dragging = false;
    if (local !== null) onchange?.(local);
    local = null;
  }

  function key(event: KeyboardEvent) {
    if (disabled) return;
    const delta = event.key === "ArrowRight" || event.key === "ArrowUp" ? step : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -step : 0;
    if (!delta) return;
    event.preventDefault();
    const next = Math.min(max, Math.max(min, value + delta * (event.shiftKey ? 10 : 1)));
    onchange?.(next);
  }
</script>

<div
  class="slider"
  class:dragging
  class:disabled
  role="slider"
  tabindex={disabled ? -1 : 0}
  aria-valuemin={min}
  aria-valuemax={max}
  aria-valuenow={shown}
  aria-valuetext="{shown}{suffix}"
  aria-label={label || undefined}
  aria-disabled={disabled || undefined}
  onkeydown={key}
>
  <div
    class="track"
    bind:this={track}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    role="presentation"
  >
    <div class="rail"><div class="fill" style:width="{ratio * 100}%"></div></div>
    <div class="knob" style:left="{ratio * 100}%">
      <span class="bubble">{shown}{suffix}</span>
    </div>
  </div>
</div>

<style>
  .slider {
    width: 100%;
    padding: 3px 0;
    border-radius: 8px;
  }

  .track {
    position: relative;
    height: 24px;
    display: flex;
    align-items: center;
    touch-action: none;
  }

  .rail {
    position: relative;
    width: 100%;
    height: 4px;
    border-radius: 99px;
    background: rgb(var(--ink) / 0.1);
    overflow: hidden;
  }

  .fill {
    position: absolute;
    inset: 0 auto 0 0;
    border-radius: inherit;
    background: var(--accent);
  }

  .knob {
    position: absolute;
    top: 50%;
    width: 16px;
    height: 16px;
    margin: -8px 0 0 -8px;
    border-radius: 99px;
    background: var(--knob);
    box-shadow:
      0 2px 6px rgb(0 0 0 / calc(0.45 * var(--shade))),
      0 0 0 0.5px rgb(0 0 0 / calc(0.25 * var(--shade)));
    transition: transform 0.12s var(--spring);
  }

  .dragging .knob {
    transform: scale(1.12);
  }

  .bubble {
    position: absolute;
    bottom: 24px;
    left: 50%;
    padding: 3px 7px;
    border-radius: 6px;
    background: var(--accent);
    color: var(--on-accent);
    font: 600 11px/1.2 var(--font);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    opacity: 0;
    transform: translate(-50%, 0);
    transition: opacity 0.12s var(--ease);
    pointer-events: none;
  }

  .dragging .bubble {
    opacity: 1;
  }

  .disabled {
    opacity: 0.4;
  }
</style>
