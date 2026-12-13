const FILES = import.meta.glob("../assets/textures/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

function textureStem(id: string, dim: boolean, mask: boolean) {
  if (!id || id === "none") return "";
  return id + (dim && mask ? "" : mask ? "-bright" : dim ? "-flat" : "-full");
}

export function paintTexture(stem: string) {
  const root = document.documentElement;
  const url = stem ? FILES[`../assets/textures/${stem}.webp`] : undefined;
  if (url) root.style.setProperty("--texture", `url("${url}") center / cover no-repeat`);
  else root.style.removeProperty("--texture");
  return Boolean(url);
}

export function applyTexture(id: string, dim: boolean, mask: boolean, custom: { url: string; poster: string } | null) {
  const root = document.documentElement;
  const stem = id === "custom" ? "" : textureStem(id, dim, mask);
  const preset = paintTexture(stem);
  if (id === "custom" && custom) {
    root.style.setProperty("--texture-image", `url("${custom.url}")`);
    root.style.setProperty("--texture-poster", `url("${custom.poster}")`);
    root.dataset.texture = "custom";
    root.classList.toggle("texture-dim", dim);
    root.classList.toggle("texture-mask", mask);
  } else {
    root.style.removeProperty("--texture-image");
    root.style.removeProperty("--texture-poster");
    root.classList.remove("texture-dim", "texture-mask");
    if (preset) root.dataset.texture = id;
    else delete root.dataset.texture;
  }
  try {
    if (preset) localStorage.setItem("ow.texture", stem);
    else localStorage.removeItem("ow.texture");
  } catch {}
}
