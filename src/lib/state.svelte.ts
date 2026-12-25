import { api, win, dock, type BackgroundInfo, type BackgroundSlot, type Client, type ConsoleEntry, type CustomTheme, type Json, type RobloxInfo, type SystemCaps, type UserInfo } from "./api";
import { combine, scripts } from "./opium";
import { homeImage, type HomeImageId } from "./home-art";
import { motion, systemReducedMotion, onSystemMotionChange } from "./motion";
import { configure as configureLanguage, connector as languageConnector, live as liveLanguage, watch as watchLanguage } from "./lsp";

export type Route = "home" | "editor" | "history" | "settings";

export type Tab = { id: string; path: string | null; name: string; content: string; saved: string };

export type HistoryItem = {
  id: string;
  at: number;
  name: string;
  code: string;
  ports: number[];
  ok: boolean;
  error: string | null;
  path?: string | null;
};

export type ConsoleLine = { id: number; kind: "output" | "info" | "warning" | "error" | "app"; text: string; at: number };

const CONSOLE_LIMIT = 2000;

export type ToastKind = "success" | "error" | "info";
export type ToastAction = { label: string; run: () => void };
export type Toast = { id: number; kind: ToastKind; title: string; body?: string; action?: ToastAction; persist: boolean };

export type ThemeId = "midnight" | "graphite" | "black" | "glass" | "light" | "custom";

export const THEMES: { id: ThemeId; label: string }[] = [
  { id: "midnight", label: "Midnight" },
  { id: "graphite", label: "Graphite" },
  { id: "black", label: "Black" },
  { id: "glass", label: "Liquid Glass" },
  { id: "light", label: "Light" },
  { id: "custom", label: "Custom" },
];

export type Background = BackgroundInfo & { name: string };

export type Settings = {
  theme: ThemeId;
  customTheme: CustomTheme | null;
  homeImage: HomeImageId | "custom";
  background: Background | null;
  texture: TextureId;
  textureBackground: Background | null;
  textureDim: boolean;
  textureMask: boolean;
  alwaysOnTop: boolean;
  reduceMotion: boolean;
  fontSize: number;
  wordWrap: boolean;
  lineNumbers: boolean;
  languageServer: boolean;
  liveGame: boolean;
  executeAll: boolean;
  autoApply: boolean;
  antiAfk: boolean;
  console: boolean;
};

export const TEXTURES = [
  { id: "none", label: "None" },
  { id: "fjord", label: "Fjord" },
  { id: "falls", label: "Falls" },
  { id: "peak", label: "Peak" },
  { id: "haze", label: "Haze" },
  { id: "mist", label: "Mist" },
  { id: "indigo", label: "Indigo" },
  { id: "ribbon", label: "Ribbon" },
  { id: "orbit", label: "Orbit" },
  { id: "tide", label: "Tide" },
  { id: "grain", label: "Grain" },
  { id: "dunes", label: "Dunes" },
] as const;
export type TextureId = (typeof TEXTURES)[number]["id"] | "custom";

export const PANES = ["appearance", "editor", "roblox", "fixes", "about"] as const;
export type SettingsPane = (typeof PANES)[number];

function storedPane(): SettingsPane {
  try {
    const saved = localStorage.getItem("ow.settings.pane");
    return PANES.find((pane) => pane === saved) ?? "appearance";
  } catch {
    return "appearance";
  }
}

export function showPane(pane: SettingsPane) {
  app.pane = pane;
  try {
    localStorage.setItem("ow.settings.pane", pane);
  } catch {}
}

const defaults: Settings = {
  theme: "midnight",
  customTheme: null,
  homeImage: "summit",
  background: null,
  texture: "none",
  textureBackground: null,
  textureDim: true,
  textureMask: true,
  alwaysOnTop: false,
  reduceMotion: false,
  fontSize: 13,
  wordWrap: false,
  lineNumbers: true,
  languageServer: true,
  liveGame: true,
  executeAll: false,
  autoApply: true,
  antiAfk: false,
  console: false,
};

const STARTER = `local Players = game:GetService("Players")
local player = Players.LocalPlayer

print("Hello, " .. player.Name .. ". Mko ware is running.")
`;

const uid = () => Math.random().toString(36).slice(2, 10);

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

