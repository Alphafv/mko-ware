<p align="center">
  <img src="assets/mko-mark-256.png" width="160" alt="Mko ware logo">
</p>

<h1 align="center">Mko ware</h1>

<p align="center">
  Opiumware, rebuilt as Mko ware: new name, new icon, new interface texts and Roblox version tools.
</p>

## What Mko ware is

Mko ware takes the Opiumware app installed on your Mac and rebuilds it as `Mko ware.app`:

- App name, app bundle (`Mko ware.app`, `com.alphafv.mkoware`), Dock icon and menu bar name become Mko ware, with the Mko ware logo.
- The Mko ware interface layer (see `ui/`) replaces the stock Opiumware interface: Mko ware branding, MCP controls, live scripts folder sync and the Roblox card.
- Everything else is the original Opiumware engine: editor, executor, Script Hub, servers, accounts, console and your scripts in `~/Opiumware`.

`Opiumware.app` itself is not changed. Mko ware is built from your installed copy, so it always matches the Opiumware version you have. When Opiumware has an update with support for a newer Roblox build, run the Opiumware installer (`curl -fsSL opiumwa.re | bash`) or your `update-opiumware.sh`, then run the Mko ware installer again.

The Opiumware engine is closed source. This repository contains the open-source Mko ware interface layer, helper and build tools. It does not contain the Opiumware binary.

## Install

Requirements: macOS 13 or later, [Opiumware](https://opiumware.today) installed, Node.js 18 or later (`node --version`).

```bash
curl -fsSL https://raw.githubusercontent.com/Alphafv/mko-ware/main/install.sh | bash
```

The installer downloads the Mko ware kit, reads the interface from `/Applications/Opiumware.app`, builds `Mko ware.app` with the Mko ware interface, signs it, installs it to Applications, starts the Mko ware helper and opens Mko ware. Run it again to update or to rebuild after an Opiumware update.

## Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/Alphafv/mko-ware/main/uninstall.sh | bash
```

This removes `Mko ware.app`, the Mko ware helper and Mko ware settings. `Opiumware.app` and your scripts in `~/Opiumware` stay.

## Roblox: always the newest version

- **Settings → Roblox** shows the Roblox version installed on this Mac and the newest Roblox release for macOS. The Mko ware helper asks the official endpoint `https://clientsettingscdn.roblox.com/v2/client-version/MacPlayer` and reads the installed version from `/Applications/Roblox.app`.
- **Update Roblox** quits Roblox, downloads the official `Roblox.dmg` from `https://setup.rbxcdn.com/mac/Roblox.dmg`, checks Roblox's code signature (Team ID `2CFABCH843`) and runs Roblox's installer. It installs the newest Roblox from Roblox.
- The installer always downloads the newest Mko ware kit release.
- Opiumware only works with the Roblox build it was installed with. After a Roblox update, Opiumware (and then Mko ware) may need an update too: run the official Opiumware installer and then the Mko ware installer again.

## What is in this repository

| Path | Purpose |
| --- | --- |
| `ui/` | Mko ware interface: `ui_body.html` (layout and texts), `ui.css` (Apple Dark look), `ui.js` (MCP, Roblox card, window title) |
| `tools/build.sh` | Builds `Mko ware.app` from the installed Opiumware |
| `tools/build_ui.js` | Composes the interface with the engine JS, rebrands engine texts, pads brotli to the exact embedded asset size |
| `tools/patch_binary.js`, `tools/asset.js` | Finds the embedded `/index.html` asset and replaces it at the same byte length |
| `helper/mko-ware-helper.js` | Local helper on 127.0.0.1:38474: Roblox version check and update |
| `assets/` | Mko ware logo (`icon.icns`, PNGs) and the `Info.plist` template |
| `install.sh`, `uninstall.sh` | curl entry points |

## How it works

- Opiumware is a Tauri app. Its whole interface is one brotli stream inside the binary (`/index.html`). The build extracts the engine JavaScript from it, puts the Mko ware interface around it, and writes the result back at exactly the same length, so the asset table of the binary stays valid. The patched copy becomes `Mko ware.app` with a new Info.plist, the Mko ware icon and an ad-hoc signature.
- The helper runs as a per-user LaunchAgent (`com.alphafv.mkoware.helper`) and only listens on `127.0.0.1:38474`. Log: `/tmp/mko-ware-helper.log`.
- Scripts stay in `~/Opiumware` (`workspace`, `autoexec`, `editor.json`), shared with Opiumware.

## Credits

- Opiumware engine and original app: [Norby](https://opiumware.today) (closed source, not part of this repository)
- Mko ware name, logo, interface layer and tools: [Alphafv](https://github.com/Alphafv)

## License

MIT, see [LICENSE](LICENSE). Mko ware is an independent community project and is not affiliated with Roblox Corporation or the Opiumware authors. Use it at your own risk and follow Roblox's Terms of Service.
