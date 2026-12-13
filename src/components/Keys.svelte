<script lang="ts">
  import { keyGlyphs, spoken, isHeld } from "../lib/keys.svelte";

  let { combo, variant = "plain" }: { combo: string; variant?: "plain" | "cap" } = $props();

  const parts = $derived(keyGlyphs(combo));
  const label = $derived(spoken(parts));
</script>

<span class="keys {variant}" role="img" aria-label={label}>
  {#each parts as part, i (i)}
    <span class="k {part.kind}" class:lit={part.kind === "mod" && isHeld(part.glyph)}>{part.glyph}</span>
  {/each}
</span>
