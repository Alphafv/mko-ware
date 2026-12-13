<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { EditorState } from "@codemirror/state";
  import type { EditorView } from "@codemirror/view";
  import { app, updateTab, run, saveTab, type Tab } from "../lib/state.svelte";
  import { focus as languageFocus } from "../lib/lsp";

  type Luau = typeof import("../lib/luau");

  type Problems = import("../lib/luau").Problem[] | null;

  let {
    active = true,
    oncursor,
    onproblems,
  }: {
    active?: boolean;
    oncursor?: (info: { line: number; col: number; selected: number; lines: number }) => void;
    onproblems?: (summary: Problems) => void;
  } = $props();

  export function revealProblem(from: number) {
    if (view && cm) cm.showIssue(view, from);
  }

  let host: HTMLDivElement;
  let cm = $state<Luau | null>(null);
  let view: EditorView | null = null;
  let current: string | null = null;
  const states = new Map<string, EditorState>();

  const SCRIPT = /\.(lua|luau|iy|txt)$/i;
  const LINK_LIMIT = 300000;

  function linkFor(tab: Tab) {
    if (tab.content.length > LINK_LIMIT || (tab.path && !SCRIPT.test(tab.path))) return null;
    const id = tab.id;
    return {
      name: id,
      diagnose: !tab.path || !/\.txt$/i.test(tab.path),
      report: (summary: Problems) => {
        if (current === id) onproblems?.(summary);
      },
    };
  }

  const prefs = () => ({
    fontSize: app.settings.fontSize,
    wrap: app.settings.wordWrap,
    lineNumbers: app.settings.lineNumbers,
  });

  function report() {
    if (!view) return;
    const state = view.state;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    const selected = state.selection.ranges.reduce((sum, r) => sum + (r.to - r.from), 0);
    oncursor?.({ line: line.number, col: head - line.from + 1, selected, lines: state.doc.lines });
  }

  function handlesFor(id: string) {
    return {
      onChange: (text: string) => updateTab(id, text),
      onRun: () => {
        const tab = app.tabs.find((item) => item.id === id);
        if (tab) run(tab.content, tab.name, { path: tab.path });
      },
      onSave: () => saveTab(id),
    };
  }

  function reconfigure() {
    if (!view || !cm) return;
    const p = prefs();
    view.dispatch({
      effects: [
        cm.compartments.font.reconfigure(cm.fontExt(p.fontSize)),
        cm.compartments.wrap.reconfigure(cm.wrapExt(p.wrap)),
        cm.compartments.gutter.reconfigure(cm.gutterExt(p.lineNumbers)),
      ],
    });
  }

  function switchTo(id: string | null) {
    if (!cm) return;
    if (view && current) states.set(current, view.state);
    onproblems?.(null);
    if (!id) {
      view?.destroy();
      view = null;
      current = null;
      return;
    }
    const tab = app.tabs.find((item) => item.id === id);
    if (!tab) return;
    let state = states.get(id);
    if (!state || state.doc.toString() !== tab.content) {
      state = cm.createState(tab.content, prefs(), handlesFor(id), linkFor(tab));
    }
    current = id;
    if (!view) {
      view = cm.createView(host, state);
      view.dom.addEventListener("keyup", report);
      view.dom.addEventListener("pointerup", report);
    } else {
      view.setState(state);
    }
    reconfigure();
    report();
    if (active) requestAnimationFrame(() => view?.focus());
  }

  onMount(() => {
    import("../lib/luau").then((module) => (cm = module));
    return () => view?.destroy();
  });

  $effect(() => {
    const id = app.activeTab;
    const loaded = cm;
    if (!loaded) return;
    untrack(() => switchTo(id));
  });

  $effect(() => {
    prefs();
    untrack(reconfigure);
  });

  $effect(() => {
    const ids = new Set(app.tabs.map((tab) => tab.id));
    for (const key of [...states.keys()]) if (!ids.has(key)) states.delete(key);
  });

  $effect(() => {
    languageFocus(active);
    if (active && view) requestAnimationFrame(() => view?.focus());
  });
</script>

<div class="code-host" bind:this={host}>
  {#if !cm}
    <div class="skeleton" aria-hidden="true">
      {#each [62, 44, 78, 30, 56, 70, 38] as width, i (i)}
        <span style:width="{width}%" style:animation-delay="{i * 90}ms"></span>
      {/each}
    </div>
  {/if}
</div>

<style>
  .code-host {
    position: relative;
    height: 100%;
    min-height: 0;
  }

  .code-host :global(.cm-editor) {
    height: 100%;
    outline: none;
  }

  .skeleton {
    display: flex;
    flex-direction: column;
    gap: 13px;
    padding: 18px 24px;
  }

  .skeleton span {
    height: 9px;
    border-radius: 5px;
    background: linear-gradient(90deg, rgb(var(--ink) / 0.04) 0%, rgb(var(--ink) / 0.09) 50%, rgb(var(--ink) / 0.04) 100%);
    background-size: 220% 100%;
    animation: shimmer 1.6s linear infinite;
  }
</style>