class AppState {
  route = $state<Route>("home");
  user = $state<UserInfo | null>(null);
  clients = $state<Client[]>([]);
  settings = $state<Settings>({ ...defaults });
  opium = $state<Json | null>(null);
  tabs = $state<Tab[]>([]);
  activeTab = $state<string | null>(null);
  history = $state<HistoryItem[]>([]);
  toasts = $state<Toast[]>([]);
  consoleLines = $state.raw<ConsoleLine[]>([]);
  consolePort = $state(38390);
  pane = $state<SettingsPane>(storedPane());
  flags = $state<{ visitedSettings: boolean; openedScript: boolean; dismissedTutorial: boolean }>({
    visitedSettings: false,
    openedScript: false,
    dismissedTutorial: false,
  });
  palette = $state(false);
  instances = $state(false);
  linked = $state<number | null>(null);
  note = $state("");
  turns = $state(0);
  ready = $state(false);
  resolvedTheme = $state<string>("midnight");
  caps = $state<SystemCaps>({ os: "", glass: false, limp: false, arch: "" });
  robloxVersion = $state<RobloxInfo | null>(null);
  executing = $state(false);
  lastRun = $state<{ ok: boolean; at: number } | null>(null);
  fsTick = $state(0);
  revealPath = $state<string | null>(null);
  sidebar = $state(load("ow.sidebar", true));
  narrow = $state(false);
  peek = $state(false);

  get roblox() {
    return this.clients.filter((client) => client.roblox);
  }

  get attached() {
    return this.roblox.length > 0;
  }

  get active() {
    return this.tabs.find((tab) => tab.id === this.activeTab) ?? null;
  }

  get fpsUnlocked() {
    return this.opium ? this.opium.fpsCapEnabled === false : false;
  }

  get fpsCap() {
    const cap = Number(this.opium?.fpsCap);
    return Number.isFinite(cap) && cap > 0 ? cap : 60;
  }

  get steps() {
    return [
      { id: "attach", done: this.attached },
      { id: "open", done: this.flags.openedScript },
      { id: "run", done: this.history.some((item) => item.ok) },
      { id: "tune", done: this.flags.visitedSettings },
    ];
  }
}

export const app = new AppState();

let toastId = 0;

export function toast(kind: ToastKind, title: string, body?: string, ms = 3600, action?: ToastAction) {
  const id = ++toastId;
  const persist = kind === "error" || !!action || ms <= 0;
  app.toasts = [...app.toasts.slice(-3), { id, kind, title, body, action, persist }];
  if (!persist) setTimeout(() => dismissToast(id), ms);
}

export function dismissToast(id: number) {
  app.toasts = app.toasts.filter((item) => item.id !== id);
}

export function navigate(route: Route) {
  app.route = route;
  app.instances = false;
  if (route === "settings" && !app.flags.visitedSettings) {
    app.flags.visitedSettings = true;
    store("ow.flags", app.flags);
  }
}

function applyMotion() {
  motion.reduced = app.settings.reduceMotion || systemReducedMotion() || document.documentElement.classList.contains("limp");
  document.documentElement.classList.toggle("reduce-motion", app.settings.reduceMotion);
}

onSystemMotionChange(applyMotion);

const darkQuery = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

function resolveTheme(theme: ThemeId, custom: CustomTheme | null) {
  if (theme === "custom") return custom?.light ? "light" : "midnight";
  if (theme === "glass" && !app.caps.glass) return "midnight";
  return THEMES.some((item) => item.id === theme) ? theme : "midnight";
}

function storedVars(): [string, string][] {
  try {
    return JSON.parse(localStorage.getItem("ow.theme.vars") ?? "[]");
  } catch {
    return [];
  }
}

let dressed = storedVars();

