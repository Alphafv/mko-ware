import { MODE_FRAMES, resolvePreset, type Dot, type OrbFrame } from "thinking-orbs/engine";

export const TUNED = 64;
export const MORPH_SECONDS = 1.15;

const TAU = Math.PI * 2;
const CENTER = TUNED / 2;
const GLOBE = 26;
const RING = 21.5;
const RING_DOTS = 44;
const RING_SIZE = 0.78;
const RING_INK = 0.3;
const CHECK_SIZE = 1.04;
const CHECK_INK = 0.04;
const CHECK: [number, number][] = [
  [23.2, 32.8],
  [29.2, 38.8],
  [41.2, 25.8],
];
const CHECK_STEPS = [4, 8];
const SWEEP = 0.3;
const RING_TRAVEL = 0.55;
const CHECK_START = 0.46;
const CHECK_SPAN = 0.26;
const CHECK_TRAVEL = 0.28;
const SWIRL = 1.1;
const OVERSHOOT = 1.3;

type Slot = { x: number; y: number; rho: number; theta: number; turn: number; check: boolean };

type Path = {
  out: Dot;
  slot: Slot;
  x: number;
  y: number;
  rho: number;
  theta: number;
  arc: number;
  size: number;
  ink: number;
  alpha: number;
  delay: number;
  travel: number;
};

export type Morph = { paths: Path[]; frame: OrbFrame };

const preset = resolvePreset("searching", TUNED);
const globe = MODE_FRAMES[preset.mode];

function slot(x: number, y: number, turn: number, check: boolean): Slot {
  const dx = x - CENTER;
  const dy = y - CENTER;
  return { x, y, rho: Math.hypot(dx, dy), theta: Math.atan2(dy, dx), turn, check };
}

const RING_SLOTS = Array.from({ length: RING_DOTS }, (_, i) => {
  const angle = -Math.PI / 2 + (i / RING_DOTS) * TAU;
  return slot(CENTER + Math.cos(angle) * RING, CENTER + Math.sin(angle) * RING, i / RING_DOTS, false);
});

const CHECK_SLOTS = (() => {
  const points: [number, number][] = [CHECK[0]];
  CHECK_STEPS.forEach((steps, leg) => {
    const [ax, ay] = CHECK[leg];
    const [bx, by] = CHECK[leg + 1];
    for (let step = 1; step <= steps; step++) points.push([ax + ((bx - ax) * step) / steps, ay + ((by - ay) * step) / steps]);
  });
  return points.map(([x, y], i) => slot(x, y, i / (points.length - 1), true));
})();

const SEAL: OrbFrame = {
  dots: [...RING_SLOTS, ...CHECK_SLOTS].map((item) => ({
    x: item.x,
    y: item.y,
    z: 0,
    r: item.check ? CHECK_SIZE : RING_SIZE,
    white: item.check ? CHECK_INK : RING_INK,
    a: 1,
  })),
  lines: [],
};

export function loadingFrame(clock: number): OrbFrame {
  return globe(TUNED, clock * preset.speed, preset.opts);
}

export function successFrame(age: number): OrbFrame {
  const glow = Math.min(1, Math.max(0, age) / 0.5);
  for (let i = 0; i < RING_DOTS; i++) {
    const wave = 0.5 + 0.5 * Math.cos((RING_SLOTS[i].turn - age * 0.32) * TAU);
    const glint = wave * wave * wave * glow;
    const dot = SEAL.dots[i];
    dot.white = RING_INK - 0.24 * glint;
    dot.r = RING_SIZE + 0.14 * glint;
  }
  return SEAL;
}

function path(dot: Dot, target: Slot, delay: number, travel: number): Path {
  const dx = dot.x - CENTER;
  const dy = dot.y - CENTER;
  const theta = Math.atan2(dy, dx);
  const turn = target.theta - theta;
  return {
    out: { ...dot, a: dot.a ?? 1 },
    slot: target,
    x: dot.x,
    y: dot.y,
    rho: Math.hypot(dx, dy),
    theta,
    arc: Math.atan2(Math.sin(turn), Math.cos(turn)),
    size: dot.r,
    ink: dot.white,
    alpha: dot.a ?? 1,
    delay,
    travel,
  };
}

export function planMorph(clock: number): Morph {
  const dots = loadingFrame(clock).dots;
  const taken = new Uint8Array(dots.length);
  const marks: Path[] = [];
  for (const target of CHECK_SLOTS) {
    let best = -1;
    let gap = Infinity;
    for (let i = 0; i < dots.length; i++) {
      if (taken[i]) continue;
      const distance = (dots[i].x - target.x) ** 2 + (dots[i].y - target.y) ** 2;
      if (distance < gap) {
        gap = distance;
        best = i;
      }
    }
    if (best < 0) break;
    taken[best] = 1;
    marks.push(path(dots[best], target, CHECK_START + CHECK_SPAN * target.turn, CHECK_TRAVEL));
  }
  const rest = dots
    .filter((_, i) => !taken[i])
    .map((dot) => ({ dot, sweep: (Math.atan2(dot.y - CENTER, dot.x - CENTER) + Math.PI / 2 + TAU) % TAU }))
    .sort((a, b) => a.sweep - b.sweep);
  const ring = rest.map((entry, rank) => {
    const target = RING_SLOTS[Math.min(RING_DOTS - 1, Math.floor((rank / rest.length) * RING_DOTS))];
    return path(entry.dot, target, SWEEP * target.turn, RING_TRAVEL);
  });
  const paths = ring.concat(marks);
  return { paths, frame: { dots: paths.map((item) => item.out), lines: [] } };
}

export function morphFrame(morph: Morph, progress: number): OrbFrame {
  for (const item of morph.paths) {
    const local = Math.min(1, Math.max(0, (progress - item.delay) / item.travel));
    const e = local < 0.5 ? 4 * local * local * local : 1 - (-2 * local + 2) ** 3 / 2;
    const out = item.out;
    const target = item.slot;
    if (target.check) {
      out.x = item.x + (target.x - item.x) * e;
      out.y = item.y + (target.y - item.y) * e;
      out.r = item.size + (CHECK_SIZE - item.size) * e;
      out.white = item.ink + (CHECK_INK - item.ink) * e;
    } else {
      const back = 1 + (OVERSHOOT + 1) * (e - 1) ** 3 + OVERSHOOT * (e - 1) ** 2;
      const rho = item.rho + (target.rho - item.rho) * back;
      const theta = item.theta + item.arc * e + SWIRL * Math.sin(Math.PI * e) * (1 - Math.min(1, item.rho / GLOBE));
      out.x = CENTER + Math.cos(theta) * rho;
      out.y = CENTER + Math.sin(theta) * rho;
      out.r = item.size + (RING_SIZE - item.size) * e;
      out.white = item.ink + (RING_INK - item.ink) * e;
    }
    out.a = item.alpha + (1 - item.alpha) * e;
  }
  return morph.frame;
}
