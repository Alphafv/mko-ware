![Opiumware UI](.gitlab/banner.png)

# Opiumware UI

The official, open source interface for Opiumware on macOS, built with Tauri 2 and Svelte 5.

Opiumware UI does not replace Opiumware itself. Keep Opiumware installed as usual, then open Opiumware UI instead of the stock Opiumware app to write, organize and run your scripts.

## Install

```bash
curl -fsSL https://gitlab.com/scrilisk/opiumware-ui/-/raw/main/install.sh | bash
```

This downloads the latest build, puts it in Applications and opens it. Run the same line again to update.

## Requirements

- macOS 13 or later
- Opiumware installed

To build from source you also need:

- Node.js 20 or later
- Rust, stable, installed with [rustup](https://rustup.rs)
- Xcode Command Line Tools: `xcode-select --install`

## Build

```bash
npm ci
npm run tauri build
```

The app is written to `src-tauri/target/release/bundle/macos/Opiumware UI.app`. Move it to Applications.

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

The installer above takes care of this. A copy you build yourself or download in a browser is not signed with an Apple Developer ID, so macOS blocks it the first time. Right click the app and choose Open, or run:

```bash
xattr -dr com.apple.quarantine "/Applications/Opiumware UI.app"
```

## How it works

- Scripts live in `~/Opiumware`, with `autoexec` and `workspace` folders inside it.
- Roblox clients are found on ports 8390 to 8420, and code is sent to them over TCP.
- The console panel receives Roblox output on `127.0.0.1:38390` while it is turned on.
- The editor runs a bundled Luau language server for completions, hover docs and diagnostics. `src-tauri/server/build.sh` rebuilds it and `src-tauri/definitions/build.py` regenerates its type definitions.
- Themes: System, Midnight, Graphite, Black, Liquid Glass and Light, in Settings or with ⌘K.

## License

MIT, see [LICENSE](LICENSE). The bundled language server and its dependencies keep their own licenses, listed in `src-tauri/lsp/LICENSES.txt`. Background photos come from Unsplash and are used under the Unsplash License.
