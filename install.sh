#!/bin/bash
set -euo pipefail

APP="Opiumware UI.app"
URL="https://gitlab.com/scrilisk/opiumware-ui/-/raw/release/Opiumware-UI.zip"

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  TTY=1
  RESET=$'\033[0m'
  LABEL=$'\033[38;5;244m'
  TEXT=$'\033[38;5;255m'
  TRACK=$'\033[38;5;238m'
  ERROR=$'\033[38;5;210m'
  SHADES=($'\033[38;5;255m' $'\033[38;5;246m' $'\033[38;5;252m')
else
  TTY=0
  RESET="" LABEL="" TEXT="" TRACK="" ERROR=""
  SHADES=("" "" "")
fi

TMP="$(mktemp -d)"
cleanup() {
  [ "$TTY" = 1 ] && printf '\033[?25h'
  rm -rf "$TMP"
}
trap cleanup EXIT

fail() {
  printf '\n  %s%s%s\n\n' "$ERROR" "$1" "$RESET" >&2
  exit 1
}

step() {
  printf '  %s%-13s%s%s%s\n' "$LABEL" "$1" "$TEXT" "$2" "$RESET"
}

megabytes() {
  local tenths=$(( $1 * 10 / 1048576 ))
  printf '%d.%d MB' $(( tenths / 10 )) $(( tenths % 10 ))
}

progress() {
  local got=$1 total=$2 width=30 fill=0 full="" empty="" i
  if [ "$total" -gt 0 ]; then
    fill=$(( got * width / total ))
    [ "$fill" -gt "$width" ] && fill=$width
  fi
  for (( i = 0; i < fill; i++ )); do full+="━"; done
  for (( i = fill; i < width; i++ )); do empty+="━"; done
  printf '\r  %s%-13s%s%s%s%s%s  %s' "$LABEL" "Downloading" "$TEXT" "$full" "$TRACK" "$empty" "$RESET" "$(megabytes "$got")"
  [ "$total" -gt 0 ] && printf '%s / %s%s' "$LABEL" "$(megabytes "$total")" "$RESET"
  printf '\033[K'
}

ART=(
  '▄▀▀▀▄  █▀▀▀▄  █  █   █  █▄ ▄█  █   █  ▄▀▀▀▄  █▀▀▀▄  █▀▀▀▀     █   █  █'
  '█   █  █▄▄▄▀  █  █   █  █ ▀ █  █ ▄ █  █▄▄▄█  █▄▄▄▀  █▄▄▄      █   █  █'
  '▀▄▄▄▀  █      █  ▀▄▄▄▀  █   █  █▀ ▀█  █   █  █  ▀▄  █▄▄▄▄     ▀▄▄▄▀  █'
)

printf '\n'
for i in 0 1 2; do
  printf '  %s%s%s\n' "${SHADES[$i]}" "${ART[$i]}" "$RESET"
done
printf '\n'

if [ "$(uname -s)" != "Darwin" ]; then
  fail "Opiumware UI only runs on macOS."
fi

ZIP="$TMP/Opiumware-UI.zip"
if [ "$TTY" = 1 ]; then
  printf '\033[?25l'
  TOTAL=$( { curl -fsSLI "$URL" 2>/dev/null || true; } | awk 'tolower($1) == "content-length:" { size = $2 + 0 } END { print size + 0 }')
  curl -fsSL "$URL" -o "$ZIP" &
  PID=$!
  while kill -0 "$PID" 2>/dev/null; do
    progress "$(stat -f%z "$ZIP" 2>/dev/null || echo 0)" "$TOTAL"
    sleep 0.1
  done
  wait "$PID" || fail "Could not download Opiumware UI. Check your connection and try again."
  SIZE=$(stat -f%z "$ZIP")
  progress "$SIZE" "$SIZE"
  printf '\n'
else
  step "Downloading" "Opiumware UI"
  curl -fsSL "$URL" -o "$ZIP" || fail "Could not download Opiumware UI. Check your connection and try again."
fi

ditto -x -k "$ZIP" "$TMP" 2>/dev/null || fail "The download was damaged. Run the installer again."
[ -d "$TMP/$APP" ] || fail "The download did not contain $APP."

SUDO=""
[ -w /Applications ] || SUDO="sudo"

if pgrep -x opiumware-ui >/dev/null; then
  osascript -e 'quit app "Opiumware UI"' >/dev/null 2>&1 || true
  for i in $(seq 1 40); do
    pgrep -x opiumware-ui >/dev/null || break
    sleep 0.25
  done
fi

step "Installing" "/Applications/$APP"
$SUDO rm -rf "/Applications/$APP"
$SUDO ditto "$TMP/$APP" "/Applications/$APP"
$SUDO xattr -dr com.apple.quarantine "/Applications/$APP" 2>/dev/null || true

step "Ready" "Opening Opiumware UI"
printf '\n'
open "/Applications/$APP"
