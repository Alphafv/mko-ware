import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, Effect, EffectState } from "@tauri-apps/api/window";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type CustomTheme = { name: string; light: boolean; vars: [string, string][] };
export type Client = { port: number; pid: number | null; command: string | null; roblox: boolean };
export type SendResult = { port: number; ok: boolean; bytes: number; error: string | null };
export type Root = { id: string; name: string; path: string; scriptsOnly: boolean; exists: boolean };
export type Entry = { name: string; path: string; dir: boolean; size: number; modified: number };
export type UserInfo = { username: string; fullName: string | null };
export type SystemCaps = { os: string; glass: boolean; limp: boolean; arch: string };
export type RobloxInfo = { installed: string | null; latest: string | null; upToDate: boolean };
export type FixResult = { ok: boolean; code: number; last: string | null };
export type FixLine = { id: string; line: string };
export type Headshot = { id: number; url: string };
export type Json = Record<string, unknown>;
export type BackgroundSlot = "home" | "texture";
export type BackgroundKind = "gif" | "png" | "jpeg" | "webp";
export type BackgroundInfo = { kind: BackgroundKind; size: number };
export type Added = { path: string; fresh: boolean };
export type ConsoleKind = "output" | "info" | "warning" | "error" | "clear";
export type ConsoleEntry = { kind: ConsoleKind; text: string; time: number };

type Listener<T> = (value: T) => void;

