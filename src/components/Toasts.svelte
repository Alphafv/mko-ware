<script lang="ts">
  import { flip } from "svelte/animate";
  import { app, dismissToast, type Toast } from "../lib/state.svelte";
  import { slideIn, sink, calm } from "../lib/motion";
  import Icon from "./Icon.svelte";

  function act(item: Toast) {
    dismissToast(item.id);
    item.action?.run();
  }
</script>

<div class="stack" role="region" aria-label="Notifications">
  {#each app.toasts as item (item.id)}
    <div
      class="toast {item.kind}"
      role={item.kind === "error" ? "alert" : "status"}
      in:slideIn
      out:sink
      animate:flip={calm(200)}
    >
      <button class="main" onclick={() => dismissToast(item.id)}>
        <span class="badge">
          <Icon name={item.kind === "success" ? "check" : item.kind === "error" ? "warning" : "info"} size={14} />
        </span>
        <span class="copy">
          <span class="title">{item.title}</span>
          {#if item.body}<span class="body">{item.body}</span>{/if}
        </span>
      </button>
      {#if item.action}
        <button class="action" onclick={() => act(item)}>{item.action.label}</button>
      {/if}
      {#if item.persist}
        <button class="close" onclick={() => dismissToast(item.id)} aria-label="Dismiss">
          <Icon name="dismissSmall" size={11} />
        </button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .stack {
    position: fixed;
    top: calc(var(--dock-lane) + 20px);
    right: 14px;
    z-index: 85;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 300px;
    pointer-events: none;
  }

  .toast {
    pointer-events: auto;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    padding: 12px;
    border-radius: 14px;
    background: var(--surface-float);
    backdrop-filter: var(--float-blur);
    -webkit-backdrop-filter: var(--float-blur);
    box-shadow: var(--shadow-float);
  }

  .main {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    flex: 1;
    min-width: 0;
    text-align: left;
    border-radius: 8px;
  }

  .badge {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 8px;
    flex-shrink: 0;
    background: rgb(var(--ink) / 0.08);
    color: var(--text);
  }

  .error .badge {
    color: var(--danger);
  }

  .copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding-top: 4px;
  }

  .title {
    font-weight: 600;
    color: var(--text);
    font-size: 13px;
    line-height: 16px;
  }

  .body {
    color: var(--text-2);
    font-size: 12px;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .action {
    flex-shrink: 0;
    height: 24px;
    padding: 0 10px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
    background: rgb(var(--ink) / 0.08);
    transition: background 0.12s var(--ease);
  }

  .action:hover {
    background: rgb(var(--ink) / 0.14);
  }

  .close {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    border-radius: 7px;
    color: var(--text-3);
    transition:
      background 0.12s var(--ease),
      color 0.12s var(--ease);
  }

  .close:hover {
    background: rgb(var(--ink) / 0.08);
    color: var(--text);
  }
</style>
