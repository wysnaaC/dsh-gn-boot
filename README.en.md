# dsh-gn-boot · GN-0000 startup animation

A white-background mecha boot sequence for the **DeepSeek Harness desktop app**. When you launch DSH, a frameless GN-0000 HUD plays first; once the real main window is visible and ready, it fades out and hands off.

[Changelog](CHANGELOG.md) · [中文](README.md)

![GN-0000 startup sequence](docs/screenshots/boot-01-online-crop.png)

## What it does

- Opens a borderless, topmost animation window before the DSH main window appears.
- The animation is driven by **real startup signals**: DSH process created, main window created, window visible, window title ready. It is not a fixed-duration fake animation.
- After the main window is visible and ready, DSH is brought to the foreground, the animation fades for 340 ms, and the animation process exits.
- Any failure falls back to launching DSH normally; the animation can never block startup.

## Features

- No browser chrome, no title bar, no Edge sync popup: the animation runs in a dedicated Electron shell that **hard-links the Electron runtime shipped with DSH** instead of downloading another one.
- The plugin package is about 6 MB and ships **no binary**; the shell is assembled locally from the installed DSH.
- Does not patch `app.asar`, does not inject into the DSH process, makes no outbound network request. Coordination uses a temporary 127.0.0.1 port.
- Shortcuts are backed up before being rewritten and can be restored from the settings page; uninstall restores them automatically.
- Settings page: install/enable, preview, rebuild runtime, restore shortcuts, open install folder, uninstall.
- Press `T` during playback to trigger TRANS-AM: the mech itself turns red-hot (silhouette gradient, chest core, outer glow, red line art) while the HUD accents turn red; it returns to normal after about 1.2 seconds. Without the key, the mech stays white line art.

## Screenshots

Online stage (driven by real process/window signals):

![Online stage](docs/screenshots/boot-01-online-crop.png)

Handoff stage (burst banner and fade once the main window is ready):

![Handoff stage](docs/screenshots/boot-02-ready-crop.png)

Settings page (install, preview, rebuild, restore, uninstall):

![Settings page](docs/screenshots/settings.png)

## Install

Requires **Windows 10/11 x64** and **DSH Desktop 0.2.2-rc.3 or newer**.

Install from the plugin market (search "GN-0000" / `dsh-gn-boot` once listed), or from the release tarball:

```powershell
dsh plugin --profile desktop add https://github.com/wysnaaC/dsh-gn-boot/releases/latest/download/dsh-gn-boot.tgz
```

Restart DSH once after installing the plugin, then open **Settings → 启动动画 (Startup animation)** and click **安装并启用 (Install and enable)**.

> Desktop-only: `dsh web` has no desktop window to cover, and the installer will report that it cannot find `DeepSeek Harness.exe`.

> **Install it as a profile bundle.** The market or the `dsh plugin` command above writes `dsh-gn-boot` into the active profile's `dependencies` and `dsh.profile.bundles`. Do not load this plugin only through a development injector (such as dsh-super-injector): runtime-injected entries can be reconciled to `disabled` during startup, which makes the "Startup animation" settings card appear and disappear between launches. If it was injected before, remove the same-name entry from the injector registry and restart, so the injected instance and the bundle instance do not both register `/gn-boot` (the log reports `duplicate prefix route "/gn-boot"`).

## Usage

| Action | Description |
| --- | --- |
| Install and enable | Deploy the kit, build the animation shell, bind launch entries |
| Take over existing shortcuts | Back up and point existing DSH shortcuts at the animation launcher; restorable at any time |
| Desktop dedicated entry | Create a separate `DeepSeek Harness (GN-0000)` shortcut, leave the originals untouched |
| Preview | Play the animation once without launching DSH |
| Rebuild runtime | Rebuild the shell after a DSH upgrade or move |
| Restore shortcuts / disable | Restore every taken-over shortcut, keep installed files |
| Uninstall | Restore shortcuts and delete the kit directory |

During playback, `Space` / `Esc` skips; `T` triggers TRANS-AM (see below).

### TRANS-AM

Press `T` while the animation is playing. The mech turns from white line art into a red-hot state: a silhouette-masked red gradient, chest core, outer glow and red line art, while the HUD accents turn red and the frame shakes briefly. It returns to normal after about 1.2 seconds and only affects the animation, never the DSH launch.

Normal state:

![Normal state](docs/screenshots/transam-01-before.png)

After pressing `T`:

![TRANS-AM body reddening](docs/screenshots/transam-02-after.png)

### Install locations

- Preferred: `<parent of the DSH install directory>\dsh-gn-boot-kit` (same volume as DSH, so its Electron runtime can be hard-linked).
- Fallback: `%USERPROFILE%\.dsh\dsh-gn-boot-kit`.
- State: `%USERPROFILE%\.dsh\dsh-gn-boot\state.json`.

### What changes in shortcuts

When "take over existing shortcuts" is enabled, the installer scans and rewrites `.lnk` files that target `DeepSeek Harness.exe` in:

- Per-user Start Menu: `%APPDATA%\Microsoft\Windows\Start Menu\Programs`
- Per-user Desktop: `%USERPROFILE%\Desktop` (and `OneDrive\Desktop`)
- Common Start Menu / Common Desktop, when present
- Taskbar pins, when present

Each rewritten shortcut is backed up to `<kit>\backup-shortcuts\manifest.json` first, then retargeted to:

```
C:\Windows\System32\wscript.exe "<kit>\launch-deepseek-harness.vbs"
```

Working directory = kit directory; the icon still comes from the DSH executable. **Restore shortcuts / disable** or uninstall restores them from the manifest.