function applyTheme() {
  const custom = app.settings.theme === "custom" ? app.settings.customTheme : null;
  const resolved = resolveTheme(app.settings.theme, custom);
  const vars = custom?.vars ?? [];
  const art = app.settings.theme === "midnight" && homeImage(app.settings.homeImage).tint ? app.settings.homeImage : "";
  const root = document.documentElement;
  if (root.dataset.theme !== resolved || (root.dataset.art ?? "") !== art || JSON.stringify(vars) !== JSON.stringify(dressed)) {
    root.classList.add("theme-swap");
    root.dataset.theme = resolved;
    if (art) root.dataset.art = art;
    else delete root.dataset.art;
    for (const [name] of dressed) root.style.removeProperty(name);
    for (const [name, value] of vars) root.style.setProperty(name, value);
    dressed = vars;
    void root.offsetHeight;
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-swap")));
  }
  try {
    localStorage.setItem("ow.theme", resolved);
    if (art) localStorage.setItem("ow.art", art);
    else localStorage.removeItem("ow.art");
    if (vars.length) localStorage.setItem("ow.theme.vars", JSON.stringify(vars));
    else localStorage.removeItem("ow.theme.vars");
  } catch {}
  app.resolvedTheme = resolved;
  win.appearance(resolved === "light" ? "light" : "dark").catch(() => {});
  dock.glass(resolved === "glass");
}

const THEME_LIMIT = 64 * 1024;

export async function loadTheme(file: File) {
  try {
    if (file.size > THEME_LIMIT) throw new Error("The file is too large to be a theme");
    const theme = await api.parseTheme(await file.text());
    await setSetting("customTheme", theme);
    await setSetting("theme", "custom");
  } catch (error) {
    toast("error", "Theme not loaded", (error instanceof Error && error.message) || "The file could not be read");
  }
}

export async function copyThemeFormat() {
  try {
    await api.copyThemeFormat();
    toast("success", "Theme format copied", "Paste it into a .json file and change the colors", 2600);
  } catch {
    toast("error", "Could not copy", "The clipboard was not available");
  }
}

export function toggleSidebar() {
  if (app.narrow) {
    app.peek = !app.peek;
    return;
  }
  app.sidebar = !app.sidebar;
  store("ow.sidebar", app.sidebar);
}

export function cycleTab(direction: 1 | -1) {
  if (app.tabs.length < 2) return;
  const index = app.tabs.findIndex((tab) => tab.id === app.activeTab);
  const next = (index + direction + app.tabs.length) % app.tabs.length;
  app.activeTab = app.tabs[next].id;
  persistTabs();
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  app.settings[key] = value;
  api.saveAppSettings({ [key]: value }).catch(() => {});
  if (key === "alwaysOnTop") win.alwaysOnTop(Boolean(value)).catch(() => {});
  if (key === "reduceMotion") applyMotion();
  if (key === "theme" || key === "customTheme" || key === "homeImage") applyTheme();
  if (key === "languageServer") {
    configureLanguage(Boolean(value));
    if (!value) app.linked = null;
  }
  if (key === "liveGame") {
    liveLanguage(Boolean(value));
    if (value) linkGame(false);
    else app.linked = null;
  }
  if (key === "antiAfk" && app.attached) await silent(scripts.antiAfk(Boolean(value)));
  if (key === "console") {
    if (!app.attached) return;
    if (value) {
      pushConsole("app", "Listening for Roblox output");
      await silent(scripts.console(true, app.consolePort));
    } else {
      await silent(scripts.console(false, app.consolePort));
    }
  }
}

export function setBackground(slot: BackgroundSlot, image: Background | null) {
  if (slot === "home") {
    const homeImage = image ? "custom" : app.settings.homeImage === "custom" ? "summit" : app.settings.homeImage;
    app.settings.background = image;
    app.settings.homeImage = homeImage;
    api.saveAppSettings({ background: image, homeImage }).catch(() => {});
    applyTheme();
  } else {
    const texture = image ? "custom" : app.settings.texture === "custom" ? "none" : app.settings.texture;
    app.settings.textureBackground = image;
    app.settings.texture = texture;
    api.saveAppSettings({ textureBackground: image, texture }).catch(() => {});
  }
}

let consoleId = 0;

export function pushConsole(kind: ConsoleLine["kind"], text: string, at = Date.now()) {
  appendConsole([{ id: ++consoleId, kind, text, at }]);
}

export function clearConsole() {
  app.consoleLines = [];
}

function appendConsole(lines: ConsoleLine[]) {
  if (!lines.length) return;
  const next = app.consoleLines.concat(lines);
  app.consoleLines = next.length > CONSOLE_LIMIT ? next.slice(next.length - CONSOLE_LIMIT) : next;
}

