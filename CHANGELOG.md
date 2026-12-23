# Changelog

> This repository is an enhanced fork of
> [Aradhya1905/vscode-scrcpy](https://github.com/Aradhya1905/vscode-scrcpy). The
> extension ID is `scrcpy-fork.vscode-scrcpy-enhanced`, commands use the
> `scrcpyEnhanced.*` prefix, and the sidebar is `scrcpyEnhancedSidebar`, so both
> extensions can be installed and distinguished in the same VS Code.

## [1.5.1] - 2026-12-23

### 🛠 Fixes

- Restored **Wireless ADB** on the mirror (Scrcpy) page. The mirror toolbar uses its own device dropdown (not the shared `DeviceSelector`), so the wireless connect UI added in 1.5.0 was missing there. The wireless input now has a minimum width that fits a full IP.
- Raised the logcat header stacking order so the device selector dropdown is not covered by the filter bar.
- Removed the wireless ADB input from File Manager, ADB Shell, and Logcat; wireless connect is available on the mirror page only.
- File Manager, Logcat, and ADB Shell headers now default to compact mode (toggle removed).
- ADB Shell: the sticky run/search area is opaque and full-width so scrolled command buttons cannot show through or receive clicks in gaps; small-screen spacing and control sizes tightened.

## [1.5.0] - 2026-12-15

### 📶 Wireless ADB

- Added **Wireless ADB** connect in the device picker: enter an IP (or `ip:port`) and run `adb connect`.
- The entered IP is remembered for the current session only.
- When the sidebar mirror disconnects unexpectedly and a wireless target is active, the extension retries `adb connect` and restarts mirroring every 15s, up to 3 times.

### 🖥️ ADB Shell

- Custom commands can run multiple steps: add `command1`, `command2`, ... after `command`; each step runs after the previous one succeeds. Single-command entries keep using `command`.
- Example: `"command": "getprop | grep -i ro.product"` or add follow-up `command1` / `command2` steps.

## [1.4.16] - 2026-12-14

### 📁 Device File Manager

- Fixed root-only folder export writing adb error text into every exported file:
  the temporary staged copy was deleted before the pull finished. The staged
  copy is now kept until the pull completes, and a failed copy aborts the export
  with the real error.
- A file that `exec-out cat` could not read no longer leaves a short
  `cat: ...` text file at the destination; the export reports the failure.
- Root imports merge into an existing folder instead of nesting a second copy of
  it, and a failed item no longer gets hidden behind a later item's success.

### 🖥️ ADB Shell

- New **ADB root** button runs `adb root` once on the selected device and shows
  the result in the shell output. It restarts adbd, so active mirror/logcat
  sessions disconnect and reconnect.

## [1.4.15] - 2026-12-09

### 📁 Device File Manager

- Fixed quick export of a folder to a new local name: the folder now lands at the
  requested path instead of being nested inside a same-named extra directory.

## [1.4.14] - 2026-12-08

### 🪵 Logcat

- Soft wrap and Compact start enabled.
- Auto-scroll no longer switches itself off: only real user scrolling pauses it,
  and the view re-pins after row heights are measured.

## [1.4.13] - 2026-12-08

### 🪵 Logcat

- The filter box has an (i) button that shows the supported query syntax on hover
  or keyboard focus.

## [1.4.12] - 2026-12-08

### 🪵 Logcat

- The filter box now accepts Android Studio-style key-value queries:
  `tag:`, `package:`, `process:`, `message:`, `line:`, `level:`, `age:`,
  `is:crash`, `is:stacktrace`, plus `-` negation, `~` regex, `&`, `|` and
  parentheses. `package:mine` follows the selected app.
- Each row shows the resolved package/process name, and an app filter now emits
  `PROCESS STARTED` / `PROCESS ENDED` markers and follows the app after a restart.
- New Soft wrap (off by default) and Compact toggles. Scrolling up pauses
  auto-scroll; reaching the bottom resumes it, like Android Studio.

## [1.4.11] - 2026-12-08

### 🧭 Layout

- The File Manager, Logcat and ADB Shell headers are more compact and can be
  folded down to the icon with the new chevron button.
- Narrow views no longer wrap the header onto a second line. Long titles
  truncate with an ellipsis and the device picker shrinks to fit.

## [1.4.10] - 2026-12-08

### 🖥️ Mirror

- The device and display pickers now close when you click any empty area, the
  same as the Settings and More panels.

## [1.4.9] - 2026-12-08

### 🪵 Logcat

- Fixed the device picker being covered by the log view. The header now sits
  above the body in the stacking order, so the device dropdown is fully visible.

## [1.4.8] - 2026-12-08

### 🪵 Logcat

- Reads the `system` buffer by default alongside `main` and `crash`, matching
  Android Studio. Logs written by system apps and services (ActivityManager,
  PackageManager, WindowManager, ...) were previously missing entirely.
- The app selector now also lists running system processes, not just installed
  third-party packages, so system apps can be filtered.
- Verbose is enabled by default, matching Android Studio's default log level.
- Package filtering now also keeps app subprocesses (`pkg:remote`) even when
  `pidof` finds the main process.

## [1.4.7] - 2026-12-07

### 📁 Device File Manager

- Quick import can now rename on the way to the device. A device destination
  ending in `/` still imports into that folder, while a plain path is used as
  the new name: local `photo.jpg` + `/sdcard/renamed.jpg` lands as `renamed.jpg`.
  Existing folders are still detected, and multi-item imports require a folder.

## [1.4.6] - 2026-12-06

### 📁 Device File Manager

- Fixed a stable "Local path does not exist" error when the pasted path begins
  with an invisible directional mark (U+202A), a common artifact when copying a
  Windows path from chat, logs or a browser. Quick import/export, the address
  bar and device-path fields now strip bidi/zero-width/control characters before
  validating or using a path.

## [1.4.5] - 2026-12-06

### 📁 Device File Manager

- Added a quick import/export panel behind the Import button: paste local and
  device paths directly instead of stepping through native pickers. Both
  directions accept one path per line, quoted paths, and `file://` URIs.
- Fixed the apparent hang when pasting a full Windows path. The old flow showed
  "Importing…" before the picker opened, its first QuickPick could swallow a
  pasted path, and the transfer had no timeout. Status now starts only when the
  transfer does, paths are validated up front, and `adb push`/`pull` abort after
  10 minutes instead of waiting forever.
- Fixed Windows adb path-encoding bugs with Chinese/non-ASCII paths: pushing a
  file used to truncate its remote name, and pulling a directory failed with
  `Illegal byte sequence`. Imports now always target an explicit remote path,
  and directory exports fall back to a Unicode-safe file-by-file transfer.
- The native file/folder picker is still available from the quick panel.

## [1.4.4] - 2026-12-06

### ⚙️ Settings & Mirror

- Frame rate can now be entered manually (1–240 FPS) in addition to the
  30/60/90 presets; the value survives reloads.
- The floating clock can optionally show the date above the time. It is off by
  default and can be enabled from More Options.
- Clicking any empty area outside the Settings or More Options panel now closes
  it, so the X button and the toolbar toggle are no longer the only way out.

## [1.4.3] - 2026-12-06

### 📁 Device File Manager

- Remember the browsing session. Switching to another editor tab no longer
  reloads the webview, and closing/reopening the panel restores the last device,
  directory, tree expansion, sort order and back/forward history instead of
  starting over at `/sdcard`.
- A location is remembered per device, so reconnecting a previously used device
  returns to where you left off.

## [1.4.2] - 2026-12-06

### 🐚 ADB Shell

- Copy output now copies only stdout when the command succeeds without stderr.
  When stderr is present, the exit code is non-zero, or the command was stopped,
  it copies the full context: command, status, stdout and stderr.

## [1.4.1] - 2026-12-06

Refines the Explorer-style device file manager and adds output and terminal
conveniences to ADB Shell.

### 🗂️ Device File Manager

- The file tree now lazy-loads and starts with only Root (`/`) and Internal
  storage (`/sdcard`), both collapsed. Navigating no longer auto-expands
  ancestor folders.
- Hidden the meaningless `.` and `..` entries from tree nodes.
- Replaced per-row action buttons with a right-click context menu (Open, Copy
  path, Duplicate, Rename, Export, Delete), also available from the keyboard
  menu key or `Shift+F10`.
- Added Rename for files and folders, including Root-only paths. Empty names,
  `.`, `..`, slash-containing names and existing targets are rejected instead of
  overwriting.
- The file list now prioritizes the name column and hides Modified/Size as the
  pane narrows.
- Added a persisted tree/list splitter: drag to resize, double-click to reset,
  arrow keys to fine-tune.

### 🐚 ADB Shell

- Added one-click copying of the output, including the command, exit status,
  stdout and stderr.
- Empty stderr is no longer rendered, and a stdout-only result uses the full
  width.
- Custom-command search and matches now use an amber accent, including the
  search box at rest.
- Pressing Enter in the search box cycles through matches in order and wraps
  from the last back to the first, scrolling each match into view.
- Added a Terminal button that opens an editor-area integrated terminal with
  `ANDROID_SERIAL` bound to the selected device (without entering `adb shell`),
  working across PowerShell, cmd, Git Bash, zsh and bash.

### 🌐 Localization

- Added Simplified Chinese strings for rename, terminal and the new Shell output
  actions.

## [1.4.0] - 2026-12-02

Rebuilds the device file manager as an Explorer-style browser with a lazy folder
tree, editable address bar, detailed file listing, and root access.

### 🗂️ Device File Manager

- The left sidebar is now a lazy-loading file tree rooted at `/` (Root) and
  `/sdcard` (Internal storage). Folders are fetched only when expanded, and the
  current path's ancestors expand automatically while navigating.
- Added an editable address bar with Back/Forward/Up history and one-click
  copy-path actions, matching Windows Explorer.
- The right pane lists modified time and size, with sortable Name/Modified/Size
  columns. Folders always sort first.
- Added a Root toggle. It probes the device's `su` dialect (toybox, Magisk, or
  legacy) once per device, then uses it for browsing, delete, export, and import.
