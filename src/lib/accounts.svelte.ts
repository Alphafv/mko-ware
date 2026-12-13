import { api } from "./api";

export type Account = { id: string; name: string; handle: string; userId?: number };

const KEY = "ow.accounts";

const SAMPLES: Omit<Account, "id">[] = [
  { name: "Main", handle: "main" },
  { name: "Alt", handle: "alt_one" },
  { name: "Trader", handle: "trade_alt" },
  { name: "Farmer", handle: "farm_alt" },
  { name: "Builder", handle: "build_alt" },
  { name: "Scout", handle: "scout_alt" },
  { name: "Runner", handle: "run_alt" },
  { name: "Keeper", handle: "keep_alt" },
];

export const MAX_ACCOUNTS = SAMPLES.length;

type Roster = { accounts: Account[]; selected: string[] };

function load(): Roster {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Roster | null;
    if (saved && Array.isArray(saved.accounts) && Array.isArray(saved.selected)) {
      const accounts = saved.accounts.filter((item) => item && typeof item.id === "string" && typeof item.name === "string");
      return { accounts, selected: saved.selected.filter((id) => accounts.some((item) => item.id === id)) };
    }
  } catch {}
  return { accounts: [], selected: [] };
}

export const roster = $state<Roster>(load());

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ accounts: roster.accounts, selected: roster.selected }));
  } catch {}
}

export function linkAccount(): Account | null {
  const next = SAMPLES.find((sample) => !roster.accounts.some((item) => item.handle === sample.handle));
  if (!next) return null;
  const account = { id: `${next.handle}-${Date.now().toString(36)}`, ...next };
  roster.accounts.push(account);
  if (roster.accounts.length === 1) roster.selected = [account.id];
  save();
  return account;
}

export function unlinkAccount(id: string) {
  roster.accounts = roster.accounts.filter((item) => item.id !== id);
  roster.selected = roster.selected.filter((item) => item !== id);
  save();
}

export function toggleAccount(id: string) {
  roster.selected = roster.selected.includes(id) ? roster.selected.filter((item) => item !== id) : [...roster.selected, id];
  save();
}

export const headshots = $state<Record<number, string>>({});

const asked = new Set<number>();

export async function refreshHeadshots() {
  const ids = roster.accounts.map((item) => item.userId).filter((id): id is number => typeof id === "number" && id > 0 && !asked.has(id));
  if (!ids.length) return;
  ids.forEach((id) => asked.add(id));
  try {
    for (const shot of await api.headshots(ids)) headshots[shot.id] = shot.url;
  } catch {
    ids.forEach((id) => asked.delete(id));
  }
}

export function dropHeadshot(id: number) {
  delete headshots[id];
}

export function headshotOf(account: Account) {
  return account.userId ? headshots[account.userId] : undefined;
}

export function chosenAccounts(): Account[] {
  return roster.accounts.filter((item) => roster.selected.includes(item.id));
}
