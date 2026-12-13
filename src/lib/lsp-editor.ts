import { StateEffect, StateField, type Extension, type Range, type Text } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  hoverTooltip,
  keymap,
  showTooltip,
  type DecorationSet,
  type Tooltip,
  type ViewUpdate,
} from "@codemirror/view";
import {
  completionStatus,
  insertBracket,
  snippet,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import * as lsp from "./lsp";

type Markup = string | { kind?: string; language?: string; value: string } | Markup[];
type TextEdit = { range: lsp.Range; newText: string };
type Item = {
  label: string;
  kind?: number;
  detail?: string;
  documentation?: Markup;
  sortText?: string;
  insertText?: string;
  insertTextFormat?: number;
  textEdit?: TextEdit | { insert: lsp.Range; replace: lsp.Range; newText: string };
  additionalTextEdits?: TextEdit[];
};
type Diagnostic = { range: lsp.Range; severity?: number; message: string; tags?: number[] };
type Report = { kind?: string; items?: Diagnostic[] };
type Signature = {
  label: string;
  documentation?: Markup;
  activeParameter?: number;
  parameters?: { label: string | [number, number]; documentation?: Markup }[];
};
type SignatureHelp = { signatures?: Signature[]; activeSignature?: number; activeParameter?: number };
type Hover = { contents?: Markup; range?: lsp.Range };
type Issue = { message: string; error: boolean; minor: boolean };

export type Problem = { from: number; line: number; message: string; error: boolean };

export type ClientOptions = {
  name: string;
  diagnose: boolean;
  report: (list: Problem[] | null) => void;
  fallback: (context: CompletionContext) => CompletionResult | null;
  paint: (code: string, into: HTMLElement) => void;
};

const KINDS = [
  "text", "text", "method", "function", "class", "property", "variable", "class", "interface", "namespace", "property", "constant",
  "constant", "enum", "keyword", "text", "constant", "text", "variable", "namespace", "enum", "constant", "class", "property",
  "keyword", "type",
];
const TRIGGERS = [".", ":", '"', "'"];
const PROBLEM_LIMIT = 60;
const CALL = /^([^$()]*)\((\$\d|\$\{\d\})?\)(?:\$0|\$\{0\})?$/;

const toPosition = (doc: Text, pos: number): lsp.Position => {
  const line = doc.lineAt(pos);
  return { line: line.number - 1, character: pos - line.from };
};

const toOffset = (doc: Text, position: lsp.Position) => {
  if (position.line >= doc.lines) return doc.length;
  const line = doc.line(position.line + 1);
  return Math.min(line.to, line.from + position.character);
};

function plain(markup: Markup | undefined): string {
  if (!markup) return "";
  if (typeof markup === "string") return markup;
  if (Array.isArray(markup)) return markup.map(plain).filter(Boolean).join("\n\n");
  return markup.language ? "```" + markup.language + "\n" + markup.value + "\n```" : markup.value;
}

function inline(text: string, into: HTMLElement) {
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\([^)]*\)/g;
  let last = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match.index > last) into.append(text.slice(last, match.index));
    if (match[1] !== undefined || match[2] !== undefined) {
      const node = document.createElement(match[1] !== undefined ? "code" : "strong");
      node.textContent = match[1] ?? match[2];
      into.append(node);
    } else {
      into.append(match[3]);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) into.append(text.slice(last));
}

function prose(chunk: string, into: HTMLElement) {
  const flush = (text: string) => {
    if (!text) return;
    const node = document.createElement("p");
    inline(text.replace(/ -- /g, ": "), node);
    into.append(node);
  };
  for (const block of chunk.split(/\n\s*\n/)) {
    let text = "";
    for (const raw of block.split("\n")) {
      const line = raw.trim();
      if (!line || /^-{3,}$/.test(line)) continue;
      if (/^(?:[-*] |@)/.test(line)) {
        flush(text);
        text = line.replace(/^[-*] /, "");
      } else {
        text += (text ? " " : "") + line;
      }
    }
    flush(text);
  }
}

function render(source: string, paint: ClientOptions["paint"]) {
  const box = document.createElement("div");
  box.className = "cm-doc";
  const text = source.replace(/<!--[\s\S]*?-->/g, "").replace(/<\/?code>/g, "`");
  const fence = /```[^\n]*\n([\s\S]*?)```/g;
  let last = 0;
  for (let match = fence.exec(text); match; match = fence.exec(text)) {
    prose(text.slice(last, match.index), box);
    const code = document.createElement("pre");
    code.className = "cm-doc-code";
    paint(match[1].replace(/\s+$/, ""), code);
    box.append(code);
    last = fence.lastIndex;
  }
  prose(text.slice(last), box);
  return box;
}