- Added file/folder export and import, including root-only paths. Root files are
  streamed with `adb exec-out`; folders are staged under a fork-scoped
  `/data/local/tmp` directory so the adb sync service can read them.
- Added duplicate-as-copy for files and folders, with localized `Copy`/`副本`
  suffixes and collision numbering.
- Directory exports warn instead of failing when `adb pull` skips unreadable
  descendants but still copies the readable ones.
- Protected system roots (`/`, `/sdcard`, `/storage`, ...) cannot be deleted.

## [1.3.1] - 2026-12-01

### 🐚 ADB Shell

- Shell input and output are kept in a single sticky console card at the top of the
  page so long history/custom command lists do not hide the running result.
- Added a sticky custom-command search that filters commands and locates the first
  match with a highlight.
- Filtered the benign adb stderr warning `Remote PTY will not be allocated because stdin is not
  a terminal.` from spawned shell command output.

## [1.3.0] - 2026-11-28

Adds multi-display mirroring, makes the common tools available directly in the
mirror toolbar, and hardens the Logcat viewer for sustained high-volume streams.
APK installation now exposes the standard adb switches as a multi-select, and the
mirror can show a configurable floating clock.

### 🖥️ Multi-Display Mirroring

- Connected displays are detected automatically and can be selected individually.
- Selected displays are mirrored together in an adaptive grid, with configurable
  split orientation.