function receiveConsole(entries: ConsoleEntry[]) {
  let batch: ConsoleLine[] = [];
  for (const entry of entries) {
    if (entry.kind === "clear") {
      app.consoleLines = [];
      batch = [];
      continue;
    }
    const at = entry.time > 0 ? Math.round(entry.time * 1000) : Date.now();
    batch.push({ id: ++consoleId, kind: entry.kind, text: entry.text, at });
  }
  appendConsole(batch);
}

export async function setOpium(patch: Json) {
  if (!app.opium) return;
  app.opium = { ...app.opium, ...patch };
  try {
    app.opium = await api.saveOpiumSettings(patch);
  } catch (error) {
    toast("error", "Could not save Mko ware settings", (error as Error).message);
  }
  if (("fpsCapEnabled" in patch || "fpsCap" in patch) && app.attached) {
    await silent(scripts.fps(app.fpsUnlocked, app.fpsCap));
  }
}

async function silent(code: string) {
  try {
    await api.execute(code, { all: true });
    return true;
  } catch {
    return false;
  }
}

export function executorSnapshot() {
  return combine([
    app.opium ? scripts.fps(app.fpsUnlocked, app.fpsCap) : "",
    app.settings.antiAfk ? scripts.antiAfk(true) : "",
    app.settings.console ? scripts.console(true, app.consolePort) : "",
  ]);
}

export async function applyExecutorSettings(port?: number) {
  const code = executorSnapshot();
  if (!code) return false;
  try {
    await api.execute(code, port ? { port } : { all: true });
    return true;
  } catch {
    return false;
  }
}

export async function run(code: string, name: string, opts: { port?: number; path?: string | null } = {}) {
  if (!code.trim()) {
    toast("info", "Nothing to run", "This script is empty.");
    return false;
  }
  app.executing = true;
  const item: HistoryItem = { id: uid(), at: Date.now(), name, code, ports: [], ok: false, error: null, path: opts.path ?? null };
  try {
    const results = await api.execute(code, opts.port ? { port: opts.port } : { all: app.settings.executeAll });
    const delivered = results.filter((r) => r.ok);
    item.ports = delivered.map((r) => r.port);
    item.ok = delivered.length > 0;
    item.error = item.ok ? null : results.map((r) => r.error).filter(Boolean).join(", ") || "Delivery failed";
    if (item.ok) {
      const where = item.ports.length === 1 ? `port ${item.ports[0]}` : `${item.ports.length} clients`;
      toast("success", `Executed ${name}`, `Sent to ${where}`, 2400);
      pushConsole("app", `Executed ${name} on ${where}`);
    } else {
      toast("error", `Could not run ${name}`, "Make sure Roblox is open with Opiumware, then try again.");
      pushConsole("app", `Could not execute ${name}: ${item.error}`);
    }
  } catch (error) {
    item.error = (error as Error).message;
    if (/no ports found/i.test(item.error ?? "")) noPorts();
    else toast("error", `Could not run ${name}`, "Make sure Roblox is open with Opiumware, then try again.");
    pushConsole("app", `Could not execute ${name}: ${item.error}`);
  } finally {
    app.executing = false;
  }
  app.lastRun = { ok: item.ok, at: Date.now() };
  app.history = [item, ...app.history].slice(0, 150);
  store("ow.history", app.history);
  return item.ok;
}

let lastNoPorts = 0;

function noPorts() {
  toast("error", "No ports found", "If this keeps happening, run Fix No Ports Found.", 0, {
    label: "Open fix",
    run: () => {
      showPane("fixes");
      navigate("settings");
    },
  });
  if (Date.now() - lastNoPorts < 60000) return;
  lastNoPorts = Date.now();
  api.notify("No ports found", "If this keeps happening, open Settings and run Fix No Ports Found.").catch(() => {});
}

export type FixId = "no-ports" | "update-roblox" | "launch";
export type FixState = { status: "idle" | "running" | "done" | "failed"; step: string | null; last: string | null };

