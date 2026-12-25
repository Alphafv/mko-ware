#!/bin/bash
# Mko ware uninstaller. Removes Mko ware.app, its helper and its own settings.
# Keeps ~/Opiumware (your scripts) and Opiumware.app.
set -euo pipefail

APP="Mko ware"
BUNDLE="/Applications/$APP.app"
BUNDLE_ID="com.alphafv.mkoware"
LABEL="com.alphafv.mkoware.helper"

RESET=""; LABEL_COLOR=""; TEXT=""; ERROR=""
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
    RESET=$'\033[0m'
    LABEL_COLOR=$'\033[38;5;244m'
    TEXT=$'\033[38;5;255m'
    ERROR=$'\033[38;5;210m'
fi

fail() {
    printf '\n  %s%s%s\n\n' "$ERROR" "$1" "$RESET" >&2
    exit 1
}

step() {
    printf '  %s%-12s%s%s%s\n' "$LABEL_COLOR" "$1" "$TEXT" "$2" "$RESET"
}

printf '\n  %smko ware uninstaller%s\n\n' "$TEXT" "$RESET"

if [ "$(uname -s)" != "Darwin" ]; then
    fail "Mko ware only runs on macOS."
fi

step "Quitting" "$APP"
osascript -e 'quit app "Mko ware"' >/dev/null 2>&1 || true
for _ in $(seq 1 20); do
    pgrep -x "mko-ware" >/dev/null 2>&1 || break
    sleep 0.25
done
pkill -x "mko-ware" 2>/dev/null || true

step "Stopping" "Mko ware helper"
UID_NUM="$(id -u)"
launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"

if [ -d "$BUNDLE" ]; then
    SUDO=""
    if [ ! -w /Applications ]; then SUDO="sudo"; fi
    $SUDO rm -rf "$BUNDLE" || fail "Could not remove $BUNDLE. Remove it manually and run this again."
    step "Removed" "$BUNDLE"
else
    step "Skipped" "$APP is not in /Applications"
fi

step "Cleaning" "Mko ware settings and caches"
rm -rf "$HOME/Library/Application Support/mko-ware"
rm -rf "$HOME/Library/Caches/mko-ware"
rm -rf "$HOME/Library/Caches/$BUNDLE_ID"
rm -rf "$HOME/Library/WebKit/$BUNDLE_ID"
rm -rf "$HOME/Library/HTTPStorages/$BUNDLE_ID"
rm -rf "$HOME/Library/Saved Application State/$BUNDLE_ID.savedState"
rm -f "$HOME/Library/Preferences/$BUNDLE_ID.plist"
rm -f "/tmp/mko-ware-helper.log"

printf '\n'
step "Uninstalled" "$APP"
printf '  %sYour scripts in ~/Opiumware and the Opiumware app were kept.%s\n\n' "$LABEL_COLOR" "$RESET"