- Mirrors can be moved into a separate VS Code window, and right-clicking the video
  surface sends Back to the focused display.
- Display selection, navigation, and screen-power commands follow the active display.
- Each display uses its own scrcpy server jar path, re-pushed before every start.
  scrcpy's cleanup process unlinks its jar immediately, so sharing one path made
  later displays fail with `scrcpy server exited prematurely` or a bare `Aborted`.

### 🛠️ Toolbar Tools

- APK Installer, File Manager, ADB Logcat, and ADB Shell are now docked in the
  mirror toolbar by default instead of living only in the More panel.
- The toolbar measures its available width and folds only the tools that do not fit
  back into More, so narrow sidebars keep working without losing the shortcuts.

### 🕒 Floating Clock

- Added an optional clock overlay to the mirroring page, toggled from More Options.
- The clock can show or hide seconds, and its font size and background opacity are
  adjustable. Its position and settings persist with the mirror state.
- The clock moves only while its drag handle is held; the close button hides it
  immediately.

### 📦 APK Installation

- Added selectable install switches: `-r`, `-d`, `-t`, and `-g`, all enabled by
  default. Only the checked flags are passed to `adb install` / `adb install-multiple`.
- Host-side flag validation keeps the install command restricted to those four switches.

### 🐚 ADB Shell

