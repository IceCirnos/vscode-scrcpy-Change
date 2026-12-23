# AGENTS.md

## Fork identity

- Extension ID is `scrcpy-fork.vscode-scrcpy-enhanced`; every contributed command uses the `scrcpyEnhanced.*` prefix and the sidebar is `scrcpyEnhancedSidebar`. This lets the fork coexist with the original `KarthikAradhya.vscode-scrcpy` in the same VS Code.
- Fork-scoped device artifacts: `/data/local/tmp/scrcpy-enhanced-server-<displayId>.jar`, `/data/local/tmp/scrcpy-enhanced-server-probe.jar`, `.scrcpy-enhanced-screenrecord.pid`, and `.vscode/scrcpy-enhanced-shell-commands.jsonc`. Do not reuse the original plugin's paths.

## Setup and verification

- Two independent npm roots, not workspaces: root (extension) and `webview-ui/` (React/Vite). `npm run install:all` installs both.
- `npm run typecheck` checks only `src/**/*` (root `tsconfig.json`). Webview types are checked by `npm run compile:webview` (`tsc -b && vite build`). Run both; the claim in `CLAUDE.md` that root typecheck covers both is stale.
- `npm run lint` targets `src` only and uses ESLint 9's `eslint.config.js` (`.eslintrc.json` is dead); it currently defines no rules. `npm run format:check` covers `src` and `webview-ui/src`.
- Full check: `npm run typecheck && npm run compile:webview && npm run lint && npm run format:check`. There are no test scripts/deps and no CI config; do not assume a test harness exists.
- `npm run compile` = esbuild extension bundle + webview build. Watch modes are separate: `npm run watch` (extension only) and `npm run watch:webview`.
- `npm run dev` compiles then launches an Extension Development Host; `npm run debug` attaches the extension host on port 9229 (`DEBUG_PORT` overrides). `VSCODE_CLI=cursor` overrides the default `code` CLI.
- `npm run build` is the release path: clean `dist/`, `out/`, `webview-ui/dist/`; keep the previous three VSIX versions and remove older ones; typecheck; minified bundle; webview build; package VSIX. `npm run package:vsix` alone assumes those artifacts already exist.

## Wiring that is not obvious

- `package.json` `main` is `dist/extension.js`, built by `esbuild.js` from `src/extension.ts`. `out/` from the root tsconfig is not the shipped artifact; the `out/` structure in `README.md` is stale.
- Activation is `onView:scrcpyEnhancedSidebar` only. Panels and `ScrcpyService` are dynamically imported at first use because the `@yume-chan` protocol stack is ~63% of the bundle. Never add top-level imports of them to the activation path in `src/extension.ts`.
- The sidebar registers with `retainContextWhenHidden: true`: persistent mirroring depends on keeping the webview DOM and decoder alive, and the option cannot be toggled per setting.
- `media/webview.html` is a template: each view/panel replaces `{{viewMode}}` (`sidebar` or `panel`) and `{{initialState}}`. View selection comes from injected `window.__VSCODE_SCRCPY_INITIAL_STATE__ = { view: 'fileManager' | 'shellLogs' | 'logcat' }`; the `document.body.dataset.viewMode` routing described in `webview-ui/CLAUDE.md` is stale.
- Vite contract: `base: './'`, output `../media/build/`, fixed `webview.js`/`webview.css`, hashed lazy chunks in `chunks/`. Do not rename outputs without updating `media/webview.html` and every view/panel HTML builder. Importing shared components through the `../components` barrel from a lazy app chunk defeats the code split; `type="module"` on the entry script is required.
- Video crosses the boundary as transferred `ArrayBuffer`s (`video-config` / `video` / `video-reset`). SPS+PPS are prepended to every keyframe, and no non-keyframe is forwarded during a gap—including webview-reported backpressure gaps. Host-side gating lives in `src/services/VideoFrameForwarder.ts`, not in panels/views.
- One-shot ADB calls go through `src/services/AdbCommandRunner.ts`: the live mirror socket when a session owns the device, spawned `adb` otherwise. Do not spawn from services or retry across backends. The ADB server is `127.0.0.1:5037`; `assets/scrcpy-server` is pushed to `/data/local/tmp/scrcpy-enhanced-server-<displayId>.jar` (and `scrcpy-enhanced-server-probe.jar` for display enumeration). The scrcpy server's cleanup process unlinks its own jar immediately after launch, so each display must use a distinct path and `ScrcpyService.startDisplay()` must re-push it; sharing one path makes later displays exit prematurely or abort with a bare `Aborted` message.
- Windows `adb` mangles non-ASCII local paths when it derives names: `push <dir>` truncates the remote filename and `pull <dir>` fails with `Illegal byte sequence`. `DeviceFileService` therefore pushes to explicit remote file/folder paths, pulls files with `exec-out cat` into the local path, and uses a recursive per-entry fallback for Unicode directories. Keep directory destinations out of bare `adb push`/`pull` for user paths.
- Keep `ESBUILD_WATCH_START` / `ESBUILD_WATCH_READY` logs in `esbuild.js`; `.vscode/tasks.json` uses them as background watch readiness markers.
- `.vscodeignore` must keep `**/*.map` excluded and must not reintroduce a `!dist/**` include—a prior negation shipped an ~894 KB source map.

## Localization

- UI follows `vscode.env.language` (`zh-*` → Simplified Chinese, otherwise English). Host strings use `vscode.l10n.t()` with `l10n/bundle.l10n.zh-cn.json`; manifest strings use `%key%` with `package.nls*.json`; webview strings use `t()` from `webview-ui/src/i18n` with shards `zhCore` / `zhApps` / `zhLogs`.
- `src/i18n.ts`'s `webviewInitialState()` injects `language` into `{{initialState}}`; `webview-ui/src/main.tsx` calls `setLocale()` before React mounts. Use that helper for any new webview surface or the UI will stay English.
- `package.json`'s `l10n` field must be a string relative path (`./l10n`), not an object; a wrong shape makes activation fail before any view renders.
- Dictionary keys are the exact English source strings with `{0}` placeholders. Add an entry whenever you wrap a new string; missing keys silently fall back to English.

## Docs and conventions

- Deep pattern references: `src/CLAUDE.md` (services, lazy loading, forwarder) and `webview-ui/CLAUDE.md` (memo/hooks, decoder, CSS chunking). Trust executable config and scripts where they disagree with docs.
- `webview-ui/src/types/index.js` and `index.js.map` are stale generated leftovers; edit `index.ts`.
- `CLAUDE.md` requests `feature/*` branches from `main`, conventional commits, and typecheck/lint/format before PRs; no hooks or CI enforce them.