export const FIXES: { id: FixId; title: string; blurb: string; confirm: string; action: string; done: string; steps: { id: string; label: string }[] }[] = [
  {
    id: "no-ports",
    title: "Fix No Ports Found",
    blurb: "Reinstalls the newest Roblox when no port is found.",
    confirm: "Roblox will quit.",
    action: "Quit and fix",
    done: "Roblox reinstalled. Open it with Opiumware.",
    steps: [
      { id: "quit", label: "Quit Roblox" },
      { id: "cleanup", label: "Run Opiumware cleanup" },
      { id: "caches", label: "Clear Roblox caches" },
      { id: "download", label: "Download Roblox" },
      { id: "verify", label: "Verify signature" },
      { id: "install", label: "Finish the installer" },
    ],
  },
  {
    id: "update-roblox",
    title: "Update Roblox",
    blurb: "Installs the newest Roblox version from Roblox.",
    confirm: "Roblox will quit.",
    action: "Update Roblox",
    done: "The newest Roblox version is installed. Open it with Opiumware.",
    steps: [
      { id: "quit", label: "Quit Roblox" },
      { id: "download", label: "Download the newest Roblox" },
      { id: "verify", label: "Verify the signature" },
      { id: "install", label: "Finish the installer" },
    ],
  },
  {
    id: "launch",
    title: "Fix Opiumware Won't Launch",
    blurb: "Adds mic access and re-signs both apps.",
    confirm: "macOS will ask for your password.",
    action: "Continue",
    done: "Apps re-signed. Open Opiumware again.",
    steps: [
      { id: "auth", label: "Enter your password" },
      { id: "roblox", label: "Update Roblox" },
      { id: "opiumware", label: "Update Opiumware" },
      { id: "sign", label: "Re-sign both apps" },
    ],
  },
];

export const fixes = $state<Record<FixId, FixState>>({
  "no-ports": { status: "idle", step: null, last: null },
  "update-roblox": { status: "idle", step: null, last: null },
  launch: { status: "idle", step: null, last: null },
});

export const fixBusy = () => Object.values(fixes).some((state) => state.status === "running");

function cancelled(text: string | null) {
  return !!text && /-128|cancel/i.test(text);
}

export async function runFix(id: FixId) {
  if (fixBusy()) return;
  const state = fixes[id];
  const meta = FIXES.find((fix) => fix.id === id)!;
  state.status = "running";
  state.step = null;
  state.last = null;
  const off = await api.onQuickFix((event) => {
    if (event.id !== id) return;
    if (event.line.startsWith("step:")) state.step = event.line.slice(5);
    else state.last = event.line;
  });
  try {
    const result = await api.quickFix(id);
    if (result.last) state.last = result.last;
    if (result.ok) {
      state.status = "done";
      state.step = null;
      toast("success", meta.title.replace(/^Fix /, "Fixed "), meta.done);
    } else if (cancelled(result.last)) {
      state.status = "idle";
      state.step = null;
      state.last = null;
    } else {
      state.status = "failed";
      toast("error", "Fix stopped", result.last ?? "Something went wrong. Try again.");
    }
  } catch (error) {
    state.status = "failed";
    state.last = (error as Error).message;
    toast("error", "Fix could not start", state.last);
  } finally {
    off();
  }
}

export function resetFix(id: FixId) {
  fixes[id] = { status: "idle", step: null, last: null };
}

export async function refreshRoblox() {
  app.robloxVersion = await api.robloxInfo().catch(() => ({ installed: null, latest: null, upToDate: false }));
}

export function clearHistory() {
  const previous = app.history;
  if (!previous.length) return;
  app.history = [];
  store("ow.history", app.history);
  toast("info", previous.length === 1 ? "Cleared 1 run" : `Cleared ${previous.length} runs`, undefined, 0, {
    label: "Undo",
    run: () => {
      app.history = [...previous, ...app.history].slice(0, 150);
      store("ow.history", app.history);
    },
  });
}

function persistTabs() {
  store("ow.tabs", { tabs: app.tabs, active: app.activeTab });
}

export function newTab(content = "", name?: string) {
  const taken = new Set(app.tabs.map((tab) => tab.name));
  let fresh = "untitled.lua";
  for (let n = 2; taken.has(fresh); n++) fresh = `untitled-${n}.lua`;
  const tab: Tab = { id: uid(), path: null, name: name ?? fresh, content, saved: "" };
  app.tabs = [...app.tabs, tab];
  app.activeTab = tab.id;
  app.flags.openedScript = true;
  store("ow.flags", app.flags);
  persistTabs();
  return tab;
}