const mock = (() => {
  const base = "/Users/you/Opiumware";
  const now = Date.now();
  const files = new Map<string, { dir: boolean; content: string; modified: number }>();
  const put = (path: string, dir: boolean, content = "", age = 0) =>
    files.set(path, { dir, content, modified: now - age * 60000 });
  put(base, true);
  put(`${base}/autoexec`, true);
  put(`${base}/workspace`, true);
  put(`${base}/autoexec/anti-afk.lua`, false, 'local Players = game:GetService("Players")\nfor _, connection in getconnections(Players.LocalPlayer.Idled) do\n\tconnection:Disable()\nend\n', 90);
  put(`${base}/Untitled.lua`, false, 'print("Hello from Mko ware")\n', 3);
  put(`${base}/farm.lua`, false, 'local RunService = game:GetService("RunService")\n\nRunService.Heartbeat:Connect(function(dt)\n\tprint(dt)\nend)\n', 40);
  put(`${base}/teleport.lua`, false, 'queue_on_teleport([[print("rejoined")]])\n', 400);
  put(`${base}/workspace/Hub`, true, "", 800);
  put(`${base}/workspace/Hub/config.json`, false, "{}", 800);
  put(`${base}/workspace/Saves`, true, "", 1200);
  put(`${base}/workspace/notes.txt`, false, "todo", 20);
  let clients: Client[] = [];
  let app: Json = {};
  const backgrounds = new Map<BackgroundSlot, ArrayBuffer>();
  const backgroundCache = () => typeof caches === "undefined" ? undefined : caches.open("ow-preview-images").catch(() => undefined);
  const backgroundKey = (slot: BackgroundSlot) => `/__preview_image/${slot}`;
  let opium: Json = { fpsCap: 60, fpsCapEnabled: true, raknet: false, redirectErrors: false, streamproof: false };
  try {
    app = JSON.parse(localStorage.getItem("mock-app-settings") || "{}");
  } catch {}
  const clientListeners = new Set<Listener<Client[]>>();
  const fixListeners = new Set<Listener<FixLine>>();
  const fsListeners = new Set<Listener<void>>();
  const consoleListeners = new Set<Listener<ConsoleEntry[]>>();
  const emitConsole = (entries: Omit<ConsoleEntry, "time">[], delay: number) =>
    setTimeout(() => {
      const time = Date.now() / 1000;
      consoleListeners.forEach((fn) => fn(entries.map((entry) => ({ ...entry, time }))));
    }, delay);
  const sampleConsole = () => {
    emitConsole([{ kind: "info", text: "Console connected" }], 320);
    emitConsole(
      [
        { kind: "output", text: "Hello, you. Mko ware is running." },
        { kind: "output", text: "Loaded 14 modules in 0.21s" },
      ],
      900,
    );
    emitConsole([{ kind: "warning", text: "Infinite yield possible on 'ReplicatedStorage:WaitForChild(\"Remotes\")'" }], 1700);
    emitConsole(
      [{ kind: "error", text: "Players.you.PlayerScripts.Main:42: attempt to index nil with 'Character'" }],
      2400,
    );
  };
  setTimeout(() => {
    clients = [{ port: 8391, pid: 48213, command: "RobloxPlayer", roblox: true }];
    clientListeners.forEach((fn) => fn(clients));
  }, 2600);
  const children = (dir: string) =>
    [...files.entries()]
      .filter(([path]) => path !== dir && path.startsWith(dir + "/") && !path.slice(dir.length + 1).includes("/"))
      .map(([path, f]) => ({ name: path.split("/").pop()!, path, dir: f.dir, size: f.content.length, modified: f.modified }))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const touch = () => fsListeners.forEach((fn) => fn());
  const uniquePath = (dir: string, name: string) => {
    let candidate = `${dir}/${name}`;
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    for (let n = 2; files.has(candidate); n++) candidate = `${dir}/${stem} ${n}${ext}`;
    return candidate;
  };
  const mockApi = {
    clients: async () => clients,
    execute: async (code: string, opts: { port?: number; all?: boolean }): Promise<SendResult[]> => {
      await new Promise((r) => setTimeout(r, 180));
      if (!clients.length && !opts.port) {
        throw "No ports found. Nothing is listening on ports 8390 to 8420.";
      }
      if (code.includes("__OW_CONSOLE") && code.includes("Console connected")) sampleConsole();
      return (opts.port ? [opts.port] : clients.map((c) => c.port)).map((port) => ({ port, ok: true, bytes: 120, error: null }));
    },
    userInfo: async (): Promise<UserInfo> => ({ username: "you", fullName: null }),
    caps: async (): Promise<SystemCaps> => ({ os: "web", glass: false, limp: false, arch: "aarch64" }),
    robloxInfo: async (): Promise<RobloxInfo> => ({ installed: "0.748.0.7481526", latest: "0.751.0.7511605", upToDate: false }),
    quickFix: async (id: string): Promise<FixResult> => {
      const steps = id === "launch" ? ["auth", "roblox", "opiumware", "sign"] : id === "update-roblox" ? ["quit", "download", "verify", "install"] : ["quit", "cleanup", "caches", "download", "verify", "install"];
      for (const step of steps) {
        fixListeners.forEach((fn) => fn({ id, line: `step:${step}` }));
        await new Promise((r) => setTimeout(r, step === "install" ? 2600 : 1100));
      }
      fixListeners.forEach((fn) => fn({ id, line: "Roblox installed" }));
      return { ok: true, code: 0, last: "Roblox installed" };
    },
    onQuickFix: (fn: Listener<FixLine>) => {
      fixListeners.add(fn);
      return () => fixListeners.delete(fn);
    },
    launchInstance: async (_accounts: string[]): Promise<boolean> => {
      await new Promise((r) => setTimeout(r, 600));
      return false;
    },
    roots: async (): Promise<Root[]> => [
      { id: "autoexec", name: "Auto-Execute", path: `${base}/autoexec`, scriptsOnly: false, exists: true },
      { id: "scripts", name: "Scripts", path: base, scriptsOnly: true, exists: true },
      { id: "workspace", name: "Workspace", path: `${base}/workspace`, scriptsOnly: false, exists: true },
    ],
    listDir: async (path: string, scriptsOnly: boolean) =>
      children(path).filter((e) => !scriptsOnly || (!e.dir && /\.(lua|luau|txt|iy)$/i.test(e.name))),
    readFile: async (path: string) => files.get(path)?.content ?? "",
    writeFile: async (path: string, content: string) => {
      files.set(path, { dir: false, content, modified: Date.now() });
      touch();
    },
    createFile: async (dir: string, name: string, content: string) => {
      const path = uniquePath(dir, name);
      files.set(path, { dir: false, content, modified: Date.now() });
      touch();
      return path;
    },
    createFolder: async (dir: string, name: string) => {
      const path = uniquePath(dir, name);
      files.set(path, { dir: true, content: "", modified: Date.now() });
      touch();
      return path;
    },
    renamePath: async (path: string, name: string) => {
      const dir = path.slice(0, path.lastIndexOf("/"));
      const next = `${dir}/${name}`;
      if (files.has(next)) throw "Something with that name already exists";
      for (const [key, value] of [...files.entries()]) {
        if (key === path || key.startsWith(path + "/")) {
          files.delete(key);
          files.set(next + key.slice(path.length), value);
        }
      }
      touch();
      return next;
    },
    movePath: async (path: string, dir: string) => {
      if (dir === path || dir.startsWith(path + "/")) throw "A folder cannot go inside itself";
      if (path.slice(0, path.lastIndexOf("/")) === dir) return path;
      const next = uniquePath(dir, path.split("/").pop() ?? "");
      for (const [key, value] of [...files.entries()]) {
        if (key === path || key.startsWith(path + "/")) {
          files.delete(key);
          files.set(next + key.slice(path.length), value);
        }
      }
      touch();
      return next;
    },
    addAutoexec: async (name: string, content: string): Promise<Added> => {
      const file = /\.[^.]+$/.test(name) ? name : `${name}.lua`;
      const same = `${base}/autoexec/${file}`;
      if (files.get(same)?.content === content) return { path: same, fresh: false };
      const path = uniquePath(`${base}/autoexec`, file);
      files.set(path, { dir: false, content, modified: Date.now() });
      touch();
      return { path, fresh: true };
    },
    backgroundSave: async (slot: BackgroundSlot, bytes: ArrayBuffer) => {
      const cache = await backgroundCache();
      if (cache) await cache.put(backgroundKey(slot), new Response(bytes));
      else backgrounds.set(slot, bytes);
    },
    backgroundFetch: async (url: string) => {
      const reply = await fetch(url.trim()).catch(() => null);
      if (!reply?.ok) throw "Could not reach that address";
      return reply.arrayBuffer();
    },
    backgroundLoad: async (slot: BackgroundSlot) => {
      const cache = await backgroundCache();
      const response = await cache?.match(backgroundKey(slot));
      const bytes = response ? await response.arrayBuffer() : backgrounds.get(slot);
      if (!bytes) throw "No custom image is saved";
      return bytes;
    },
    backgroundClear: async (slot: BackgroundSlot) => {
      const cache = await backgroundCache();
      await cache?.delete(backgroundKey(slot));
      backgrounds.delete(slot);
    },
    trashPath: async (path: string) => {
      for (const key of [...files.keys()]) if (key === path || key.startsWith(path + "/")) files.delete(key);
      touch();
    },
    parseTheme: async (text: string): Promise<CustomTheme> => {
      const spec = JSON.parse(text) as Record<string, string>;
      const names: Record<string, string> = { window: "--base-solid", panel: "--panel", raised: "--panel-2", text: "--text", accent: "--accent" };
      const vars = Object.entries(names)
        .filter(([key]) => typeof spec[key] === "string")
        .map(([key, name]) => [name, spec[key]] as [string, string]);
      return { name: spec.name ?? "Custom", light: spec.appearance === "light", vars };
    },
    copyThemeFormat: () => navigator.clipboard.writeText('{\n  "name": "My theme",\n  "appearance": "dark",\n  "window": "#0c0c0e",\n  "panel": "#101012",\n  "text": "#ededf0"\n}\n'),
    appSettings: async () => app,
    saveAppSettings: async (patch: Json) => {
      app = { ...app, ...patch };
      localStorage.setItem("mock-app-settings", JSON.stringify(app));
      return app;
    },
    opiumSettings: async () => opium,
    saveOpiumSettings: async (patch: Json) => {
      opium = { ...opium, ...patch };
      return opium;
    },
    onClients: (fn: Listener<Client[]>) => {
      clientListeners.add(fn);
      return () => clientListeners.delete(fn);
    },
    onFsChanged: (fn: Listener<void>) => {
      fsListeners.add(fn);
      return () => fsListeners.delete(fn);
    },
    onConsole: (fn: Listener<ConsoleEntry[]>) => {
      consoleListeners.add(fn);
      return () => consoleListeners.delete(fn);
    },
  };
  return mockApi;
})();

