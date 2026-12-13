import { invoke } from "@tauri-apps/api/core";
import { inTauri } from "./api";

const PATTERNS = { generic: 0, align: 1, level: 2 } as const;

let last = 0;

export function haptic(kind: keyof typeof PATTERNS = "align") {
  if (!inTauri) return;
  const now = performance.now();
  if (now - last < 28) return;
  last = now;
  invoke("haptic", { pattern: PATTERNS[kind] }).catch(() => {});
}
