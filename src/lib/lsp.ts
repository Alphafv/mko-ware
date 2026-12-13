import { invoke, Channel } from "@tauri-apps/api/core";
import { inTauri } from "./api";

export type Position = { line: number; character: number };
export type Range = { start: Position; end: Position };
export type Edit = { range: Range; text: string };
export type Doc = {
  name: string;
  uri: string;
  version: number;
  open: boolean;
  text: () => string;
  ready: () => void;
  quiet: () => void;
  refresh: () => void;
};

type Info = { available: boolean; root: string };
type Message = {
  id?: number | string;
  method?: string;
  params?: { items?: unknown[] };
  result?: unknown;
  error?: unknown;
  closed?: boolean;
  idle?: boolean;
  live?: boolean;
  expanded?: boolean;
};

const FRONT_IDLE = 180;
const BACK_IDLE = 45;
const CRASH_WINDOW = 60000;
const CRASH_LIMIT = 3;

const SERVICES = [
  "Players", "ReplicatedStorage", "ReplicatedFirst", "RunService", "UserInputService", "TweenService", "Workspace", "Lighting",
  "HttpService", "TeleportService", "StarterGui", "StarterPlayer", "StarterPack", "CoreGui", "Debris", "SoundService",
  "MarketplaceService", "CollectionService", "ContextActionService", "GuiService", "TextChatService", "TextService", "Teams",
  "Chat", "PathfindingService", "ProximityPromptService", "VirtualInputManager", "VirtualUser", "Stats", "LogService",
  "ContentProvider", "InsertService", "GroupService", "BadgeService", "SocialService", "AssetService", "HapticService",
  "LocalizationService", "PolicyService", "AvatarEditorService",
];

const config = {
  platform: { type: "roblox" },
  sourcemap: { enabled: false, autogenerate: false },
  index: { enabled: false },
  diagnostics: { workspace: false, includeDependents: false },
  completion: {
    addParentheses: true,
    addTabstopAfterParentheses: false,
    fillCallArguments: false,
    enableFragmentAutocomplete: false,
    imports: { enabled: true, suggestServices: true, suggestRequires: false, includedServices: SERVICES },
  },
};

const capabilities = {
  general: { positionEncodings: ["utf-16"] },
  workspace: { configuration: true },
  textDocument: {
    diagnostic: {},
    completion: { completionItem: { snippetSupport: true, documentationFormat: ["markdown", "plaintext"] } },
    hover: { contentFormat: ["markdown", "plaintext"] },
    signatureHelp: {
      signatureInformation: {
        documentationFormat: ["markdown", "plaintext"],
        parameterInformation: { labelOffsetSupport: true },
        activeParameterSupport: true,
      },
    },
  },
};

const missing: Info = { available: false, root: "" };

let wanted = false;
let front = false;
let broken = false;
let phase: "off" | "starting" | "ready" = "off";
let epoch = 0;
let serial = 0;
let root = "";
let doc: Doc | null = null;
let info: Promise<Info> | null = null;
let outbox: string[] = [];
let tail: Promise<unknown> = Promise.resolve();
let wakers: (() => void)[] = [];
let linked: (() => void) | null = null;
let joined: (() => void) | null = null;
let parted: (() => void) | null = null;
const waiting = new Map<number, (value: unknown) => void>();
const crashes: number[] = [];

function queue<T>(task: () => Promise<T>): Promise<T> {
  const next = tail.then(task, task);
  tail = next.catch(() => {});
  return next;
}

const patience = () => (front && document.hasFocus() ? FRONT_IDLE : BACK_IDLE);

function pace() {
  if (phase !== "off") invoke("lsp_limit", { seconds: patience() }).catch(() => {});
}

function post(message: Record<string, unknown>) {
  outbox.push(JSON.stringify({ jsonrpc: "2.0", ...message }));
  if (outbox.length > 1) return;
  const mine = epoch;
  queue(() => {
    const messages = outbox;
    outbox = [];
    return messages.length ? invoke("lsp_send", { messages }) : Promise.resolve();
  }).catch(() => {
    if (mine === epoch) halt();
  });
}

function wake() {
  const list = wakers;
  wakers = [];
  for (const run of list) run();
}

function open(target: Doc) {
  target.uri = `file://${root}/${target.name}.luau`;
  target.version = 1;
  target.open = true;
  post({
    method: "textDocument/didOpen",
    params: { textDocument: { uri: target.uri, languageId: "luau", version: 1, text: target.text() } },
  });
}

