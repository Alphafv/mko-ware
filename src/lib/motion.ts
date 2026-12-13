import { cubicOut, quintOut } from "svelte/easing";
import type { TransitionConfig } from "svelte/transition";
import type { AnimationConfig } from "svelte/animate";
import { keyGlyphs } from "./keys.svelte";

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

const systemQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

export const motion = { reduced: systemQuery?.matches ?? false };

export function systemReducedMotion() {
  return systemQuery?.matches ?? false;
}

export function onMediaChange(query: MediaQueryList | null, fn: () => void) {
  if (!query) return;
  if (typeof query.addEventListener === "function") query.addEventListener("change", fn);
  else query.addListener(fn);
}

export function onSystemMotionChange(fn: () => void) {
  onMediaChange(systemQuery, fn);
}

const canAnimate = typeof Element !== "undefined" && typeof Element.prototype.animate === "function";

const instant = (): TransitionConfig => (canAnimate ? { duration: 120, css: (t) => `opacity:${t}` } : { duration: 0 });

export function calm(duration: number, easing = cubicOut) {
  return { duration: motion.reduced ? 0 : duration, easing };
}

export function sink(_node: Element, { duration = 150, y = -4 } = {}): TransitionConfig {
  if (motion.reduced) return instant();
  return {
    duration,
    easing: cubicOut,
    css: (t, u) => `opacity:${t};transform:translate3d(0,${u * y}px,0)`,
  };
}

export function slideIn(_node: Element, { duration = 200, x = 12 } = {}): TransitionConfig {
  if (motion.reduced) return instant();
  return {
    duration,
    easing: cubicOut,
    css: (t, u) => `opacity:${t};transform:translate3d(${u * x}px,0,0)`,
  };
}

export function rise(_node: Element, { duration = 260, y = 6, x = 0 } = {}): TransitionConfig {
  if (motion.reduced) return instant();
  return {
    duration,
    easing: quintOut,
    css: (t, u) => `opacity:${t};transform:translate3d(${u * x}px,${u * y}px,0)`,
  };
}

export function fade(_node: Element, { duration = 160 } = {}): TransitionConfig {
  return { duration: motion.reduced || !canAnimate ? 0 : duration, css: (t) => `opacity:${t}` };
}

export function pop(_node: Element, { duration = 220 } = {}): TransitionConfig {
  if (motion.reduced) return instant();
  return {
    duration,
    easing: quintOut,
    css: (t) => `opacity:${t};transform:scale(${0.5 + 0.5 * t})`,
  };
}

export function sheet(_node: Element, { duration = 320 } = {}): TransitionConfig {
  if (motion.reduced) return instant();
  return {
    duration,
    easing: quintOut,
    css: (t, u) => `opacity:${Math.min(1, t * 1.8)};transform:translate3d(0,${u * 14}px,0) scale(${0.94 + 0.06 * t})`,
  };
}

export function unfold(node: HTMLElement, { duration = 220 } = {}): TransitionConfig {
  if (motion.reduced) return instant();
  const style = getComputedStyle(node);
  const height = node.offsetHeight;
  const top = parseFloat(style.paddingTop) || 0;
  const bottom = parseFloat(style.paddingBottom) || 0;
  return {
    duration,
    easing: quintOut,
    css: (t) => `box-sizing:border-box;height:${t * height}px;min-height:0;padding-top:${t * top}px;padding-bottom:${t * bottom}px;overflow:hidden;opacity:${t}`,
  };
}

export function glide(node: HTMLElement, { from, to }: { from: DOMRect; to: DOMRect }, { duration = 260, origin = null }: { duration?: number; origin?: DOMRect | null } = {}): AnimationConfig {
  const frame = origin ? node.parentElement?.getBoundingClientRect() : undefined;
  const dx = from.left - to.left - (origin && frame ? origin.left - frame.left : 0);
  const dy = from.top - to.top - (origin && frame ? origin.top - frame.top : 0);
  if (motion.reduced || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) return { duration: 0 };
  return {
    duration,
    easing: quintOut,
    css: (_t, u) => `transform:translate3d(${u * dx}px,${u * dy}px,0)`,
  };
}

export function refade(node: Element | null | undefined, duration = 160) {
  if (!node || motion.reduced || typeof node.animate !== "function") return;
  node.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: "ease-out" });
}