function signatureParts(help: SignatureHelp, paint: ClientOptions["paint"]) {
  const signature = help.signatures?.[help.activeSignature ?? 0];
  if (!signature) return null;
  const index = signature.activeParameter ?? help.activeParameter ?? 0;
  const parameter = signature.parameters?.[index];
  const label = document.createElement("pre");
  label.className = "cm-doc-code cm-signature";
  let from = -1;
  let to = -1;
  if (parameter) {
    if (typeof parameter.label === "string") {
      from = signature.label.indexOf(parameter.label);
      to = from < 0 ? -1 : from + parameter.label.length;
    } else {
      [from, to] = parameter.label;
    }
  }
  if (from >= 0 && to > from) {
    const active = document.createElement("b");
    active.textContent = signature.label.slice(from, to);
    label.append(signature.label.slice(0, from), active, signature.label.slice(to));
  } else {
    label.textContent = signature.label;
  }
  const notes = plain(parameter?.documentation).trim() || plain(signature.documentation).trim();
  return notes ? [label, ...render(notes, paint).childNodes] : [label];
}

function marks(doc: Text, list: Diagnostic[]) {
  const out: Range<Decoration>[] = [];
  for (const item of list) {
    let from = toOffset(doc, item.range.start);
    let to = toOffset(doc, item.range.end);
    const line = doc.lineAt(from);
    if (to > line.to) to = line.to;
    if (to <= from) {
      if (from < line.to) to = from + 1;
      else if (from > line.from) from -= 1;
      else continue;
    }
    const error = item.severity === 1;
    const level = error ? "error" : item.tags?.includes(1) ? "faded" : item.tags?.includes(2) ? "struck" : "warning";
    const issue: Issue = { message: item.message, error, minor: level === "faded" || level === "struck" };
    out.push(Decoration.mark({ class: `cm-issue cm-issue-${level}`, issue }).range(from, to));
  }
  return out;
}

const setIssues = StateEffect.define<Range<Decoration>[] | null>();
const issues = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setIssues)) return Decoration.set(effect.value ?? [], true);
    return tr.docChanged ? value.map(tr.changes) : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const checked = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setIssues)) return effect.value !== null;
    return value;
  },
});

function collect(view: EditorView): Problem[] {
  const list: Problem[] = [];
  const doc = view.state.doc;
  view.state.field(issues).between(0, doc.length, (from, _to, value) => {
    const issue = value.spec.issue as Issue;
    if (issue.minor) return;
    list.push({ from, line: doc.lineAt(from).number, message: issue.message, error: issue.error });
    if (list.length >= PROBLEM_LIMIT) return false;
  });
  return list;
}

export function showIssue(view: EditorView, from: number) {
  const length = view.state.doc.length;
  const hit = { from: Math.min(from, length), to: Math.min(from, length) };
  view.state.field(issues, false)?.between(hit.from, hit.from, (start, end, value) => {
    if ((value.spec.issue as Issue).minor) return;
    hit.from = start;
    hit.to = end;
    return false;
  });
  view.dispatch({
    selection: { anchor: hit.from, head: hit.to },
    effects: EditorView.scrollIntoView(hit.from, { y: "center" }),
    userEvent: "select",
  });
  view.focus();
}

const setHint = StateEffect.define<Tooltip | null>();
const hint = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setHint)) return effect.value;
    if (!value || !tr.docChanged) return value;
    const pos = tr.changes.mapPos(value.pos);
    return pos === value.pos ? value : { ...value, pos };
  },
  provide: (field) => showTooltip.from(field),
});

function escaped(doc: Text, origin: number, head: number) {
  if (head < origin || head - origin > 4000) return true;
  let depth = 0;
  const text = doc.sliceString(origin, head);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 40) depth++;
    else if (code === 41 && depth-- === 0) return true;
  }
  return false;
}

const rank = (sort?: string) => {
  const order = sort ? Number.parseInt(sort[0], 36) : Number.NaN;
  return Number.isNaN(order) ? 0 : Math.max(-90, Math.min(90, (4 - order) * 14));
};

const template = (text: string) => text.replace(/\$\{0\}|\$0/g, () => "${}").replace(/\$(\d+)/g, (_all, index) => "${" + index + "}");

