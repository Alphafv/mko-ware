import { mount } from "svelte";
import "@fontsource-variable/geist-mono/wght.css";
import "./app.css";
import { paintTexture } from "./lib/textures";

const supports = (rule: string) => typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports(rule);
if (!supports("backdrop-filter: blur(1px)") && !supports("-webkit-backdrop-filter: blur(1px)")) document.documentElement.classList.add("no-blur");

const flexGap = () => {
  const box = document.createElement("div");
  box.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden;pointer-events:none";
  box.append(document.createElement("div"), document.createElement("div"));
  document.body.append(box);
  const ok = box.scrollHeight === 1;
  box.remove();
  return ok;
};
if (!supports("(inset: 0)") || typeof structuredClone !== "function" || typeof ResizeObserver !== "function" || !flexGap()) document.documentElement.classList.add("limp");
if (typeof structuredClone !== "function") {
  Object.assign(globalThis, {
    structuredClone: (value: unknown) =>
      value instanceof Date ? new Date(value.getTime()) : value === null || typeof value !== "object" ? value : JSON.parse(JSON.stringify(value)),
  });
}

try {
  const theme = localStorage.getItem("ow.theme");
  if (theme) document.documentElement.dataset.theme = theme;
  const art = localStorage.getItem("ow.art");
  if (art) document.documentElement.dataset.art = art;
  const texture = localStorage.getItem("ow.texture");
  if (texture && paintTexture(texture)) document.documentElement.dataset.texture = texture.split("-")[0];
  const vars = "__OW_DOCK__" in window ? null : localStorage.getItem("ow.theme.vars");
  if (vars) for (const [name, value] of JSON.parse(vars) as [string, string][]) document.documentElement.style.setProperty(name, value);
} catch {}

if (import.meta.env.PROD) {
  window.addEventListener("contextmenu", (event) => event.preventDefault());
  window.addEventListener(
    "keydown",
    (event) => {
      const key = event.key.toLowerCase();
      const probe = (event.metaKey || event.ctrlKey) && event.altKey && (key === "i" || key === "j" || key === "c");
      const source = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && key === "u";
      if (event.key === "F12" || probe || source) event.preventDefault();
    },
    true,
  );
}

const target = document.getElementById("app")!;

if ("__OW_DOCK__" in window) {
  import("./DockApp.svelte").then(({ default: DockApp }) => mount(DockApp, { target }));
} else {
  import("./App.svelte").then(({ default: App }) => mount(App, { target }));
}
