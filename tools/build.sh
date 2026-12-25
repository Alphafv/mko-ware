#!/bin/bash
# Builds Mko ware.app from the installed Opiumware app and the Mko ware interface.
# Usage: bash tools/build.sh [--install] [--out <dir>] [--keep]
set -euo pipefail

TOOLS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$(cd "$TOOLS/.." && pwd)"
VERSION="$(tr -d '[:space:]' < "$KIT/VERSION" 2>/dev/null || true)"
VERSION="${VERSION:-1.0.0}"

INSTALL=0
OUT=""
KEEP=0
while [ $# -gt 0 ]; do
    case "$1" in
        --install) INSTALL=1 ;;
        --out) OUT="${2:?--out needs a directory}"; shift ;;
        --keep) KEEP=1 ;;
        -h|--help) sed -n '2,3p' "$0"; exit 0 ;;
        *) echo "Unknown option: $1" >&2; exit 2 ;;
    esac
    shift
done

say() { printf '\033[1;36m==> %s\033[0m\n' "$1"; }
die() { printf '\033[1;31m==> %s\033[0m\n' "$1" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || die "Mko ware only runs on macOS."

NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
if [ -z "$NODE_BIN" ]; then NODE_BIN="/usr/local/bin/node"; fi
[ -x "$NODE_BIN" ] || die "Node.js is required to build Mko ware. Install Node.js 18 or newer from https://nodejs.org and run the installer again."
NODE_MAJOR="$("$NODE_BIN" -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)"
[ "$NODE_MAJOR" -ge 18 ] || die "Node.js 18 or newer is required (found $("$NODE_BIN" --version 2>/dev/null || echo none))."

OPIUMWARE_APP="${OPIUMWARE_APP:-/Applications/Opiumware.app}"
OPIUMWARE_BIN="$OPIUMWARE_APP/Contents/MacOS/Opiumware"
[ -x "$OPIUMWARE_BIN" ] || die "Opiumware is not installed at $OPIUMWARE_APP. Install Opiumware first (official installer: curl -fsSL opiumwa.re | bash), then run the Mko ware installer again."

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/mko-ware-build.XXXXXX")"
OUT_GIVEN=0
if [ -n "$OUT" ]; then OUT_GIVEN=1; else OUT="$STAGE/app"; fi
cleanup() {
    if [ "$KEEP" = 1 ]; then return; fi
    if [ "$INSTALL" != 1 ] && [ "$OUT_GIVEN" = 0 ]; then return; fi
    rm -rf "$STAGE"
}
trap cleanup EXIT
mkdir -p "$OUT"

say "Extracting the interface from $OPIUMWARE_APP"
cp "$OPIUMWARE_BIN" "$STAGE/Opiumware.base"
chmod u+w "$STAGE/Opiumware.base"
"$NODE_BIN" "$TOOLS/asset.js" "$STAGE/Opiumware.base" "$STAGE/base.html" >/dev/null || die "Could not read the Opiumware interface. Reinstall Opiumware and try again."

say "Building the Mko ware interface"
"$NODE_BIN" "$TOOLS/build_ui.js" --base "$STAGE/base.html" --bin "$STAGE/Opiumware.base" --out-dir "$STAGE/ui-out" || die "Could not build the Mko ware interface."

say "Building Mko ware.app"
"$NODE_BIN" "$TOOLS/patch_binary.js" --bin "$STAGE/Opiumware.base" --asset "$STAGE/ui-out/index.final.br" --out "$STAGE/mko-ware" >/dev/null || die "Could not patch the Opiumware binary."

APP="$OUT/Mko ware.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$STAGE/mko-ware" "$APP/Contents/MacOS/mko-ware"
chmod 755 "$APP/Contents/MacOS/mko-ware"
cp "$KIT/assets/icon.icns" "$APP/Contents/Resources/icon.icns"
sed "s/@VERSION@/$VERSION/g" "$KIT/assets/Info.plist" > "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"
xattr -cr "$APP" 2>/dev/null || true
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || die "Could not sign Mko ware.app."
codesign --verify --deep --strict "$APP" || die "The Mko ware.app signature is not valid."
echo "Built: $APP"

if [ "$INSTALL" != 1 ]; then
    exit 0
fi

DEST="/Applications/Mko ware.app"
SUDO=""
if [ ! -w /Applications ]; then SUDO="sudo"; fi

if pgrep -x "mko-ware" >/dev/null 2>&1; then
    say "Quitting Mko ware"
    osascript -e 'quit app "Mko ware"' >/dev/null 2>&1 || true
    for _ in $(seq 1 40); do
        pgrep -x "mko-ware" >/dev/null 2>&1 || break
        sleep 0.25
    done
    pkill -x "mko-ware" 2>/dev/null || true
fi

say "Installing $DEST"
$SUDO rm -rf "$DEST"
$SUDO ditto "$APP" "$DEST" || die "Could not write to /Applications."
$SUDO xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true

say "Installing the Mko ware helper"
HELPER_DIR="$HOME/Library/Application Support/mko-ware/helper"
PLIST="$HOME/Library/LaunchAgents/com.alphafv.mkoware.helper.plist"
LABEL="com.alphafv.mkoware.helper"
UID_NUM="$(id -u)"
mkdir -p "$HELPER_DIR" "$HOME/Library/LaunchAgents"
cp "$KIT/helper/mko-ware-helper.js" "$HELPER_DIR/mko-ware-helper.js"
chmod 755 "$HELPER_DIR/mko-ware-helper.js"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>$NODE_BIN</string>
		<string>$HELPER_DIR/mko-ware-helper.js</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>ProcessType</key>
	<string>Background</string>
	<key>StandardOutPath</key>
	<string>/tmp/mko-ware-helper.log</string>
	<key>StandardErrorPath</key>
	<string>/tmp/mko-ware-helper.log</string>
</dict>
</plist>
EOF
launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
for _ in $(seq 1 10); do
    launchctl print "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || break
    sleep 0.2
done
if launchctl bootstrap "gui/$UID_NUM" "$PLIST" >/dev/null 2>&1; then
    launchctl enable "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
    launchctl kickstart -k "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
else
    echo "Warning: the Mko ware helper could not be loaded. The Roblox card shows 'Helper offline' until it runs." >&2
fi
helper_ok=0
for _ in $(seq 1 20); do
    if curl -fsS --max-time 1 "http://127.0.0.1:38474/ping" >/dev/null 2>&1; then helper_ok=1; break; fi
    sleep 0.3
done
if [ "$helper_ok" = 1 ]; then
    echo "Helper: http://127.0.0.1:38474 (running)"
else
    echo "Warning: the Mko ware helper did not answer yet. Check /tmp/mko-ware-helper.log" >&2
fi

say "Ready"
echo "Opening Mko ware..."
open "$DEST"
