<p align="center">
  <img src="src-tauri/icons/icon.png" width="180" alt="Mko ware logo">
</p>

<h1 align="center">Mko ware</h1>

<p align="center">
  Open-source macOS interface for Roblox scripting, built with Tauri 2 and Svelte 5.
</p>

Mko ware is a fork of [Opiumware UI](https://gitlab.com/scrilisk/opiumware-ui) by scrilisk, with a new name, a new app icon and a built-in Roblox version check. It is the interface for writing, organizing and running scripts. The executor behind it is [Opiumware](https://opiumware.today) by Norby.

## Install

Run this in Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/Alphafv/mko-ware/main/install.sh | bash
```

The installer downloads the newest Mko ware release from GitHub, puts `Mko ware.app` in Applications and opens it. Run the same command again to update.

## Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/Alphafv/mko-ware/main/uninstall.sh | bash
```

This removes `Mko ware.app` and the settings and caches of Mko ware. Your scripts in `~/Opiumware` and the Opiumware executor stay installed.

## Requirements

- macOS 13 or later
- [Opiumware](https://opiumware.today) installed

Mko ware does not replace Opiumware itself. Keep Opiumware installed as usual, then open Mko ware instead of the stock Opiumware app to write, organize and run your scripts.

To build from source you also need:

- Node.js 20 or later
- Rust, stable, installed with [rustup](https://rustup.rs)
- Xcode Command Line Tools: `xcode-select --install`

## Always the newest Roblox version

- **Settings → Roblox** shows the Roblox version installed on this Mac and the newest Roblox release for macOS. It asks the official Roblox endpoint `https://clientsettingscdn.roblox.com/v2/client-version/MacPlayer` and reads the installed version from `/Applications/Roblox.app`.
- **Settings → Fixes → Update Roblox** installs the newest Roblox version. It quits Roblox, downloads the official `Roblox.dmg` from `https://setup.rbxcdn.com/mac/Roblox.dmg`, checks Roblox's code signature (Team ID `2CFABCH843`) and runs the Roblox installer.
- **Install → update**: the install command above always downloads the newest Mko ware release.
- Injection support for new Roblox builds comes from the Opiumware executor. When Opiumware needs an update for a new Roblox build, update Opiumware from [opiumware.today](https://opiumware.today).

## Features

- Code editor with syntax highlighting, Luau LSP diagnostics and intellisense
- Script Hub with ScriptBlox integration
- Local script management with folders, Auto-Execute and workspace support
- Console panel with live Roblox output
- Roblox controls: FPS cap, RakNet, streamproof, error redirection
- Roblox version check and one-click "Update Roblox" fix
- Multiple themes, custom backgrounds, command palette
- Multi-instance support

## How it works

- Scripts live in `~/Opiumware`, with `autoexec` and `workspace` folders inside it.
- Roblox clients are found on ports 8390 to 8420, and code is sent to them over TCP.
- The console panel receives Roblox output on `127.0.0.1:38390` while it is turned on.
- The editor runs a bundled Luau language server for completions, hover docs and diagnostics. `src-tauri/server/build.sh` rebuilds it and `src-tauri/definitions/build.py` regenerates its type definitions.
- Mko ware keeps its own settings in `~/Library/Application Support/mko-ware`.

## Build

```bash
npm ci
npm run tauri build
```

The app is written to `src-tauri/target/release/bundle/macos/Mko ware.app`. Move it to Applications.

To build one app that runs on both Apple Silicon and Intel Macs:

```bash
rustup target add x86_64-apple-darwin
npm run tauri build -- --target universal-apple-darwin
```

## Run in development

```bash
npm ci
npm run tauri dev
```

## First launch

The installer takes care of Gatekeeper. A copy you build yourself or download in a browser is not signed with an Apple Developer ID, so macOS blocks it the first time. Right click the app and choose Open, or run:

```bash
xattr -dr com.apple.quarantine "/Applications/Mko ware.app"
```

## Credits

- Original UI: [Opiumware UI](https://gitlab.com/scrilisk/opiumware-ui) by scrilisk (MIT)
- Executor: [Opiumware](https://opiumware.today) by Norby
- Mko ware name, logo and fork changes: [Alphafv](https://github.com/Alphafv)

## License

MIT, see [LICENSE](LICENSE). The bundled language server keeps its own licenses, listed in `src-tauri/lsp/LICENSES.txt`. Background photos come from Unsplash and are used under the Unsplash License.

Mko ware is an independent community fork. It is not affiliated with Roblox Corporation. Use it at your own risk and follow Roblox's Terms of Service.
