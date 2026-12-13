#!/usr/bin/env python3

import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROBLOX = HERE / "roblox.d.luau"
OPIUMWARE = HERE / "opiumware.d.luau"
NAMES = HERE.parent.parent / "src" / "lib" / "opium-globals.ts"
TARGET = HERE.parent / "lsp" / "globalTypes.d.luau"

BEGIN = "-- BEGIN merged executor environment types"
END = "-- END merged executor environment types"

KEEP = {"AnyFunction"}
ALIASES = {"tramp_call": "trampoline_call", "trampcall": "trampoline_call"}
REWRITES = [
    ("declare game: typeof(game) & ExtraDataModel", "declare game: DataModel & ExtraDataModel"),
    ("declare function dofile<R...>(path: string, chunkname: string?): R...", "declare function dofile(path: string, chunkname: string?): ...any"),
    ("dofile: <R...>(path: string, chunkname: string?) -> R...,", "dofile: (path: string, chunkname: string?) -> ...any,"),
    ("Wait: <R...>(self: OpiumwareSignal) -> R...,", "Wait: (self: OpiumwareSignal) -> ...any,"),
    ("wait: <R...>(self: OpiumwareSignal) -> R...,", "wait: (self: OpiumwareSignal) -> ...any,"),
]

START = re.compile(
    r"^(?:(?:export\s+)?type\s+(?P<alias>[A-Za-z_]\w*)"
    r"|declare\s+(?:extern\s+type|class)\s+(?P<extern>[A-Za-z_]\w*)"
    r"|declare\s+function\s+(?P<function>[A-Za-z_]\w*)"
    r"|declare\s+(?P<value>[A-Za-z_]\w*)\s*:)"
)
TARGETED = re.compile(r"^declare\s+[A-Za-z_]\w*\s*:\s*typeof\(([A-Za-z_]\w*)\)\s*$")
COMMENT = re.compile(r"^--\[(=*)\[")


def starts(line):
    return bool(START.match(line)) or line.startswith("--")


def parse(text):
    lines = text.split("\n")
    items = []
    doc = []
    index = 0

    def flush():
        nonlocal doc
        if doc:
            items.append({"kind": "raw", "name": "", "doc": [], "body": doc})
            doc = []

    while index < len(lines):
        line = lines[index]
        block = COMMENT.match(line)
        if block:
            close = "]" + block.group(1) + "]"
            end = index
            while close not in lines[end][block.end() if end == index else 0:] and end + 1 < len(lines):
                end += 1
            doc.extend(lines[index:end + 1])
            index = end + 1
            continue
        if line.startswith("--#"):
            flush()
            items.append({"kind": "raw", "name": "", "doc": [], "body": [line]})
            index += 1
            continue
        if line.startswith("--"):
            doc.append(line)
            index += 1
            continue
        found = START.match(line)
        if not found:
            flush()
            items.append({"kind": "raw", "name": "", "doc": [], "body": [line]})
            index += 1
            continue
        end = index + 1
        while end < len(lines):
            ahead = end
            while ahead < len(lines) and not lines[ahead].strip():
                ahead += 1
            if ahead == len(lines) or starts(lines[ahead]):
                break
            end = ahead + 1
        kind = "type" if found.group("alias") or found.group("extern") else "global"
        name = found.group("alias") or found.group("extern") or found.group("function") or found.group("value")
        items.append({"kind": kind, "name": name, "doc": doc, "body": lines[index:end]})
        doc = []
        index = end
    flush()
    return items


def members(text, name):
    found = set()
    while name:
        block = re.search(rf"^declare (?:extern type|class) {name}(?: extends (\w+))?(?: with)?\n(.*?)^end", text, re.MULTILINE | re.DOTALL)
        if not block:
            break
        found.update(re.findall(r"^\s+(?:function )?([A-Za-z_]\w*)\s*[:(]", block.group(2), re.MULTILINE))
        name = block.group(1)
    return found


