export type KeyKind = "mod" | "key" | "special" | "punct" | "word";
export type KeyPart = { glyph: string; kind: KeyKind };

const ORDER = ["⌃", "⌥", "⇧", "⌘"];

const MODS: Record<string, string> = {
  cmd: "⌘",
  command: "⌘",
  meta: "⌘",
  shift: "⇧",
  alt: "⌥",
  opt: "⌥",
  option: "⌥",
  ctrl: "⌃",
  control: "⌃",
};

const NAMED: Record<string, KeyPart> = {
  return: { glyph: "↩", kind: "special" },
  enter: { glyph: "↩", kind: "special" },
  delete: { glyph: "⌫", kind: "special" },
  backspace: { glyph: "⌫", kind: "special" },
  tab: { glyph: "⇥", kind: "special" },
  up: { glyph: "↑", kind: "special" },
  down: { glyph: "↓", kind: "special" },
  left: { glyph: "←", kind: "special" },
  right: { glyph: "→", kind: "special" },
  esc: { glyph: "esc", kind: "word" },
  escape: { glyph: "esc", kind: "word" },
  space: { glyph: "space", kind: "word" },
};

const SPECIAL = new Set(["↩", "⌫", "⇥", "↑", "↓", "←", "→", "⎋"]);
const PUNCT = new Set([",", ".", ";", "'", "/", "\\", "[", "]", "`", "-", "="]);

const SPOKEN: Record<string, string> = {
  "⌘": "Command",
  "⇧": "Shift",
  "⌥": "Option",
  "⌃": "Control",
  "↩": "Return",
  "⌫": "Delete",
  "⇥": "Tab",
  "↑": "Up Arrow",
  "↓": "Down Arrow",
  "←": "Left Arrow",
  "→": "Right Arrow",
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
  "[": "Left Bracket",
  "]": "Right Bracket",
  esc: "Escape",
};

function classify(token: string): KeyPart {
  const lower = token.toLowerCase();
  if (NAMED[lower]) return NAMED[lower];
  if (SPECIAL.has(token)) return { glyph: token, kind: "special" };
  if (PUNCT.has(token)) return { glyph: token, kind: "punct" };
  if (token.length === 1) return { glyph: token.toUpperCase(), kind: "key" };
  return { glyph: lower, kind: "word" };
}

export function keyGlyphs(combo: string): KeyPart[] {
  const parts: KeyPart[] = [];
  const named = /[a-z]{2,}/i.test(combo);
  if (named && combo.includes("+")) {
    for (const token of combo.split("+")) {
      const t = token.trim();
      if (!t) continue;
      const mod = MODS[t.toLowerCase()];
      parts.push(mod ? { glyph: mod, kind: "mod" } : classify(t));
    }
  } else if (named && !/[⌘⇧⌥⌃]/.test(combo)) {
    parts.push(classify(combo.trim()));
  } else {
    let rest = combo;
    for (const mod of ORDER) {
      if (rest.includes(mod)) {
        parts.push({ glyph: mod, kind: "mod" });
        rest = rest.replaceAll(mod, "");
      }
    }
    const tail = rest.trim();
    if (tail) parts.push(/^[a-z]{2,}$/i.test(tail) ? classify(tail) : ([...tail].length === 1 ? classify(tail) : { glyph: tail, kind: "word" }));
  }
  const mods = parts.filter((p) => p.kind === "mod").sort((a, b) => ORDER.indexOf(a.glyph) - ORDER.indexOf(b.glyph));
  return [...mods, ...parts.filter((p) => p.kind !== "mod")];
}

export function spoken(parts: KeyPart[]) {
  return parts.map((p) => SPOKEN[p.glyph] ?? p.glyph).join(" ");
}

export const held = $state({ meta: false, shift: false, alt: false, ctrl: false });

export function isHeld(glyph: string) {
  if (glyph === "⌘") return held.meta;
  if (glyph === "⇧") return held.shift;
  if (glyph === "⌥") return held.alt;
  if (glyph === "⌃") return held.ctrl;
  return false;
}

function sync(event: KeyboardEvent) {
  held.meta = event.metaKey;
  held.shift = event.shiftKey;
  held.alt = event.altKey;
  held.ctrl = event.ctrlKey;
}

function reset() {
  held.meta = false;
  held.shift = false;
  held.alt = false;
  held.ctrl = false;
}

if (typeof window !== "undefined") {
  window.addEventListener("keydown", sync, true);
  window.addEventListener("keyup", sync, true);
  window.addEventListener("blur", reset);
  document.addEventListener("visibilitychange", reset);
}