function halt() {
  if (phase === "off") return;
  phase = "off";
  epoch++;
  for (const settle of waiting.values()) settle(null);
  waiting.clear();
  outbox = [];
  if (doc) doc.open = false;
  queue(() => invoke("lsp_stop")).catch(() => {});
  wake();
}

function receive(message: Message) {
  if (message.closed) {
    if (!message.idle) {
      const now = Date.now();
      crashes.push(now);
      while (crashes.length && now - crashes[0] > CRASH_WINDOW) crashes.shift();
      if (crashes.length >= CRASH_LIMIT) broken = true;
    }
    halt();
    return;
  }
  if (message.live === false) {
    doc?.refresh();
    parted?.();
    return;
  }
  if (message.live || message.expanded) {
    doc?.refresh();
    if (message.live) joined?.();
    return;
  }
  if (message.method) {
    if (message.id === undefined) return;
    const result = message.method === "workspace/configuration" ? (message.params?.items ?? []).map(() => config) : null;
    post({ id: message.id, result });
    return;
  }
  if (typeof message.id !== "number") return;
  const settle = waiting.get(message.id);
  waiting.delete(message.id);
  settle?.(message.error ? null : (message.result ?? null));
}

function start() {
  if (phase !== "off" || !wanted || !front || broken || !doc || !inTauri) return;
  phase = "starting";
  const mine = ++epoch;
  info ??= invoke<Info>("lsp_info").catch(() => missing);
  info
    .then((found) => {
      if (mine !== epoch) return null;
      if (!found.available) {
        broken = true;
        throw new Error("missing");
      }
      root = found.root;
      const channel = new Channel<Message>((message) => {
        if (mine === epoch) receive(message);
      });
      return queue(() => invoke("lsp_start", { channel, seconds: patience() })).then(
        () => ask("initialize", { processId: null, rootUri: null, capabilities }).reply,
      );
    })
    .then((result) => {
      if (mine !== epoch) return;
      if (!result) throw new Error("silent");
      post({ method: "initialized", params: {} });
      phase = "ready";
      if (doc) {
        open(doc);
        doc.ready();
      }
      wake();
      linked?.();
    })
    .catch(() => {
      if (mine === epoch) halt();
    });
}

export function ask<T>(method: string, params: unknown): { id: number; reply: Promise<T | null> } {
  const id = ++serial;
  const reply = new Promise<T | null>((resolve) => waiting.set(id, resolve as (value: unknown) => void));
  post({ id, method, params });
  return { id, reply };
}

export function drop(id: number) {
  const settle = waiting.get(id);
  if (!settle) return;
  waiting.delete(id);
  settle(null);
  post({ method: "$/cancelRequest", params: { id } });
}

export function touch() {
  if (phase === "off") start();
}

export function usable(target: Doc | null): boolean {
  return phase === "ready" && !!target && target.open;
}

export function settle(target: Doc, ms: number): Promise<boolean> {
  touch();
  if (usable(target)) return Promise.resolve(true);
  if (phase === "off") return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    wakers.push(() => {
      clearTimeout(timer);
      resolve(usable(target));
    });
  });
}

export function attach(name: string, text: () => string, hooks: { ready: () => void; quiet: () => void; refresh: () => void }): Doc {
  const next: Doc = { name, uri: "", version: 0, open: false, text, ...hooks };
  if (doc) detach(doc);
  doc = next;
  if (phase === "ready") {
    open(next);
    next.ready();
  }
  return next;
}

export function detach(target: Doc) {
  if (doc === target) doc = null;
  if (phase === "ready" && target.open) post({ method: "textDocument/didClose", params: { textDocument: { uri: target.uri } } });
  target.open = false;
}

export function change(target: Doc, edits: Edit[]) {
  if (!usable(target) || !edits.length) return;
  target.version++;
  post({
    method: "textDocument/didChange",
    params: { textDocument: { uri: target.uri, version: target.version }, contentChanges: edits },
  });
}

export function focus(on: boolean) {
  front = on;
  pace();
}

if (inTauri) {
  window.addEventListener("focus", pace);
  window.addEventListener("blur", pace);
}

export function configure(on: boolean) {
  if (wanted === on) return;
  wanted = on;
  if (on) return;
  halt();
  doc?.quiet();
}

export const enabled = () => wanted && !broken && inTauri;

export function watch(run: () => void, live: () => void, lost: () => void) {
  linked = run;
  joined = live;
  parted = lost;
}

export function live(on: boolean) {
  if (inTauri) invoke("lsp_live", { on }).catch(() => {});
}

export const connector = (fresh: boolean) =>
  inTauri && phase === "ready" ? invoke<string | null>("lsp_connector", { fresh }).catch(() => null) : Promise.resolve(null);