def names(items, kind):
    return {item["name"] for item in items if item["kind"] == kind}


def render(items):
    out = []
    for item in items:
        out.extend(item["doc"])
        out.extend(item["body"])
    return out


def squeeze(lines):
    out = []
    for line in lines:
        if not line.strip() and out and not out[-1].strip():
            continue
        out.append(line)
    return out


def main():
    roblox = ROBLOX.read_text(encoding="utf-8")
    opiumware = OPIUMWARE.read_text(encoding="utf-8")
    listed = re.findall(r'"([^"]+)"', NAMES.read_text(encoding="utf-8"))

    base, environment = roblox.split(BEGIN, 1)
    environment = environment.split(END, 1)[0]
    base_items = parse(base)
    fork = parse(environment.strip("\n"))

    for old, new in REWRITES:
        if old not in opiumware:
            sys.exit(f"missing rewrite target: {old}")
        opiumware = opiumware.replace(old, new)
    for name in sorted(names(parse(opiumware), "type") & names(base_items, "type")):
        opiumware = re.sub(rf"\b{name}\b", f"Opiumware{name}", opiumware)

    fork_types = names(fork, "type")
    own = [item for item in parse(opiumware) if not (item["kind"] == "type" and item["name"] in KEEP & fork_types)]
    inherited = members(base, "DataModel")
    for item in own:
        if item["kind"] == "type" and item["name"] == "ExtraDataModel":
            item["body"] = [line for line in item["body"] if not ((field := re.match(r"\s+([A-Za-z_]\w*):", line)) and field.group(1) in inherited)]
    taken = {(item["kind"], item["name"]) for item in own if item["kind"] != "raw"}
    docs = {(item["kind"], item["name"]): item["doc"] for item in fork if item["kind"] != "raw" and item["doc"]}

    for item in own:
        if item["kind"] == "raw" or item["doc"]:
            continue
        borrowed = docs.get((item["kind"], item["name"]))
        target = TARGETED.match(item["body"][0]) if len(item["body"]) == 1 else None
        if borrowed:
            item["doc"] = borrowed
        elif target:
            item["doc"] = [f"-- Alias for {target.group(1)}."]

    split = next((position for position, item in enumerate(fork) if item["body"] and item["body"][0].startswith("--#region")), 0)
    known = set(listed)
    rest = [item for item in fork[split:] if (item["kind"], item["name"]) not in taken and (item["kind"] != "global" or item["name"] in known)]

    declared = names(base_items, "global") | names(own, "global") | names(rest, "global")
    listing = re.search(r"^export type RobloxEnvironment = \{(.*?)^\}", environment, re.MULTILINE | re.DOTALL)
    builtin = set(re.findall(r"^    ([A-Za-z_]\w*): ", listing.group(1), re.MULTILINE)) if listing else set()
    extras = []
    for name in listed:
        if name in declared or name in builtin:
            continue
        target = ALIASES.get(name)
        if target and target in declared:
            extras.extend([f"-- Alias for {target}.", f"declare {name}: typeof({target})"])
        else:
            extras.append(f"declare function {name}(...: any): ...any")
        declared.add(name)

    lines = render(fork[:split])
    lines += ["--#region Opiumware"] + render(own) + ["--#endregion", ""]
    lines += render(rest)
    if extras:
        lines += ["", "--#region Opiumware extras"] + extras + ["--#endregion"]

    merged = base.rstrip() + "\n\n" + BEGIN + "\n" + "\n".join(squeeze(lines)).strip("\n") + "\n" + END + "\n"
    TARGET.write_text(merged, encoding="utf-8")

    missing = [name for name in listed if name not in declared and name not in builtin]
    print(f"{TARGET.name}: {len(merged)} bytes, {len(taken)} Opiumware declarations, {len(extras)} extra lines, {len(missing)} names missing")
    if missing:
        sys.exit("undeclared: " + ", ".join(missing))


if __name__ == "__main__":
    main()
