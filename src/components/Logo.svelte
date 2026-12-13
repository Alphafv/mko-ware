<script lang="ts" module>
  import source from "../assets/logo-mark.svg?raw";

  const viewBox = source.match(/viewBox="([^"]+)"/)?.[1] ?? "0 0 1000 682";
  const d = source.match(/ d="([^"]+)"/)?.[1] ?? "";
  const [, , vbWidth, vbHeight] = viewBox.split(" ").map(Number);
  const ratio = vbHeight / vbWidth;
</script>

<script lang="ts">
  let { size = 24, class: className = "" }: { size?: number; class?: string } = $props();
</script>

<svg
  class="logo {className}"
  width={size}
  height={Math.round(size * ratio * 100) / 100}
  {viewBox}
  fill="currentColor"
  aria-label="Opiumware"
  role="img"
>
  <path {d} />
</svg>

<style>
  .logo {
    display: block;
    flex-shrink: 0;
    color: var(--text);
    overflow: visible;
  }
</style>
