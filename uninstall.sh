#!/bin/bash
set -euo pipefail

APP="Mko ware"
BUNDLE="/Applications/$APP.app"
BUNDLE_ID="com.alphafv.mkoware"

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  TTY=1
  RESET=$'\033[0m'
  LABEL=$'\033[38;5;244m'
  TEXT=$'\033[38;5;255m'
  ERROR=$'\033[38;5;210m'
else
  TTY=0
  RESET="" LABEL="" TEXT="" ERROR=""
fi

fail() {
  printf '\n  %s%s%s\n\n' "$ERROR" "$1" "$RESET" >&2
  exit 1
}

step() {
  printf '  %s%-10s%s%s%s\n' "$LABEL" "$1" "$TEXT" "$2" "$RESET"
}

printf '\n  %smko ware uninstaller%s\n\n' "$TEXT" "$RESET"

if [ "$(uname -s)" != "Darwin" ]; then
  fail "Mko ware only runs on macOS."
fi

step "Quitting" "$APP"
osascript -e 'quit app "Mko ware"' >/dev/null 2>&1 || true
for i in $(seq 1 20); do
  pgrep -x "mko-ware" >/dev/null || break
  sleep 0.25
done
pkill -x "mko-ware" 2>/dev/null || true

if [ -d "$BUNDLE" ]; then
  SUDO=""
  [ -w /Applications ] || SUDO="sudo"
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

printf '\n'
step "Uninstalled" "$APP"
printf '  %sYour scripts in ~/Opiumware and the Opiumware executor were kept.%s\n\n' "$LABEL" "$RESET"
