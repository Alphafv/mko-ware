import { listen } from "@tauri-apps/api/event";
import { inTauri } from "./api";

async function everything() {
  const active = document.activeElement;
  const anchor = window.getSelection()?.anchorNode;
  const root = active?.closest(".cm-editor") ?? (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest(".cm-editor");
  if (root) {
    const { EditorView } = await import("@codemirror/view");
    const view = EditorView.findFromDOM(root as HTMLElement);
    if (view) {
      view.dispatch({ selection: { anchor: 0, head: view.state.doc.length }, userEvent: "select" });
      return;
    }
  }
  document.execCommand("selectAll");
}

export function listenSelectAll() {
  if (!inTauri) return () => {};
  const off = listen("select-all", () => void everything());
  return () => {
    off.then((fn) => fn()).catch(() => {});
  };
}

export function listenCloseTab(run: () => void) {
  if (!inTauri) return () => {};
  const off = listen("close-tab", run);
  return () => {
    off.then((fn) => fn()).catch(() => {});
  };
}

export function listenQuickScript(run: (script: { name: string; code: string }) => void) {
  if (!inTauri) return () => {};
  const off = listen<{ name: string; code: string }>("quick-script", (event) => run(event.payload));
  return () => {
    off.then((fn) => fn()).catch(() => {});
  };
}