const errorText = (error: unknown) => (typeof error === "string" ? error : error instanceof Error ? error.message : String(error));

async function call<T>(command: string, args: Record<string, unknown>, fallback: () => Promise<T>): Promise<T> {
  try {
    return inTauri ? await invoke<T>(command, args) : await fallback();
  } catch (error) {
    throw new Error(errorText(error));
  }
}

export const api = {
  clients: () => call<Client[]>("clients", {}, mock.clients),
  execute: (code: string, opts: { port?: number; all?: boolean } = {}) =>
    call<SendResult[]>("execute", { code, port: opts.port ?? null, all: opts.all ?? false }, () => mock.execute(code, opts)),
  consolePort: () => call<number>("console_port", {}, async () => 38390),
  userInfo: () => call<UserInfo>("user_info", {}, mock.userInfo),
  caps: () => call<SystemCaps>("system_caps", {}, mock.caps),
  robloxInfo: () => call<RobloxInfo>("roblox_info", {}, mock.robloxInfo),
  quickFix: (id: string) => call<FixResult>("quick_fix", { id }, () => mock.quickFix(id)),
  notify: (title: string, body: string) => call<void>("notify", { title, body }, async () => {}),
  headshots: (ids: number[]) => call<Headshot[]>("avatar_headshots", { ids }, async () => []),
  launchInstance: (accounts: string[] = []) => call<boolean>("launch_instance", { accounts }, () => mock.launchInstance(accounts)),
  onQuickFix: async (fn: Listener<FixLine>): Promise<() => void> => {
    if (!inTauri) {
      const off = mock.onQuickFix(fn);
      return () => void off();
    }
    return listen<FixLine>("quickfix:line", (event) => fn(event.payload));
  },
  roots: () => call<Root[]>("roots", {}, mock.roots),
  listDir: (path: string, scriptsOnly = false) =>
    call<Entry[]>("list_dir", { path, scriptsOnly }, () => mock.listDir(path, scriptsOnly)),
  readFile: (path: string) => call<string>("read_file", { path }, () => mock.readFile(path)),
  writeFile: (path: string, content: string) =>
    call<void>("write_file", { path, content }, () => mock.writeFile(path, content)),
  createFile: (dir: string, name: string, content = "") =>
    call<string>("create_file", { dir, name, content }, () => mock.createFile(dir, name, content)),
  createFolder: (dir: string, name: string) =>
    call<string>("create_folder", { dir, name }, () => mock.createFolder(dir, name)),
  renamePath: (path: string, name: string) =>
    call<string>("rename_path", { path, name }, () => mock.renamePath(path, name)),
  trashPath: (path: string) => call<void>("trash_path", { path }, () => mock.trashPath(path)),
  revealPath: (path: string) => call<void>("reveal_path", { path }, async () => {}),
  movePath: (path: string, dir: string) => call<string>("move_path", { path, dir }, () => mock.movePath(path, dir)),
  addAutoexec: (name: string, content: string) => call<Added>("add_autoexec", { name, content }, () => mock.addAutoexec(name, content)),
  backgroundSave: async (slot: BackgroundSlot, bytes: ArrayBuffer) => {
    try {
      if (inTauri) await invoke<BackgroundInfo>("background_save", new Uint8Array(bytes), { headers: { "x-background-slot": slot } });
      else await mock.backgroundSave(slot, bytes);
    } catch (error) {
      throw new Error(errorText(error));
    }
  },
  backgroundFetch: (slot: BackgroundSlot, url: string) => call<ArrayBuffer>("background_fetch", { slot, url }, () => mock.backgroundFetch(url)),
  backgroundLoad: (slot: BackgroundSlot) => call<ArrayBuffer>("background_load", { slot }, () => mock.backgroundLoad(slot)),
  backgroundClear: (slot: BackgroundSlot) => call<void>("background_clear", { slot }, () => mock.backgroundClear(slot)),
  parseTheme: (text: string) => call<CustomTheme>("theme_parse", { text }, () => mock.parseTheme(text)),
  copyThemeFormat: () => call<void>("theme_copy", {}, mock.copyThemeFormat),
  appSettings: () => call<Json>("app_settings", {}, mock.appSettings),
  saveAppSettings: (patch: Json) => call<Json>("save_app_settings", { patch }, () => mock.saveAppSettings(patch)),
  opiumSettings: () => call<Json | null>("opium_settings", {}, mock.opiumSettings),
  saveOpiumSettings: (patch: Json) =>
    call<Json>("save_opium_settings", { patch }, () => mock.saveOpiumSettings(patch)),
  onClients: async (fn: Listener<Client[]>): Promise<() => void> => {
    if (!inTauri) {
      const off = mock.onClients(fn);
      return () => void off();
    }
    return listen<Client[]>("clients", (event) => fn(event.payload));
  },
  onFsChanged: async (fn: Listener<void>): Promise<() => void> => {
    if (!inTauri) {
      const off = mock.onFsChanged(fn);
      return () => void off();
    }
    return listen("fs-changed", () => fn());
  },
  onConsole: async (fn: Listener<ConsoleEntry[]>): Promise<() => void> => {
    if (!inTauri) {
      const off = mock.onConsole(fn);
      return () => void off();
    }
    return listen<ConsoleEntry[]>("console", (event) => fn(event.payload));
  },
};

