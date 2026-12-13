import { api, type BackgroundKind, type BackgroundSlot } from "./api";
import { app, setBackground } from "./state.svelte";

const LIMIT = 25 * 1024 * 1024;

type ImageSource = { url: string; poster: string };
type Backdrop = { image: ImageSource | null; busy: boolean };

export const backdrops = $state<Record<BackgroundSlot, Backdrop>>({
  home: { image: null, busy: false },
  texture: { image: null, busy: false },
});

const loading: Partial<Record<BackgroundSlot, Promise<void>>> = {};

function saved(slot: BackgroundSlot) {
  return slot === "home" ? app.settings.background : app.settings.textureBackground;
}

function imageKind(bytes: ArrayBuffer): BackgroundKind {
  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 12));
  const text = String.fromCharCode(...head);
  if (text.startsWith("GIF89a") || text.startsWith("GIF87a")) return "gif";
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (text.startsWith("\xff\xd8\xff")) return "jpeg";
  if (text.startsWith("RIFF") && text.slice(8) === "WEBP") return "webp";
  throw new Error("Choose a GIF, PNG, JPEG or WebP image.");
}

function release(image: ImageSource | null) {
  if (!image) return;
  URL.revokeObjectURL(image.url);
  URL.revokeObjectURL(image.poster);
}

function show(slot: BackgroundSlot, image: ImageSource | null) {
  const previous = backdrops[slot].image;
  backdrops[slot].image = image;
  release(previous);
}

async function prepare(bytes: ArrayBuffer, kind: BackgroundKind, importing = false): Promise<ImageSource> {
  const url = URL.createObjectURL(new Blob([bytes], { type: `image/${kind}` }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("This image could not be opened. Try another file or link.");
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    if (importing && width * height > (kind === "gif" ? 4_000_000 : 16_000_000)) {
      throw new Error(kind === "gif" ? "Choose a GIF under 4 megapixels." : "Choose an image under 16 megapixels.");
    }
    const scale = Math.min(1, 1280 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The preview could not be created. Try another image.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const poster = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
    if (!poster) throw new Error("The preview could not be created. Try another image.");
    return { url, poster: URL.createObjectURL(poster) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export function loadBackdrop(slot: BackgroundSlot) {
  const info = saved(slot);
  if (!info || backdrops[slot].image || backdrops[slot].busy) return;
  loading[slot] ??= api.backgroundLoad(slot)
    .then((bytes) => prepare(bytes, info.kind))
    .then((image) => {
      if (saved(slot) === info && !backdrops[slot].image) show(slot, image);
      else release(image);
    })
    .catch(() => {
      if (saved(slot) === info && !backdrops[slot].busy) setBackground(slot, null);
    })
    .finally(() => delete loading[slot]);
}

async function change(slot: BackgroundSlot, task: () => Promise<void>) {
  if (backdrops[slot].busy) return;
  backdrops[slot].busy = true;
  try {
    await task();
  } finally {
    backdrops[slot].busy = false;
  }
}

async function adopt(slot: BackgroundSlot, bytes: ArrayBuffer, name: string) {
  if (bytes.byteLength > LIMIT) throw new Error("Choose an image under 25 MB.");
  const kind = imageKind(bytes);
  const image = await prepare(bytes, kind, true);
  try {
    await api.backgroundSave(slot, bytes);
  } catch (error) {
    release(image);
    throw error;
  }
  show(slot, image);
  setBackground(slot, { kind, size: bytes.byteLength, name });
}

export function uploadBackdrop(slot: BackgroundSlot, file: File) {
  return change(slot, async () => {
    if (file.size > LIMIT) throw new Error("Choose an image under 25 MB.");
    await adopt(slot, await file.arrayBuffer(), file.name);
  });
}

export function fetchBackdrop(slot: BackgroundSlot, address: string) {
  return change(slot, async () => {
    const url = address.trim();
    let parsed: URL;
    try {
      parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error();
    } catch {
      throw new Error("Enter an image link that starts with https:// or http://.");
    }
    const leaf = parsed.pathname.split("/").filter(Boolean).pop() ?? parsed.hostname;
    let name = leaf;
    try {
      name = decodeURIComponent(leaf);
    } catch {}
    await adopt(slot, await api.backgroundFetch(slot, url), name);
  });
}

export function clearBackdrop(slot: BackgroundSlot) {
  return change(slot, async () => {
    await api.backgroundClear(slot);
    show(slot, null);
    setBackground(slot, null);
  });
}