export function languageClient(options: ClientOptions) {
  let current: lsp.Doc | null = null;

  function accept(view: EditorView, item: Item, text: string, from: number, to: number) {
    const doc = view.state.doc;
    const edit = item.textEdit;
    const range = edit && ("range" in edit ? edit.range : edit.replace);
    const start = range ? Math.min(from, toOffset(doc, range.start)) : from;
    const extra = (item.additionalTextEdits ?? [])
      .map((entry) => ({ from: toOffset(doc, entry.range.start), to: toOffset(doc, entry.range.end), insert: entry.newText }))
      .filter((entry) => entry.to <= start);
    const write = (insert: string) => {
      const changes = view.state.changes([...extra, { from: start, to, insert }]);
      view.dispatch({ changes, selection: { anchor: changes.mapPos(to, 1) }, userEvent: "input.complete", scrollIntoView: true });
    };
    if (item.insertTextFormat !== 2) return write(text);
    const call = CALL.exec(text);
    if (!call) {
      snippet(template(text))(view, null, start, to);
      if (extra.length) view.dispatch({ changes: extra, userEvent: "input.complete" });
      return;
    }
    if (doc.sliceString(to, to + 1) === "(") return write(call[1]);
    if (!call[2]) return write(`${call[1]}()`);
    write(call[1]);
    const bracket = insertBracket(view.state, "(");
    view.dispatch(bracket ?? view.state.replaceSelection("("));
  }

  function option(item: Item): Completion {
    const text = (item.textEdit?.newText ?? item.insertText ?? item.label) || item.label;
    const simple = item.insertTextFormat !== 2 && !item.textEdit && !item.additionalTextEdits?.length && text === item.label;
    const notes = plain(item.documentation).trim();
    return {
      label: item.label,
      detail: item.detail,
      type: KINDS[item.kind ?? 0] ?? "text",
      boost: rank(item.sortText),
      info: notes ? () => render(notes, options.paint) : undefined,
      apply: simple ? undefined : (view, _completion, from, to) => accept(view, item, text, from, to),
    };
  }

  async function complete(context: CompletionContext): Promise<CompletionResult | null> {
    const target = current;
    if (!target || !lsp.usable(target)) return options.fallback(context);
    const { state, pos } = context;
    const word = context.matchBefore(/\w*/);
    const from = word ? word.from : pos;
    const before = state.sliceDoc(from - 1, from);
    const trigger = TRIGGERS.includes(before);
    if (!context.explicit && from === pos && !trigger) return null;
    if (word && /^\d/.test(word.text)) return null;
    const call = lsp.ask<Item[] | { items?: Item[] }>("textDocument/completion", {
      textDocument: { uri: target.uri },
      position: toPosition(state.doc, pos),
      context: trigger && from === pos ? { triggerKind: 2, triggerCharacter: before } : { triggerKind: 1 },
    });
    context.addEventListener("abort", () => lsp.drop(call.id));
    const result = await call.reply;
    if (context.aborted || !result) return null;
    const items = Array.isArray(result) ? result : result.items;
    if (!items?.length) return null;
    return { from, options: items.map(option), validFor: /^\w*$/ };
  }

  const session = ViewPlugin.fromClass(
    class {
      doc: lsp.Doc;
      alive = true;
      pulling = 0;
      signing = 0;
      ticket = 0;
      panel: HTMLElement | null = null;

      constructor(readonly view: EditorView) {
        this.doc = lsp.attach(options.name, () => view.state.doc.toString(), {
          ready: () => this.pull(120),
          quiet: () => this.clear(),
          refresh: () => this.refresh(),
        });
        current = this.doc;
        options.report(view.state.field(checked) ? collect(view) : null);
        if (view.state.field(hint)) setTimeout(() => this.alive && view.dispatch({ effects: setHint.of(null) }));
      }

      update(update: ViewUpdate) {
        if (update.docChanged) {
          const edits: lsp.Edit[] = [];
          const before = update.startState.doc;
          update.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
            edits.push({ range: { start: toPosition(before, from), end: toPosition(before, to) }, text: inserted.toString() });
          });
          lsp.change(this.doc, edits.reverse());
          this.pull(450);
        }
        if (update.docChanged || update.selectionSet) {
          lsp.touch();
          const head = update.state.selection.main.head;
          const before = update.state.sliceDoc(head - 1, head);
          const typed = (before === "(" || before === ",") && update.transactions.some((tr) => tr.isUserEvent("input"));
          if (typed || this.panel) {
            clearTimeout(this.signing);
            this.signing = window.setTimeout(() => this.sign(typed ? before : undefined), 70);
          }
        }
        if (update.focusChanged && !update.view.hasFocus) setTimeout(() => this.unsign());
      }

      pull(delay: number) {
        clearTimeout(this.pulling);
        if (!options.diagnose) return;
        this.pulling = window.setTimeout(async () => {
          if (!this.alive || !lsp.usable(this.doc)) return;
          const version = this.doc.version;
          const report = await lsp.ask<Report>("textDocument/diagnostic", { textDocument: { uri: this.doc.uri } }).reply;
          if (!this.alive || !report || report.kind !== "full" || version !== this.doc.version || !lsp.usable(this.doc)) return;
          this.view.dispatch({ effects: setIssues.of(marks(this.view.state.doc, report.items ?? [])) });
          options.report(collect(this.view));
        }, delay);
      }

      async sign(character?: string) {
        if (!this.alive) return;
        if (!lsp.usable(this.doc)) return this.unsign();
        const state = this.view.state;
        const head = state.selection.main.head;
        const origin = this.panel && state.field(hint)?.pos;
        if (typeof origin === "number" && !character && escaped(state.doc, origin, head)) return this.unsign();
        const call = lsp.ask<SignatureHelp>("textDocument/signatureHelp", {
          textDocument: { uri: this.doc.uri },
          position: toPosition(state.doc, head),
          context: { triggerKind: character ? 2 : 3, triggerCharacter: character, isRetrigger: !!this.panel },
        });
        this.ticket = call.id;
        const help = await call.reply;
        if (!this.alive || this.ticket !== call.id) return;
        const parts = help && signatureParts(help, options.paint);
        if (!parts) return this.unsign();
        if (this.panel) return this.panel.replaceChildren(...parts);
        const panel = document.createElement("div");
        panel.className = "cm-lsp";
        panel.append(...parts);
        this.panel = panel;
        this.view.dispatch({ effects: setHint.of({ pos: head, above: true, create: () => ({ dom: panel }) }) });
      }

      unsign() {
        clearTimeout(this.signing);
        this.ticket = 0;
        if (!this.panel) return false;
        this.panel = null;
        if (this.alive) this.view.dispatch({ effects: setHint.of(null) });
        return true;
      }

      refresh() {
        if (this.alive && completionStatus(this.view.state)) startCompletion(this.view);
      }

      clear() {
        clearTimeout(this.pulling);
        this.unsign();
        if (!this.alive) return;
        this.view.dispatch({ effects: setIssues.of(null) });
        options.report(null);
      }

      destroy() {
        this.alive = false;
        clearTimeout(this.pulling);
        clearTimeout(this.signing);
        lsp.detach(this.doc);
        if (current === this.doc) current = null;
      }
    },
  );

  const hover = hoverTooltip(
    async (view, pos) => {
      const found: Issue[] = [];
      view.state.field(issues).between(pos, pos, (_from, _to, value) => {
        found.push(value.spec.issue as Issue);
      });
      const word = view.state.wordAt(pos);
      const target = current;
      let info: Hover | null = null;
      if (word && target && lsp.enabled() && document.hasFocus() && (await lsp.settle(target, 1500))) {
        const position = toPosition(view.state.doc, Math.min(pos, view.state.doc.length));
        info = await lsp.ask<Hover>("textDocument/hover", { textDocument: { uri: target.uri }, position }).reply;
      }
      const body = plain(info?.contents).trim();
      if (!body && !found.length) return null;
      const doc = view.state.doc;
      const start = info?.range ? toOffset(doc, info.range.start) : (word?.from ?? pos);
      const end = info?.range ? toOffset(doc, info.range.end) : (word?.to ?? pos);
      return {
        pos: Math.min(start, doc.length),
        end: Math.min(Math.max(start, end), doc.length),
        above: true,
        create: () => {
          const dom = document.createElement("div");
          dom.className = "cm-lsp";
          for (const issue of found) {
            const row = document.createElement("div");
            row.className = issue.error ? "cm-lsp-issue cm-lsp-error" : "cm-lsp-issue";
            row.textContent = issue.message;
            dom.append(row);
          }
          if (body) dom.append(render(body, options.paint));
          return { dom };
        },
      };
    },
    { hoverTime: 340, hideOnChange: true },
  );

  const extension = [
    issues,
    checked,
    hint,
    session,
    hover,
    keymap.of([{ key: "Escape", run: (view) => view.plugin(session)?.unsign() ?? false }]),
  ];
  return { extension, complete };
}
