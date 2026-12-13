import { EditorState, Compartment, Prec, type Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightSpecialChars,
  tooltips,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  StreamLanguage,
  HighlightStyle,
  syntaxHighlighting,
  indentOnInput,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentUnit,
  type StreamParser,
} from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import {
  acceptCompletion,
  autocompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
  type Completion,
  type CompletionContext,
} from "@codemirror/autocomplete";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { tags as t, highlightCode } from "@lezer/highlight";
import { opiumGlobals } from "./opium-globals";
import { languageClient, showIssue, type Problem } from "./lsp-editor";

const opiumSet = new Set(opiumGlobals);

const builtinSet = new Set([
  "print", "warn", "error", "assert", "pairs", "ipairs", "next", "select", "type", "typeof", "tostring", "tonumber",
  "pcall", "xpcall", "require", "setmetatable", "getmetatable", "rawget", "rawset", "rawequal", "unpack",
  "string", "table", "math", "coroutine", "os", "debug", "utf8", "bit32", "buffer", "task",
  "game", "workspace", "script", "wait", "spawn", "delay", "tick", "time",
]);

const baseLua = lua as StreamParser<unknown>;

const luau: StreamParser<unknown> = {
  ...baseLua,
  name: "luau",
  token(stream, state) {
    const style = baseLua.token(stream, state);
    if (style !== "variable" && style !== "builtin") return style;
    let word = stream.current();
    const split = word.search(/[.:]/);
    if (split > 0) {
      stream.backUp(word.length - split);
      word = stream.current();
    }
    const before = stream.string.charAt(stream.start - 1);
    const member = before === "." || before === ":";
    const call = stream.match(/^\s*[({"']/, false);
    if (!member && opiumSet.has(word)) return "variable-2";
    if (!member && builtinSet.has(word)) return "builtin";
    if (call) return "variableName.function";
    if (member) return "property";
    return "variable";
  },
};

const highlight = HighlightStyle.define([
  { tag: t.keyword, color: "var(--syn-keyword)", fontWeight: "560" },
  { tag: t.string, color: "var(--syn-string)" },
  { tag: t.special(t.string), color: "var(--syn-string)" },
  { tag: t.number, color: "var(--syn-number)" },
  { tag: t.comment, color: "var(--syn-comment)", fontStyle: "italic" },
  { tag: t.standard(t.variableName), color: "var(--syn-global)" },
  { tag: t.special(t.variableName), color: "var(--syn-special)" },
  { tag: t.function(t.variableName), color: "var(--syn-function)" },
  { tag: t.propertyName, color: "var(--syn-property)" },
  { tag: t.variableName, color: "var(--syn-variable)" },
  { tag: t.operator, color: "var(--syn-operator)" },
]);

const theme = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "transparent",
      color: "var(--code-text)",
    },
    ".cm-scroller": {
      fontFamily: "var(--mono)",
      fontVariantLigatures: "none",
      letterSpacing: "-0.01em",
      lineHeight: "1.7",
      overflow: "auto",
    },
    ".cm-content": {
      padding: "10px 0 40vh",
      caretColor: "var(--text)",
    },
    ".cm-line": {
      padding: "0 18px 0 6px",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeft: "2px solid var(--text)",
      marginLeft: "-1px",
    },
    "&.cm-focused .cm-cursor": {
      transition: "left 0.08s cubic-bezier(0.22, 1, 0.36, 1), top 0.08s cubic-bezier(0.22, 1, 0.36, 1)",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "rgb(var(--ink) / 0.14) !important",
    },
    ".cm-activeLine": {
      backgroundColor: "rgb(var(--ink) / 0.028)",
    },
    ".cm-gutters": {
      backgroundColor: "transparent",
      color: "var(--code-gutter)",
      border: "none",
      paddingLeft: "10px",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      minWidth: "30px",
      padding: "0 10px 0 4px",
      fontVariantNumeric: "tabular-nums",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "transparent",
      color: "var(--code-gutter-active)",
    },
    ".cm-foldGutter .cm-gutterElement": {
      color: "var(--code-fold)",
      padding: "0 4px",
      transition: "color 0.2s",
    },
    ".cm-foldGutter .cm-gutterElement:hover": {
      color: "var(--code-text)",
    },
    ".cm-matchingBracket": {
      backgroundColor: "rgb(var(--ink) / 0.1)",
      outline: "0.5px solid rgb(var(--ink) / 0.25)",
      borderRadius: "3px",
    },
    ".cm-selectionMatch": {
      backgroundColor: "rgb(var(--ink) / 0.07)",
      borderRadius: "3px",
    },
    ".cm-searchMatch": {
      backgroundColor: "rgb(var(--ink) / 0.12)",
      outline: "0.5px solid rgb(var(--ink) / 0.3)",
      borderRadius: "3px",
    },
    ".cm-searchMatch-selected": {
      backgroundColor: "rgb(var(--ink) / 0.26)",
    },
    ".cm-panels": {
      backgroundColor: "var(--surface-float)",
      color: "var(--code-text)",
      borderTop: "0.5px solid rgb(var(--ink) / 0.08)",
    },
    ".cm-panels.cm-panels-top": {
      borderBottom: "0.5px solid rgb(var(--ink) / 0.08)",
      borderTop: "none",
    },
    ".cm-panel.cm-search": {
      padding: "8px 12px",
      fontFamily: "var(--font)",
      fontSize: "12px",
    },
    ".cm-panel.cm-search input, .cm-panel.cm-search button": {
      fontFamily: "var(--font)",
      fontSize: "12px",
      borderRadius: "6px",
    },
    ".cm-textfield": {
      backgroundColor: "rgb(var(--ink) / 0.06)",
      border: "0.5px solid rgb(var(--ink) / 0.1)",
      color: "var(--code-text)",
      padding: "3px 7px",
    },
    ".cm-button": {
      backgroundImage: "none",
      backgroundColor: "rgb(var(--ink) / 0.08)",
      border: "none",
      color: "var(--code-text)",
      padding: "3px 9px",
    },
    ".cm-tooltip": {
      backgroundColor: "var(--surface-float)",
      border: "none",
      borderRadius: "10px",
      boxShadow: "var(--shadow-float)",
      backdropFilter: "var(--code-blur, none)",
      overflow: "hidden",
    },
    ".cm-tooltip.cm-tooltip-autocomplete": {
      overflow: "visible",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul": {
      fontFamily: "var(--mono)",
      fontSize: "12px",
      maxHeight: "260px",
      maxWidth: "min(360px, 90vw)",
      padding: "4px",
      borderRadius: "10px",
    },
    ".cm-tooltip-autocomplete > ul > li": {
      padding: "3px 8px !important",
      borderRadius: "6px",
      lineHeight: "1.6",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
      backgroundColor: "rgb(var(--ink) / 0.12)",
      color: "var(--text)",
    },
    ".cm-completionIcon": {
      opacity: "0.7",
      width: "1.1em",
    },
    ".cm-completionDetail": {
      display: "inline-block",
      maxWidth: "30ch",
      marginLeft: "10px",
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
      verticalAlign: "bottom",
      fontStyle: "normal",
      opacity: "0.5",
      fontFamily: "var(--font)",
      fontSize: "11px",
    },
    ".cm-tooltip.cm-completionInfo": {
      width: "max-content",
      maxWidth: "260px",
      margin: "0 6px",
      padding: "9px 12px",
      backgroundColor: "var(--surface-solid)",
      backdropFilter: "none",
    },
    ".cm-lsp": {
      maxWidth: "min(440px, 72vw)",
      maxHeight: "240px",
      padding: "9px 12px",
      overflowY: "auto",
    },
    ".cm-lsp, .cm-doc": {
      display: "grid",
      gridTemplateColumns: "minmax(0, 1fr)",
      gap: "6px",
      fontFamily: "var(--font)",
      fontSize: "12px",
      lineHeight: "1.5",
      color: "rgb(var(--ink) / 0.72)",
    },
    ".cm-doc p": {
      margin: "0",
      overflowWrap: "anywhere",
    },
    ".cm-doc-code": {
      margin: "0",
      fontFamily: "var(--mono)",
      fontSize: "12px",
      lineHeight: "1.6",
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
      color: "var(--code-text)",
    },
    ".cm-doc code": {
      fontFamily: "var(--mono)",
      fontSize: "11.5px",
      color: "var(--code-text)",
    },
    ".cm-signature": {
      color: "rgb(var(--ink) / 0.5)",
    },
    ".cm-signature b": {
      color: "var(--text)",
      fontWeight: "600",
    },
    ".cm-lsp-issue": {
      color: "var(--text)",
      overflowWrap: "anywhere",
    },
    ".cm-lsp-error": {
      color: "var(--danger)",
    },
    ".cm-issue-error": {
      textDecoration: "underline wavy var(--danger)",
      textDecorationSkipInk: "none",
      textUnderlineOffset: "3px",
    },
    ".cm-issue-warning": {
      textDecoration: "underline wavy rgb(var(--ink) / 0.4)",
      textDecorationSkipInk: "none",
      textUnderlineOffset: "3px",
    },
    ".cm-issue-faded": {
      opacity: "0.5",
    },
    ".cm-issue-struck": {
      textDecoration: "underline dotted rgb(var(--ink) / 0.4)",
      textDecorationSkipInk: "none",
      textUnderlineOffset: "3px",
    },
    ".cm-completionMatchedText": {
      textDecoration: "none",
      fontWeight: "700",
    },
  },
);

const luaKeywords = ["and", "break", "do", "else", "elseif", "end", "false", "for", "function", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while", "continue", "export", "type"];

const robloxGlobals = [
  "game", "workspace", "script", "Instance", "Vector3", "Vector2", "CFrame", "UDim", "UDim2", "Color3", "BrickColor",
  "Enum", "task", "wait", "spawn", "delay", "tick", "time", "typeof", "print", "warn", "error", "assert", "pcall", "xpcall",
  "pairs", "ipairs", "next", "select", "tostring", "tonumber", "type", "rawget", "rawset", "rawequal", "setmetatable",
  "getmetatable", "require", "unpack", "table", "string", "math", "coroutine", "os", "debug", "utf8", "bit32", "buffer",
  "TweenInfo", "Ray", "RaycastParams", "NumberRange", "NumberSequence", "ColorSequence", "Region3", "Random", "DateTime",
];

const options: Completion[] = [
  ...luaKeywords.map((label) => ({ label, type: "keyword", boost: -1 })),
  ...robloxGlobals.map((label) => ({ label, type: "variable", detail: "luau" })),
  ...opiumGlobals.map((label) => ({ label, type: "function", detail: "opiumware" })),
];

const services = ["Players", "ReplicatedStorage", "RunService", "UserInputService", "TweenService", "Workspace", "Lighting", "HttpService", "TeleportService", "StarterGui", "CoreGui", "Debris", "SoundService", "MarketplaceService", "VirtualInputManager", "GuiService", "TextChatService"];

function luauCompletions(context: CompletionContext) {
  const service = context.matchBefore(/GetService\(\s*["'][\w]*/);
  if (service) {
    const quote = service.text.search(/["']/);
    return {
      from: service.from + quote + 1,
      options: services.map((label) => ({ label, type: "class", detail: "service" })),
      validFor: /^\w*$/,
    };
  }
  const word = context.matchBefore(/[\w]+/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const prev = context.state.sliceDoc(word.from - 1, word.from);
  if (prev === "." || prev === ":") return null;
  return { from: word.from, options, validFor: /^\w*$/ };
}

const luauLanguage = StreamLanguage.define(luau);

export type EditorHandles = {
  onChange: (text: string) => void;
  onRun: () => void;
  onSave: () => void;
};

export type EditorPrefs = { fontSize: number; wrap: boolean; lineNumbers: boolean };

export const compartments = {
  font: new Compartment(),
  wrap: new Compartment(),
  gutter: new Compartment(),
};

export const fontExt = (size: number) =>
  EditorView.theme({ ".cm-scroller": { fontSize: `${size}px` } });
export const wrapExt = (on: boolean) => (on ? EditorView.lineWrapping : []);
export const gutterExt = (on: boolean): Extension => (on ? [lineNumbers(), highlightActiveLineGutter(), foldGutter({ openText: "▾", closedText: "▸" })] : []);

function tooltipSpace(view: EditorView) {
  const box = view.dom.getBoundingClientRect();
  return { top: box.top + 6, left: box.left + 8, bottom: box.bottom - 6, right: box.right - 8 };
}

type Box = { top: number; left: number; bottom: number; right: number };

function positionInfo(_view: EditorView, list: Box, option: Box, info: Box, space: Box) {
  const width = info.right - info.left + 14;
  const height = info.bottom - info.top;
  const left = list.left - space.left;
  const right = space.right - list.right;
  const before = right < width && left > right;
  if ((before ? left : right) < width) return { style: "visibility: hidden" };
  const top = Math.max(space.top, Math.min(option.top, space.bottom - height)) - list.top;
  return { style: `top: ${top}px`, class: before ? "cm-completionInfo-left" : "cm-completionInfo-right" };
}

function paint(code: string, into: HTMLElement) {
  highlightCode(
    code,
    luauLanguage.parser.parse(code),
    highlight,
    (text, classes) => {
      if (!classes) return into.append(text);
      const span = document.createElement("span");
      span.className = classes;
      span.textContent = text;
      into.append(span);
    },
    () => into.append("\n"),
  );
}

export type EditorLink = { name: string; diagnose: boolean; report: (list: Problem[] | null) => void };

export function createState(doc: string, prefs: EditorPrefs, handles: EditorHandles, link: EditorLink | null = null) {
  const client = link ? languageClient({ ...link, fallback: luauCompletions, paint }) : null;
  return EditorState.create({
    doc,
    extensions: [
      Prec.highest(
        keymap.of([
          { key: "Mod-Enter", run: () => (handles.onRun(), true) },
          { key: "Mod-r", run: () => (handles.onRun(), true) },
          { key: "Mod-s", run: () => (handles.onSave(), true) },
          { key: "Tab", run: acceptCompletion },
        ]),
      ),
      compartments.gutter.of(gutterExt(prefs.lineNumbers)),
      compartments.font.of(fontExt(prefs.fontSize)),
      compartments.wrap.of(wrapExt(prefs.wrap)),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      indentUnit.of("\t"),
      EditorState.tabSize.of(4),
      syntaxHighlighting(highlight),
      bracketMatching(),
      closeBrackets(),
      autocompletion({ override: [client ? client.complete : luauCompletions], icons: true, activateOnTypingDelay: 60, positionInfo }),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      luauLanguage,
      theme,
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
      client ? client.extension : [],
      tooltips({ tooltipSpace }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) handles.onChange(update.state.doc.toString());
      }),
    ],
  });
}

export function createView(parent: HTMLElement, state: EditorState) {
  return new EditorView({ state, parent });
}

const previewTheme = EditorView.theme({
  ".cm-content": { padding: "12px 0 24px" },
});

export function createPreview(parent: HTMLElement, doc: string, prefs: Omit<EditorPrefs, "lineNumbers">) {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        lineNumbers(),
        compartments.font.of(fontExt(prefs.fontSize)),
        compartments.wrap.of(wrapExt(prefs.wrap)),
        highlightSpecialChars(),
        syntaxHighlighting(highlight),
        luauLanguage,
        theme,
        previewTheme,
      ],
    }),
  });
}

export { EditorView, EditorState, showIssue };
export type { Problem };
