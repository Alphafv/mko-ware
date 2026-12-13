<script lang="ts">
  import { tick } from "svelte";
  import type { BackgroundSlot } from "../lib/api";
  import { backdrops, clearBackdrop, fetchBackdrop, uploadBackdrop } from "../lib/backdrop.svelte";
  import { app } from "../lib/state.svelte";
  import Icon from "./Icon.svelte";

  let { slot, open, onclose }: { slot: BackgroundSlot; open: boolean; onclose: () => void } = $props();
  let panel: HTMLDivElement;
  let choose: HTMLButtonElement;
  let link: HTMLButtonElement;
  let file: HTMLInputElement;
  let input: HTMLInputElement;
  let linkOpen = $state(false);
  let address = $state("");
  let error = $state("");
  let linkError = $state(false);
  let pending = $state("");

  const name = $derived(slot === "home" ? "Custom background" : "Custom texture");
  const id = $derived(`custom-image-${slot}`);
  const saved = $derived(slot === "home" ? app.settings.background : app.settings.textureBackground);
  const busy = $derived(backdrops[slot].busy);

  $effect(() => {
    if (open) void tick().then(() => { if (open && app.route === "settings") choose.focus({ preventScroll: true }); });
  });

  function close() {
    linkOpen = false;
    address = "";
    error = "";
    linkError = false;
    onclose();
  }

  async function toggleLink() {
    linkOpen = !linkOpen;
    error = "";
    linkError = false;
    await tick();
    if (linkOpen) input.focus();
    else link.focus({ preventScroll: true });
  }

  function key(event: KeyboardEvent) {
    if (!open || event.defaultPrevented || event.key !== "Escape" || !panel.contains(document.activeElement)) return;
    event.preventDefault();
    if (linkOpen && !busy) void toggleLink();
    else close();
  }

  async function apply(task: () => Promise<void>, message: string, focus: HTMLElement, fromLink = false) {
    if (busy) return;
    pending = message;
    error = "";
    linkError = false;
    try {
      await task();
      close();
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "";
      error = /^(Choose|Enter|This image|The preview)/.test(detail)
        ? detail
        : fromLink ? "Could not use this link. Check the address or choose a file." : "Could not update the image. Try again.";
      linkError = fromLink;
      await tick();
      if (open && app.route === "settings" && (document.activeElement === document.body || panel.contains(document.activeElement))) {
        focus.focus({ preventScroll: true });
      }
    } finally {
      pending = "";
    }
  }

  function chosen() {
    const selected = file.files?.[0];
    file.value = "";
    if (selected) void apply(() => uploadBackdrop(slot, selected), "Adding image", choose);
  }
</script>

<svelte:window onkeydown={key} />

<div class="fold" class:open id={id} inert={!open} bind:this={panel}>
  <div class="clip">
    <div class="controls" role="group" aria-label={name}>
      <div class="row">
        <span class="name">{saved?.name ?? name}</span>
        <div class="actions">
          <button type="button" bind:this={choose} disabled={busy} onclick={() => file.click()}>{saved ? "Replace file" : "Choose file"}</button>
          <button type="button" bind:this={link} disabled={busy} aria-expanded={linkOpen} aria-controls={`${id}-link`} onclick={toggleLink}>Use link</button>
          {#if saved}
            <button type="button" class="quiet" disabled={busy} onclick={(event) => apply(() => clearBackdrop(slot), "Removing image", event.currentTarget)}>Remove</button>
          {/if}
          <button type="button" class="quiet dismiss" aria-label="Close {name.toLowerCase()} settings" title="Close" onclick={close}>
            <Icon name="dismissSmall" size={12} />
          </button>
        </div>
      </div>

      <input type="file" accept="image/gif,image/png,image/jpeg,image/webp,.gif,.png,.jpg,.jpeg,.webp" hidden bind:this={file} onchange={chosen} />
      <div class="fold" class:open={linkOpen} id={`${id}-link`} inert={!linkOpen}>
        <div class="clip">
          <form class="link" novalidate onsubmit={(event) => {
            event.preventDefault();
            void apply(() => fetchBackdrop(slot, address), "Loading image", input, true);
          }}>
            <label for={`${id}-address`}>Image link</label>
            <input id={`${id}-address`} type="url" name="image-link" placeholder="https://example.com/image.gif"
              bind:this={input} bind:value={address} spellcheck="false" autocomplete="off" readonly={busy}
              aria-invalid={linkError || undefined} aria-describedby={linkError ? `${id}-error` : undefined}
              oninput={() => { if (linkError) error = ""; linkError = false; }} />
            <button type="submit" disabled={busy}>Apply</button>
          </form>
        </div>
      </div>
      <p class="feedback" role="status">{pending}</p>
      <p class="feedback error" id={`${id}-error`} role="alert">{error}</p>
    </div>
  </div>
</div>

<style>
  .fold {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    visibility: hidden;
    transition:
      grid-template-rows 0.28s var(--spring-soft),
      opacity 0.18s var(--ease),
      visibility 0s linear 0.28s;
  }

  .fold.open {
    grid-template-rows: 1fr;
    opacity: 1;
    visibility: visible;
    transition-delay: 0s;
  }

  .clip {
    min-height: 0;
    overflow: hidden;
  }

  .controls {
    padding: 8px 14px;
    box-shadow: inset 0 0.5px var(--line);
    background: var(--bg-sunken);
  }

  .row,
  .actions,
  .link {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .row {
    justify-content: space-between;
    gap: 8px 14px;
  }

  .name {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--text-2);
    font-size: 12px;
  }

  .actions {
    flex: none;
  }

  button,
  input:not([type="file"]) {
    min-height: 26px;
    padding: 3px 10px;
    border-radius: 8px;
    font-size: 12px;
    color: var(--text);
  }

  button {
    flex: none;
    font-weight: 500;
    background: rgb(var(--ink) / 0.07);
    transition: background-color 0.15s var(--ease), transform 0.15s var(--ease);
  }

  .quiet {
    background: transparent;
    color: var(--text-2);
  }

  .dismiss {
    display: grid;
    width: 26px;
    padding: 0;
    place-items: center;
  }

  button[aria-expanded="true"],
  button:hover:not(:disabled) {
    background: rgb(var(--ink) / 0.12);
    color: var(--text);
  }

  button:active:not(:disabled) {
    transform: scale(0.96);
  }

  button:disabled {
    opacity: 0.45;
  }

  button:focus-visible,
  .link input:focus-visible {
    outline-offset: -2px;
  }

  .link {
    gap: 10px;
    padding-top: 8px;
  }

  .link label,
  .feedback {
    color: var(--text-2);
    font-size: 12px;
  }

  .link input {
    flex: 1;
    min-width: 0;
    background: var(--panel);
    box-shadow: inset 0 0 0 1px var(--line-2);
  }

  .link input:focus-visible {
    box-shadow: none;
  }

  .link input::placeholder {
    color: var(--text-3);
  }

  .feedback:not(:empty) {
    margin-top: 7px;
  }

  .error {
    color: var(--danger);
  }

  @container (max-width: 410px) {
    .row,
    .actions {
      flex-wrap: wrap;
    }

    .actions {
      flex: 0 1 auto;
    }
  }
</style>