export const isDock = typeof window !== "undefined" && "__OW_DOCK__" in window;

export const dock = {
  frame: (x: number, y: number, width: number, height: number, radius: number, visible: boolean) =>
    inTauri ? invoke("dock_frame", { x, y, width, height, radius, visible }).catch(() => {}) : Promise.resolve(),
  focusMain: () => (inTauri ? invoke("focus_main").catch(() => {}) : Promise.resolve()),
  glass: (on: boolean) => (inTauri ? invoke("glass_mode", { on }).catch(() => {}) : Promise.resolve()),
};

const WINDOW_RADIUS = 16;

const surface = { kind: "dark" as "light" | "dark", radius: WINDOW_RADIUS };

async function dress() {
  if (!inTauri) return;
  await getCurrentWindow().setEffects({
    effects: [surface.kind === "light" ? Effect.Sidebar : Effect.HudWindow],
    state: EffectState.FollowsWindowActiveState,
    radius: surface.radius,
  });
}

export const win = {
  show: async () => {
    if (inTauri) await getCurrentWindow().show();
  },
  focus: async () => {
    if (inTauri) await getCurrentWindow().setFocus();
  },
  fullscreen: () => (inTauri ? invoke<boolean>("window_fullscreen").catch(() => false) : Promise.resolve(false)),
  close: () => (inTauri ? invoke("window_close").catch(() => {}) : Promise.resolve()),
  alwaysOnTop: async (on: boolean) => {
    if (inTauri) await getCurrentWindow().setAlwaysOnTop(on);
  },
  toggleMaximize: async () => {
    if (inTauri) await getCurrentWindow().toggleMaximize();
  },
  appearance: async (kind: "light" | "dark") => {
    if (!inTauri) return;
    surface.kind = kind;
    await getCurrentWindow().setTheme(kind);
    await dress();
  },
};