- Added an opt-in "Run inside adb shell" toggle. When enabled, the command text is
  written to the stdin of a one-shot `adb -s <device> shell -t` process instead of
  being passed as an adb argv element, so cmd/PowerShell cannot rewrite quotes,
  redirection, or escape characters before the device shell sees them. The PTY also
  lets Stop deliver Ctrl-C to the device-side command.
- This mode is still one-shot per command: it does not preserve `cd`, variables, or
  environment between runs.
- Removed the Logcat stream from the ADB Shell page to avoid the page stalling on
  high-volume logs; use the dedicated ADB Logcat tool instead.
- Long-running commands (including custom commands) can be stopped from the page.
  Stop sends Ctrl-C over the command's PTY and resolves immediately instead of
  waiting for the device process to exit; a short fallback timer force-kills the
  adb client. Live output is forwarded as deltas at a bounded rate so a busy
  `logcat` stream no longer delays the Stop button. Stopping keeps everything
  captured so far with a `stopped` marker instead of discarding it.

### ⌨️ Custom Shell Commands

- The former quick commands are seeded into an editable JSONC config as custom
  commands, grouped by a free-form category. The config lives in the workspace's
  `.vscode/scrcpy-enhanced-shell-commands.jsonc`, or in extension global storage when no
  workspace is open, and is reloaded when the file changes.
- Commands can be imported from and exported to JSONC from the Shell page. The page
  also offers a new-command template and opens the config file in the editor.
- `{{name}}` placeholders are prompted for left to right with VS Code input boxes.
  Each variable can define a prompt, placeholder, default value and password flag in
  the JSONC file.
- Array-form commands are sent as an argv list with per-argument POSIX quoting on the
  device, so values with spaces or shell characters are not rewritten by cmd,
  PowerShell or the device shell. String-form commands remain available when shell
  operators are needed.

### 📄 Logcat

- High-volume logs are batched and throttled, with separate capped buffers and
  independent match counts for filtered results.
- Added a raw-log toggle that shows the exact adb output line without changing the
  formatted view.
- Level letters were removed from rows; levels remain visible through row colour and
  the left border, so copied text stays clean.
- Auto-scroll is now controlled only by its status-bar button. Manual scrolling and
  fast log bursts no longer switch it off silently.
- Fixed a virtual-list index race and a scroll/measurement feedback loop that could
  blank the view or trigger React error #185. A visible error boundary now replaces
  a blank page if a render error still occurs.

### 🌐 Localization

- Host strings, manifest entries, and webview UI now follow `vscode.env.language`.
  Simplified Chinese bundles were added for all new surfaces.

## [1.2.0] - 2026-08-09

Introduces an independent zoom and pan control, direct-to-clipboard screenshot
capture, and a broad performance overhaul spanning the video pipeline, log viewers,
and every ADB operation performed by the extension.

### 🔍 Zoom & Pan

