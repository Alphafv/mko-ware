<script lang="ts">
  import { onMount } from "svelte";
  import { listen, emit } from "@tauri-apps/api/event";
  import { dock } from "./lib/api";
  import Dock, { type DockCommand, type DockModel } from "./components/Dock.svelte";

  let model = $state<DockModel>({ route: "home" });
  let reduced = $state(false);

  onMount(() => {
    document.documentElement.classList.add("dock-root");
    const off = listen<{ model: DockModel; theme: string; reduced: boolean }>("dock:state", (event) => {
      model = event.payload.model;
      reduced = event.payload.reduced;
      document.documentElement.dataset.theme = event.payload.theme;
    });
    emit("dock:ready").catch(() => {});
    return () => {
      off.then((fn) => fn()).catch(() => {});
    };
  });

  function command(next: DockCommand) {
    emit("dock:command", next).catch(() => {});
    dock.focusMain();
  }
</script>

<Dock {model} {reduced} native oncommand={command} />
