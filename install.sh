#!/bin/bash
# Mko ware installer. Rebuilds your installed Opiumware as Mko ware.app.
# Usage: curl -fsSL https://raw.githubusercontent.com/Alphafv/mko-ware/main/install.sh | bash
set -euo pipefail

REPO="Alphafv/mko-ware"
KIT_ZIP="https://github.com/$REPO/releases/latest/download/Mko-ware-kit.zip"

RESET=""; LABEL=""; TEXT=""; ERROR=""
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
    RESET=$'\033[0m'
    LABEL=$'\033[38;5;244m'
    TEXT=$'\033[38;5;255m'
    ERROR=$'\033[38;5;210m'
fi

fail() {
    printf '\n  %s%s%s\n\n' "$ERROR" "$1" "$RESET" >&2
    exit 1
}

step() {
    printf '  %s%-13s%s%s%s\n' "$LABEL" "$1" "$TEXT" "$2" "$RESET"
}

printf '\n  %sMKO WARE%s  installer\n\n' "$TEXT" "$RESET"

if [ "$(uname -s)" != "Darwin" ]; then
    fail "Mko ware only runs on macOS."
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

KIT="${MKO_KIT_DIR:-}"
if [ -z "$KIT" ]; then
    step "Downloading" "Mko ware kit"
    curl -fsSL "$KIT_ZIP" -o "$TMP/kit.zip" || fail "Could not download Mko ware. Check your connection and try again."
    ditto -x -k "$TMP/kit.zip" "$TMP/kit" || fail "The download was damaged. Run the installer again."
    KIT="$TMP/kit"
fi
[ -f "$KIT/tools/build.sh" ] || fail "The Mko ware kit is incomplete. Run the installer again."

bash "$KIT/tools/build.sh" --install