Closes [#3](https://github.com/Aradhya1905/vscode-scrcpy/issues/3). The extension now
provides its own zoom control.

![Dedicated zoom control](https://raw.githubusercontent.com/Aradhya1905/vscode-scrcpy/main/images/zoom-button.png)

- **Zoom HUD**: `+` / `−` controls with a live percentage readout and a **Reset**
  action. The HUD fades 2.5s after the last change and remains visible while the
  pointer hovers over it.
- **Standard zoom steps**: the browser-standard ladder (100% → 110% → 125% → 133% …),
  spanning **25% to 400%**.
- **Ctrl + scroll wheel** zooms toward the pointer rather than scrolling the device.
- **Alt + left-drag** and **middle-drag** pan the zoomed view. The cursor changes to a
  grab handle as soon as Alt is pressed to indicate that panning is armed.
- **Zoom level persists** across sessions.

Pan and zoom are applied imperatively rather than through React state, so dragging a
zoomed view incurs no re-renders or layout thrash.

### 📸 Clipboard Screenshots

- The capture action now **copies the screenshot to the system clipboard** and
  confirms with a toast, removing the save dialog from the capture flow.
- The icon animates for the duration of the capture to indicate progress.
- Captures always use full device resolution, independent of the mirror quality
  setting.

### ✨ Features

- **Persistent mirroring**: an opt-in setting that keeps the mirror session alive
  while the sidebar is hidden, allowing an instant resume instead of a full
  reconnect.
- **Responsive device skins**: the phone frame now scales to the available panel
  space instead of a fixed 630px width.
- **Reworked toolbar and empty states**: clearer connection status with dedicated
  surfaces for the disconnected, connecting, and error cases.
- **Theme-aware styling**: the UI now follows the active VS Code theme through a
  design-token layer.

### ⚡ Performance

This release reworks how video, logs, and ADB traffic move through the extension.

**Video pipeline**

- Frames are transferred as raw `ArrayBuffer`s, one per access unit, eliminating the
  base64 encoding hop and per-byte decoding on the main thread.
- Presentation is paced on `requestAnimationFrame`, and every `VideoFrame` is
  explicitly closed, resolving a steady GPU memory leak during long sessions.
- The webview reports decode-queue saturation to the extension, which falls back to
  keyframes only until the queue recovers, degrading quality gracefully rather than
  accumulating latency.
- The decoder probes for a supported configuration instead of assuming one, fixing
  black-screen starts on some devices.
- A single stream watchdog replaces the previous per-packet read timeout.

**ADB and device data**

- One-shot ADB commands reuse the **existing mirror connection** while streaming,
  avoiding a new process, handshake, and reconnect per command.
- The installed-app list is built from **two** ADB calls instead of one per package,
  reducing a multi-second stall to near-instant.
- Device-info polling is tiered, and the device list is no longer re-enumerated on
  every poll.

**Logs and rendering**

- Logcat and shell log lists are **virtualized**, with debounced search and memoized
  rows, keeping long log sessions responsive.
- Logcat entries are batched into a single IPC message per tick rather than one
  message per line.

**Startup**

- Views and the scrcpy protocol stack are loaded **on demand**, so activating the
  sidebar no longer parses the full protocol bundle up front.
- Hidden webview surfaces suspend work entirely instead of rendering off-screen.

### 🐛 Bug Fixes

- Fixed the video decoder failing to resync when persistent mirroring resumed.
- Fixed the device skin being sized to a hardcoded 630px instead of the panel.
- Fixed a stream resync gap following buffer overflow.

### 🧹 Removed

- **Network Inspector** placeholder. Capturing app traffic requires a MITM proxy and
  a trusted CA, and Android 7+ applications ignore user-installed CAs. The feature
  could not work as intended for the relevant apps, so the placeholder entry has been
  removed rather than left pending.

## [1.1.0] - 2026-01-10

### ✨ Features

- **Clipboard Paste Support**: Added ability to paste clipboard content to connected Android devices
- **Quick Start Button**: Converted placeholder screen into a functional streaming button for faster mirror initiation
- **Connection Retry Logic**: Added automatic retry mechanism when connection to device is lost, improving reliability

### 🐛 Bug Fixes

- **Native Quality Resolution**: Fixed resolution scaling to properly support native device quality settings
- **Stream Cleanup**: Improved video stream cleanup and resource management to prevent memory leaks
- **UI Polish**: Removed unnecessary tooltip from play button in placeholder view for cleaner interface

### ⚡ Performance Improvements

- **Reduced Latency**: Set maxBframes=0 for lower latency video decoding, providing more responsive screen mirroring
- **Immediate Stream Termination**: Added AbortController for instant stream termination when stopping mirror or switching devices
- **Resource Leak Prevention**: Enhanced cleanup when switching between devices or stopping the mirror

## [1.0.0] - 2025-12-25

### Initial Release

- Android device screen mirroring directly in VS Code
- Touch controls support (tap, swipe, pinch-to-zoom)
- Device file manager
- ADB shell interface
- Logcat viewer
- App management (launch, list installed apps)
- Quality and FPS settings
- Cross-platform ADB path detection
