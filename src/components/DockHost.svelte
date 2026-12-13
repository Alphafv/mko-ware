<script lang="ts">
  import { onMount } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion, Tween } from "svelte/motion";
  import { listen, emit } from "@tauri-apps/api/event";
  import { app, navigate } from "../lib/state.svelte";
  import { dock, inTauri } from "../lib/api";
  import { motion } from "../lib/motion";
  import Dock, { type DockCommand, type DockModel } from "./Dock.svelte";

  const WIDTH = 251;
  const HEIGHT = 48;
  const GAP = 10;
  const RADIUS = 16;

  let frame = $state({ x: 0, y: 0, visible: false });
  let tick = $state(0);
  let sent = "";
  let observer: ResizeObserver | undefined;
  const positionY = new Tween(0, { duration: 200, easing: cubicOut });

  const model = $derived<DockModel>({ route: app.route });
  const home = $derived(app.route === "home");
  const wanted = $derived(app.ready && !app.palette && !app.instances);
  const native = $derived(inTauri && app.resolvedTheme === "glass");

  function anchor(): HTMLElement | null {
    return document.querySelector<HTMLElement>("main.stage");
  }

  function hide() {
    if (frame.visible) frame = { ...frame, visible: false };
  }

  function place() {
    const el = anchor();
    if (!el || !wanted) return hide();
    const box = el.getBoundingClientRect();
    if (box.width < WIDTH + 16 || box.height < HEIGHT + GAP * 2) return hide();
    const x = Math.round(box.left + (box.width - WIDTH) / 2);
    const inset = parseFloat(getComputedStyle(el).getPropertyValue(home ? "--home-dock-inset" : "--dock-inset"));
    const y = Math.round(box.top + inset);
    if (motion.reduced || !frame.visible) positionY.set(y, { duration: 0 });
    else if (y !== frame.y) positionY.set(y);
    if (frame.visible && frame.x === x && frame.y === y) return;
    frame = { x, y, visible: true };
  }

  function push() {
    if (!native) return;
    const payload = { model: $state.snapshot(model), theme: document.documentElement.dataset.theme ?? "midnight", reduced: motion.reduced };
    const text = JSON.stringify(payload);
    if (text === sent) return;
    sent = text;
    emit("dock:state", payload).catch(() => {});
  }

  function handle(command: DockCommand) {
    if (command.type === "navigate") navigate(command.route);
    else if (command.type === "search") app.palette = true;
  }

  function send() {
    const { x, visible } = frame;
    if (native) dock.frame(x, positionY.current, WIDTH, HEIGHT, RADIUS, visible);
  }

  $effect(() => {
    wanted;
    tick;
    home;
    app.settings.reduceMotion;
    prefersReducedMotion.current;
    const id = requestAnimationFrame(place);
    return () => cancelAnimationFrame(id);
  });

  $effect(() => {
    frame;
    native;
    send();
  });

  $effect(() => {
    model;
    push();
  });

  $effect(() => {
    app.settings.theme;
    app.settings.reduceMotion;
    requestAnimationFrame(push);
  });

  $effect(() => {
    app.route;
    requestAnimationFrame(() => {
      if (!observer) return;
      observer.disconnect();
      const stage = document.querySelector("main.stage");
      if (stage) observer.observe(stage);
      tick += 1;
    });
  });

  onMount(() => {
    observer = new ResizeObserver(() => (tick += 1));
    const resize = () => (tick += 1);
    window.addEventListener("resize", resize);
    const offs: Promise<() => void>[] = [];
    if (inTauri) {
      offs.push(listen<DockCommand>("dock:command", (event) => handle(event.payload)));
      offs.push(
        listen("dock:ready", () => {
          sent = "";
          push();
          send();
        }),
      );
    }
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      offs.forEach((off) => off.then((fn) => fn()).catch(() => {}));
      if (native) dock.frame(0, 0, WIDTH, HEIGHT, RADIUS, false);
    };
  });
</script>

{#if !native && frame.visible}
  <div class="host" data-theme={home ? "midnight" : undefined} style:left="{frame.x}px" style:top="{positionY.current}px" style:width="{WIDTH}px" style:height="{HEIGHT}px">
    <Dock {model} reduced={motion.reduced} oncommand={handle} />
  </div>
{/if}

<style>
  .host {
    position: fixed;
    z-index: 40;
    animation: rise-in 0.28s var(--ease);
  }
</style>