## Runtime and disk usage

The animation shell needs an Electron runtime (`anim-shell\AnimShell.exe` plus sibling resources). The installer **hard-links** the files from the DSH install directory when possible:

- Same volume: hard links, no additional disk usage (about 370 MB is reported but only directory entries are added).
- Cross volume: falls back to copying, roughly 370 MB extra.
- The shell shares DSH's bytes, so a DSH upgrade requires a rebuild. The plugin checks the source executable's mtime/size 15 seconds after startup and rebuilds automatically; **Rebuild runtime** does it manually.

## Compatibility

- Windows 10/11 x64; uses Win32 window APIs and `wscript.exe`.
- DSH Desktop `>=0.2.2-rc.3 <0.3.0` (`dsh.engines.dsh`).
- No macOS / Linux support; `dsh web` can install the files but cannot play a desktop animation.
- Requires a normal DSH installation where `DeepSeek Harness.exe` can be found; set `DSH_GN_APP` to override the path.

## Troubleshooting

- **Shortcut opens DSH without animation**: check `<kit>\logs\boot-*.log`. When the launcher cannot find DSH or the shell fails to start, it launches DSH directly.
- **Animation disappears after a DSH upgrade**: click **Rebuild runtime**, or restart DSH and let the background rebuild run.
- **Shortcuts were reset**: enable again; a DSH reinstall/upgrade may recreate the original shortcuts.
- **Playback stalls**: make sure the DSH main window is not hidden behind another topmost window; the log records `proc / win / vis / ready` timings.
- **Conflicts with other startup/theme plugins**: do not let two plugins take over the same shortcuts.
- **The "Startup animation" card is missing from Settings**: check that `dsh.profile.bundles` in the active profile's `package.json` contains `dsh-gn-boot` and that `dependencies` has the matching entry (market installs write both). If the plugin was previously loaded by a development injector, delete its registry entry and restart; two live instances fail one activation on the duplicate `/gn-boot` route.

## Uninstall and leftovers

Uninstall restores every taken-over shortcut, removes the dedicated entries it created, and deletes the kit directory. The plugin state lives in `%USERPROFILE%\.dsh\dsh-gn-boot\state.json`; delete that folder to remove all traces.

## Privacy

- No outbound network requests; nothing is uploaded.
- A local HTTP server on a random 127.0.0.1 port coordinates the shell and the launcher.
- Only process and window metadata (title, class, rectangle) is enumerated; no screenshots, no window contents.
- No changes to DSH's `app.asar` and no code injection into the DSH process.

## Development

```
lib/index.js       Host half: installer, shortcut binding, HTTP routes, runtime build
lib/client.js      Client half: the Settings → Startup animation page
lib/kit/           Animation assets and launcher (boot-host.js, win32.js, web/, assets/, koffi)
lib/kit/shortcuts.ps1  Scan/backup/rewrite/restore shortcuts
test/host-test.mjs Headless installer test (fake ctx + fake req/res)
```

- Host half is a normal ESM plugin (`export const name/apply/inject`), routes under `/gn-boot`.
- Client half is a DSH lazy-CJS classic script (`window.__ModuleLoader__.load`), only `require("react")`, no build step.
- The shell combines `lib/kit/shell/app/main.js` with the Electron executable from DSH; the launcher runs `boot-host.js` with `ELECTRON_RUN_AS_NODE=1`, so no system Node.js is required.
- The VBS launcher must be saved as UTF-16LE with BOM, otherwise `wscript` mis-parses it under the system code page.

Local test:

```powershell
node test/host-test.mjs install
node test/host-test.mjs status
wscript "<kit>\launch-deepseek-harness.vbs" --simulate
```

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for the full history.

### 0.1.5

- Press `T` to trigger TRANS-AM: no more full-image tint — only the mech itself reddens, using a silhouette mask for the hot body gradient plus a chest core, outer glow and red line art.
- Added `mech_mask` / `mech_glow` / `mech_cut` / `mech_red`; removed the old `#tint` layer and SVG filter.
- The picture is unchanged when TRANS-AM is not triggered.

### 0.1.4
- Docs: state that the plugin must be installed as a profile bundle, and add troubleshooting for a missing "Startup animation" card (a development injection plus the bundle instance collide on `/gn-boot`).

### 0.1.3

- On a dark theme the native checkboxes inside the card follow too (the plugin section now sets `color-scheme`), so no white squares remain.

### 0.1.2

The settings card now follows the DSH light/dark theme. Every color is taken from the `--dsw-alias-*` theme tokens, so on a dark theme the card is dark with light text instead of white with black text; buttons, banners and error states follow too. The light theme looks the same as before.

### 0.1.1

- Fix a cold-start failure: the launcher runs with `ELECTRON_RUN_AS_NODE=1`, and that variable used to leak into the spawned `DeepSeek Harness.exe`, which then started in Node mode, never created a window, and made the animation look like a crash. The app is now spawned with `ELECTRON_RUN_AS_NODE` and `NODE_OPTIONS` stripped.
- Window wait raised from 16s to 60s and the hard stop from 24s to 90s, so slower machines no longer hit a false timeout.

### 0.1.0

- First release: the GN-0000 white-background mech startup animation.
- A frameless Electron shell plays it and hard-links DSH's own Electron runtime, so no extra runtime is downloaded or occupied.
- Driven by real startup signals: DSH process → main window → visible → title ready; on handoff DSH is brought to the front and the animation fades out in 340 ms.
- Takes over desktop / Start Menu shortcuts after backing them up, with one-click restore; the settings card installs, previews, rebuilds the runtime and uninstalls.

## License

MIT