export function smoothHeight(node: HTMLElement) {
  const inner = node.firstElementChild as HTMLElement | null;
  if (!inner || typeof ResizeObserver !== "function" || typeof node.animate !== "function") return {};
  let height = inner.offsetHeight;
  let width = inner.offsetWidth;
  let running: Animation | null = null;
  const observer = new ResizeObserver(() => {
    const next = inner.offsetHeight;
    const wide = inner.offsetWidth;
    const from = running ? node.getBoundingClientRect().height : height;
    const steady = wide !== width || next === height;
    height = next;
    width = wide;
    if (steady || motion.reduced || !next || !from) return;
    running?.cancel();
    node.style.overflow = "hidden";
    const run = node.animate([{ height: `${from}px` }, { height: `${next}px` }], { duration: 260, easing: EASE });
    running = run;
    const settle = () => {
      if (running !== run) return;
      running = null;
      node.style.overflow = "";
    };
    run.onfinish = settle;
    run.oncancel = settle;
  });
  observer.observe(inner);
  return {
    destroy() {
      observer.disconnect();
      running?.cancel();
    },
  };
}

let tip: HTMLDivElement | null = null;
let tipTimer = 0;
let warmUntil = 0;

function ensureTip() {
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "ow-tip";
    document.body.appendChild(tip);
  }
  return tip;
}

export function tooltip(node: HTMLElement, options: { text: string; side?: "right" | "bottom" | "top"; keys?: string } | string) {
  let config = typeof options === "string" ? { text: options } : options;
  const show = () => {
    clearTimeout(tipTimer);
    const warm = performance.now() < warmUntil || !!tip?.classList.contains("show");
    tipTimer = window.setTimeout(() => {
      if (!config.text) return;
      const el = ensureTip();
      el.style.transitionDuration = warm ? "0s" : "";
      el.innerHTML = "";
      const label = document.createElement("span");
      label.textContent = config.text;
      el.appendChild(label);
      if (config.keys) {
        const keys = document.createElement("span");
        keys.className = "keys";
        for (const part of keyGlyphs(config.keys)) {
          const cell = document.createElement("span");
          cell.className = `k ${part.kind}`;
          cell.textContent = part.glyph;
          keys.appendChild(cell);
        }
        el.appendChild(keys);
      }
      const rect = node.getBoundingClientRect();
      const side = config.side ?? "right";
      el.dataset.side = side;
      el.style.left = `${side === "right" ? rect.right + 10 : rect.left + rect.width / 2}px`;
      el.style.top = `${side === "right" ? rect.top + rect.height / 2 : side === "top" ? rect.top - 8 : rect.bottom + 8}px`;
      el.classList.add("show");
    }, warm ? 0 : 400);
  };
  const hide = () => {
    clearTimeout(tipTimer);
    if (!tip?.classList.contains("show")) return;
    warmUntil = performance.now() + 600;
    tip.style.transitionDuration = "";
    tip.classList.remove("show");
  };
  const focus = () => {
    if (node.matches(":focus-visible")) show();
  };
  node.addEventListener("pointerenter", show);
  node.addEventListener("pointerleave", hide);
  node.addEventListener("pointerdown", hide);
  node.addEventListener("focusin", focus);
  node.addEventListener("focusout", hide);
  return {
    update(next: typeof options) {
      config = typeof next === "string" ? { text: next } : next;
    },
    destroy() {
      hide();
      node.removeEventListener("pointerenter", show);
      node.removeEventListener("pointerleave", hide);
      node.removeEventListener("pointerdown", hide);
      node.removeEventListener("focusin", focus);
      node.removeEventListener("focusout", hide);
    },
  };
}

export function autofocus(node: HTMLInputElement, select = true) {
  requestAnimationFrame(() => {
    node.focus();
    if (select) {
      const dot = node.value.lastIndexOf(".");
      node.setSelectionRange(0, dot > 0 ? dot : node.value.length);
    }
  });
}

export function clickOutside(node: HTMLElement, handler: (event: PointerEvent) => void) {
  const onDown = (event: PointerEvent) => {
    if (!node.contains(event.target as Node)) handler(event);
  };
  window.addEventListener("pointerdown", onDown, true);
  return {
    destroy() {
      window.removeEventListener("pointerdown", onDown, true);
    },
  };
}
