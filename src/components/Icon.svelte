<script lang="ts">
  import { icons, type IconName } from "../lib/icons";

  let { name, size = 18, class: className = "" }: { name: IconName; size?: number; class?: string } = $props();
</script>

<span class="icon {className}" style:width="{size}px" style:height="{size}px">{@html icons[name]}</span>

<style>
  .icon {
    display: inline-flex;
    flex-shrink: 0;
    line-height: 0;
  }

  .icon :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