export async function openFile(path: string, name: string) {
  const existing = app.tabs.find((tab) => tab.path === path);
  if (existing) {
    app.activeTab = existing.id;
    persistTabs();
    return existing;
  }
  try {
    const content = await api.readFile(path);
    const tab: Tab = { id: uid(), path, name, content, saved: content };
    app.tabs = [...app.tabs, tab];
    app.activeTab = tab.id;
    app.flags.openedScript = true;
    store("ow.flags", app.flags);
    persistTabs();
    return tab;
  } catch (error) {
    toast("error", `Could not open ${name}`, (error as Error).message);
    return null;
  }
}

export function closeTab(id: string) {
  const index = app.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return;
  const next = app.tabs.filter((tab) => tab.id !== id);
  if (app.activeTab === id) app.activeTab = next[Math.min(index, next.length - 1)]?.id ?? null;
  app.tabs = next;
  persistTabs();
}

let persistTimer = 0;

export function updateTab(id: string, content: string) {
  const tab = app.tabs.find((item) => item.id === id);
  if (!tab) return;
  tab.content = content;
  clearTimeout(persistTimer);
  persistTimer = window.setTimeout(persistTabs, 400);
}

export async function saveTab(id: string) {
  const tab = app.tabs.find((item) => item.id === id);
  if (!tab) return;
  try {
    if (tab.path === null) {
      const roots = await api.roots();
      const scriptsRoot = roots.find((root) => root.id === "scripts");
      if (!scriptsRoot) throw new Error("The Opiumware folder was not found");
      tab.path = await api.createFile(scriptsRoot.path, tab.name, tab.content);
      tab.name = tab.path.split("/").pop() ?? tab.name;
    } else {
      await api.writeFile(tab.path, tab.content);
    }
    tab.saved = tab.content;
    persistTabs();
    toast("success", `Saved ${tab.name}`, undefined, 1800);
  } catch (error) {
    toast("error", `Could not save ${tab.name}`, (error as Error).message);
  }
}

export async function renameTab(id: string, name: string) {
  const tab = app.tabs.find((item) => item.id === id);
  if (!tab) return;
  const typed = name.trim();
  const dot = tab.name.lastIndexOf(".");
  const next = typed && !/\.[A-Za-z0-9]+$/.test(typed) && dot > 0 ? typed + tab.name.slice(dot) : typed;
  if (!next || next === tab.name) return;
  if (/[\/:]/.test(next)) {
    toast("error", "Could not rename", "A name cannot contain a slash or a colon.");
    return;
  }
  try {
    if (tab.path) {
      retargetTabs(tab.path, await api.renamePath(tab.path, next));
    } else {
      tab.name = next;
      persistTabs();
    }
  } catch (error) {
    toast("error", "Could not rename", (error as Error).message);
  }
}

export function retargetTabs(from: string, to: string) {
  for (const tab of app.tabs) {
    if (tab.path && (tab.path === from || tab.path.startsWith(from + "/"))) {
      tab.path = to + tab.path.slice(from.length);
      tab.name = tab.path.split("/").pop() ?? tab.name;
    }
  }
  persistTabs();
}

export function dropTabsUnder(path: string) {
  for (const tab of [...app.tabs]) {
    if (tab.path && (tab.path === path || tab.path.startsWith(path + "/"))) closeTab(tab.id);
  }
}

export function dismissTutorial() {
  app.flags.dismissedTutorial = true;
  store("ow.flags", app.flags);
}

const LINK_WAIT = 12000;
const NOTE_TIME = 3200;

let linkTimer = 0;
let noteTimer = 0;

function note(text: string, turn = false) {
  clearTimeout(noteTimer);
  app.note = text;
  if (turn) app.turns++;
  noteTimer = window.setTimeout(() => (app.note = ""), NOTE_TIME);
}

export function report(kind: ToastKind, title: string, body: string, turn = false) {
  if (app.route === "editor" && app.active) note(title, turn);
  else toast(kind, title, body);
}

