<script lang="ts">
  import mark from "../assets/mko-mark.png";

  let { size = 24, class: className = "" }: { size?: number; class?: string } = $props();
</script>

<img
  class="logo {className}"
  src={mark}
  width={size}
  height={size}
  alt="Mko ware"
/>

<style>
  .logo {
    display: block;
    flex-shrink: 0;
    border-radius: 22%;
    overflow: hidden;
  }
</style>
