<script lang="ts">
  import { onMount } from "svelte";
  import { paintFrame } from "thinking-orbs/engine";
  import { TUNED, MORPH_SECONDS, loadingFrame, successFrame, planMorph, morphFrame, type Morph } from "../lib/orb";

  let {
    mode = "loading",
    size = 120,
    speed = 1,
    dark = true,
    reduced = false,
    label = "",
  }: { mode?: "loading" | "success"; size?: number; speed?: number; dark?: boolean; reduced?: boolean; label?: string } = $props();

  const EASE_RATE = 4.5;
  const REST = 0.004;

  let canvas: HTMLCanvasElement;
  let paint: (() => void) | null = null;
  let clock = 0.6;
  let rate = 0;
  let raf = 0;
  let last = 0;
  let morph: Morph | null = null;
  let progress = 0;
  let sealed = false;
  let age = 0;

  function frame() {
    if (sealed) return successFrame(age);
    if (morph) return morphFrame(morph, progress);
    return loadingFrame(clock);
  }

  function tick(now: number) {
    const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
    last = now;
    const success = mode === "success";
    if (success && !sealed && !morph) {
      morph = planMorph(clock);
      progress = 0;
    }
    if (morph) {
      progress += dt / MORPH_SECONDS;
      if (progress >= 1) {
        morph = null;
        sealed = true;
        age = 0;
      }
    } else if (sealed) {
      age += dt;
    } else {
      const goal = document.hidden ? 0 : speed;
      rate += (goal - rate) * Math.min(1, dt * EASE_RATE);
      clock += dt * rate;
      if (goal === 0 && rate < REST) {
        rate = 0;
        raf = 0;
        paint?.();
        return;
      }
    }
    paint?.();
    raf = document.hidden ? 0 : requestAnimationFrame(tick);
  }

  function wake() {
    if (raf || reduced || document.hidden || (mode === "loading" && speed <= 0)) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  $effect(() => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const pixels = Math.round(size * ratio);
    if (canvas.width !== pixels) {
      canvas.width = pixels;
      canvas.height = pixels;
    }
    const scale = pixels / TUNED;
    const ink = dark;
    paint = () => {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, TUNED, TUNED);
      paintFrame(ctx, frame(), ink);
    };
    paint();
  });

  $effect(() => {
    speed;
    if (mode === "loading" && sealed) {
      sealed = false;
      morph = null;
    }
    if (reduced) {
      sealed = mode === "success";
      morph = null;
      age = 1;
      paint?.();
      return;
    }
    wake();
  });

  onMount(() => {
    document.addEventListener("visibilitychange", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      cancelAnimationFrame(raf);
      raf = 0;
    };
  });
</script>

<span class="orb" role="img" aria-label={label} style:width="{size}px" style:height="{size}px">
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
</span>

<style>
  .orb {
    display: block;
  }

  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