async function linkGame(fresh: boolean) {
  const client = app.roblox[0];
  if (!client || !app.settings.liveGame || !app.settings.languageServer) return;
  const code = await languageConnector(fresh);
  if (!code) return;
  api.execute(code, { port: client.port }).catch(() => {});
  clearTimeout(linkTimer);
  linkTimer = window.setTimeout(() => (app.linked = null), LINK_WAIT);
}

const linkedPorts = new Set<number>();

function gameLinked() {
  const port = app.roblox[0]?.port;
  if (!port) return;
  clearTimeout(linkTimer);
  app.linked = port;
  if (linkedPorts.has(port)) return;
  linkedPorts.add(port);
  if (app.route === "editor" && app.active) note("Game linked", true);
  pushConsole("app", "Language server linked to the game");
}

const RELINK_GAP = 30000;

let relinked = 0;

function gameLost() {
  app.linked = null;
  const now = Date.now();
  if (now - relinked < RELINK_GAP) return;
  relinked = now;
  setTimeout(() => linkGame(false), 2000);
}

let lastPorts = new Set<number>();

function receiveClients(list: Client[]) {
  const roblox = list.filter((client) => client.roblox);
  const fresh = roblox.filter((client) => !lastPorts.has(client.port));
  const gone = [...lastPorts].filter((port) => !roblox.some((client) => client.port === port));
  app.clients = list;
  if (app.ready) {
    for (const client of fresh) {
      report("success", "Roblox attached", `Opiumware is listening on port ${client.port}`, true);
      setTimeout(() => linkGame(true), 1500);
      if (app.settings.autoApply) {
        setTimeout(() => applyExecutorSettings(client.port), 1200);
      } else if (app.settings.console) {
        const port = client.port;
        setTimeout(() => {
          if (app.settings.console) api.execute(scripts.console(true, app.consolePort), { port }).catch(() => {});
        }, 1200);
      }
    }
    if (gone.length && !roblox.length) report("info", "Roblox closed", "Waiting for Opiumware to attach again");
  }
  for (const port of gone) linkedPorts.delete(port);
  if (app.linked !== null && gone.includes(app.linked)) app.linked = null;
  lastPorts = new Set(roblox.map((client) => client.port));
}

export async function init() {
  const saved = load<{ tabs: Tab[]; active: string | null }>("ow.tabs", { tabs: [], active: null });
  app.tabs = saved.tabs ?? [];
  app.activeTab = saved.active ?? app.tabs[0]?.id ?? null;
  app.history = load<HistoryItem[]>("ow.history", []);
  app.flags = { ...app.flags, ...load("ow.flags", {}) };

  app.caps = await api.caps().catch(() => ({ os: "", glass: false, limp: false, arch: "" }));
  if (app.caps.limp) document.documentElement.classList.add("limp");
  const [user, settings, opium, clients, consolePort] = await Promise.all([
    api.userInfo().catch(() => null),
    api.appSettings().catch(() => ({})),
    api.opiumSettings().catch(() => null),
    api.clients().catch(() => [] as Client[]),
    api.consolePort().catch(() => 38390),
  ]);
  app.consolePort = consolePort;
  app.user = user;
  app.settings = { ...defaults, ...(settings as Partial<Settings>) };
  if ((app.settings.theme as string) === "system") {
    app.settings.theme = darkQuery?.matches === false ? "light" : "midnight";
    api.saveAppSettings({ theme: app.settings.theme }).catch(() => {});
  }
  configureLanguage(app.settings.languageServer);
  liveLanguage(app.settings.liveGame);
  watchLanguage(() => linkGame(false), gameLinked, gameLost);
  app.opium = opium;
  applyMotion();
  applyTheme();
  receiveClients(clients);
  if (app.settings.alwaysOnTop) win.alwaysOnTop(true).catch(() => {});

  await api.onClients(receiveClients);
  await api.onConsole(receiveConsole);
  await api.onFsChanged(() => {
    app.fsTick++;
  });

  if (!app.tabs.length) {
    app.tabs = [{ id: uid(), path: null, name: "welcome.lua", content: STARTER, saved: STARTER }];
    app.activeTab = app.tabs[0].id;
  }

  app.ready = true;
  if (app.settings.console && app.attached) silent(scripts.console(true, app.consolePort));
  await win.show().catch(() => {});
  win.focus().catch(() => {});
}
