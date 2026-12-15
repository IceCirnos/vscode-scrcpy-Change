import * as vscode from 'vscode';
import { l10n } from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { webviewInitialState } from '../i18n';
import { AdbShellService, ShellCommandResult } from '../services/AdbShellService';
import { ShellExecutionOptions, ShellOutputChunk } from '../services/AdbCommandRunner';
import { ShellCommandConfigService } from '../services/ShellCommandConfigService';
import {
    CustomShellCommand,
    extractVariablesFromCommand,
    getCommandSteps,
    stripAdbShellPrefix,
    stripAdbShellPrefixFromString,
    substituteVariables,
} from '../services/shellCommandUtils';
import { DeviceManager } from '../services/DeviceManager';

interface ActiveShellExecution {
    controller: AbortController;
    command: string;
    pendingStdout: string[];
    pendingStderr: string[];
    lastProgressAt: number;
    progressTimer?: NodeJS.Timeout;
}

/** Logcat can emit thousands of chunks per second; the UI only needs ~10 fps. */
const SHELL_PROGRESS_INTERVAL_MS = 100;

export class ShellLogsPanel {
    public static currentPanel: ShellLogsPanel | undefined;
    public static readonly viewType = 'scrcpyEnhancedShellLogs';

    private readonly _panel: vscode.WebviewPanel;
    private readonly _context: vscode.ExtensionContext;
    private readonly _extensionUri: vscode.Uri;
    private _disposables: vscode.Disposable[] = [];

    private _shellService: AdbShellService;
    private _commandConfig: ShellCommandConfigService;
    private _configListener: vscode.Disposable;
    private _deviceManager: DeviceManager;

    private _currentDeviceId: string | null = null;
    private _activeShell?: ActiveShellExecution;

    public static createOrShow(context: vscode.ExtensionContext): void {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;

        if (ShellLogsPanel.currentPanel) {
            ShellLogsPanel.currentPanel._panel.reveal(column);
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            ShellLogsPanel.viewType,
            l10n.t('ADB Shell'),
            column || vscode.ViewColumn.One,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [context.extensionUri],
            }
        );

        ShellLogsPanel.currentPanel = new ShellLogsPanel(panel, context);
    }

    private constructor(panel: vscode.WebviewPanel, context: vscode.ExtensionContext) {
        this._panel = panel;
        this._context = context;
        this._extensionUri = context.extensionUri;

        this._shellService = new AdbShellService(context);
        this._commandConfig = new ShellCommandConfigService(context, () =>
            this._shellService.getQuickCommands().map((quick) => ({
                id: quick.id,
                label: quick.label,
                description: quick.description,
                category: quick.category,
                icon: quick.icon,
                // Built-ins rely on shell operators, so keep their raw string form.
                command: quick.command,
            }))
        );
        this._configListener = this._commandConfig.onChange((commands) => {
            this._postMessage({ type: 'shell-custom-commands', commands });
        });

        this._deviceManager = new DeviceManager(context, {
            onDeviceList: (devices) => {
                this._postMessage({ type: 'device-list', devices });
            },
            onError: (error) => {
                this._postMessage({ type: 'error', message: error });
            },
        });

        this._panel.webview.html = this._getHtmlForWebview();

        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

        this._panel.webview.onDidReceiveMessage(
            async (message) => {
                await this._handleMessage(message);
            },
            null,
            this._disposables
        );
    }

    private async _handleMessage(message: any): Promise<void> {
        switch (message.command) {
            case 'ready':
                await this._onReady();
                break;
            case 'get-device-list':
                await this._deviceManager.refreshDeviceList();
                break;
            case 'connect-wireless':
                await this._connectWireless(message.ip);
                break;
            case 'select-device':
                await this._selectDevice(message.deviceId);
                break;

            // Shell
            case 'shell-execute':
                await this._executeShellCommand(message.shellCommand, message.interactive === true);
                break;
            case 'shell-stop-shell':
                this._stopShell();
                break;
            case 'shell-get-custom-commands':
                await this._loadCommands();
                break;
            case 'shell-run-custom':
                await this._runCustomCommand(message.id);
                break;
            case 'shell-add-custom':
                await this._commandConfig.addTemplate();
                break;
            case 'shell-open-custom-config':
                await this._commandConfig.openInEditor();
                break;
            case 'shell-import-custom':
                try {
                    await this._commandConfig.importFromFile();
                } catch (error) {
                    void vscode.window.showErrorMessage(
                        l10n.t('Import failed: {0}', this._errorMessage(error))
                    );
                }
                break;
            case 'shell-export-custom':
                try {
                    await this._commandConfig.exportToFile();
                } catch (error) {
                    void vscode.window.showErrorMessage(
                        l10n.t('Export failed: {0}', this._errorMessage(error))
                    );
                }
                break;
            case 'shell-get-history':
                this._sendHistory();
                break;
            case 'shell-clear-history':
                this._shellService.clearHistory();
                this._sendHistory();
                break;
            case 'shell-get-suggestions':
                this._sendSuggestions(message.partial);
                break;
            case 'shell-open-terminal':
                this._openTerminal();
                break;
            case 'shell-adb-root':
                await this._runAdbRoot();
                break;
        }
    }

    private async _onReady(): Promise<void> {
        await this._deviceManager.refreshDeviceList();
        await this._loadCommands();
        this._sendHistory();

        // Try to auto-select a preferred device (if available)
        try {
            const deviceId = (await this._deviceManager.getPreferredDevice()) || null;
            if (deviceId) {
                await this._selectDevice(deviceId);
            }
        } catch {
            // ignore
        }
    }

    private async _selectDevice(deviceId: string): Promise<void> {
        this._currentDeviceId = deviceId;
        await this._deviceManager.selectDevice(deviceId);
        this._postMessage({ type: 'device-selected', deviceId });
    }

    private async _connectWireless(ip: unknown): Promise<void> {
        const target = typeof ip === 'string' ? ip.trim() : '';
        if (!target) {
            this._postMessage({
                type: 'wireless-connect-result',
                success: false,
                message: l10n.t('IP address is required'),
                ip: target,
            });
            return;
        }
        try {
            const output = await this._deviceManager.connectWireless(target);
            this._postMessage({
                type: 'wireless-connect-result',
                success: true,
                message: output || l10n.t('Connected to {0}', target),
                ip: target,
            });
        } catch (error) {
            this._postMessage({
                type: 'wireless-connect-result',
                success: false,
                message: this._errorMessage(error),
                ip: target,
            });
        }
    }

    private async _executeShellCommand(command: string, interactive = false): Promise<void> {
        const safeCmd = typeof command === 'string' ? command : '';

        if (!this._currentDeviceId) {
            this._postMessage({
                type: 'shell-output',
                result: {
                    command: safeCmd,
                    stdout: '',
                    stderr: l10n.t('No device selected'),
                    exitCode: 1,
                    duration: 0,
                },
            });
            return;
        }

        const deviceId = this._currentDeviceId;
        await this._startShellExecution(safeCmd, (options) =>
            this._shellService.executeCommand(deviceId, safeCmd, interactive, options)
        );
    }

    /**
     * Runs one Shell-page command with a stop handle and live output. The runner
     * resolves an aborted command with its partial output, so the final
     * `shell-output` message still shows everything captured before the stop.
     */
    private async _startShellExecution(
        displayCommand: string,
        run: (options: ShellExecutionOptions) => Promise<ShellCommandResult>
    ): Promise<void> {
        if (this._activeShell) {
            return;
        }

        const controller = new AbortController();
        const active: ActiveShellExecution = {
            controller,
            command: displayCommand,
            pendingStdout: [],
            pendingStderr: [],
            lastProgressAt: 0,
        };
        this._activeShell = active;

        // Send only the new bytes. Posting the whole accumulated log at every tick
        // would still flood the webview on a busy `logcat` stream.
        const postProgress = (): void => {
            if (this._activeShell !== active) {
                return;
            }
            const stdout = active.pendingStdout.join('');
            const stderr = active.pendingStderr.join('');
            active.pendingStdout = [];
            active.pendingStderr = [];
            if (!stdout && !stderr) {
                return;
            }
            this._postMessage({
                type: 'shell-progress',
                command: active.command,
                stdout,
                stderr,
                append: true,
            });
        };

        const onOutput = (chunk: ShellOutputChunk): void => {
            if (this._activeShell !== active) {
                return;
            }
            if (chunk.stream === 'stdout') {
                active.pendingStdout.push(chunk.text);
            } else {
                active.pendingStderr.push(chunk.text);
            }

            // Forward at most one message per interval. Logcat otherwise floods
            // the webview queue, delaying the final `shell-output` (and with it
            // the Stop button's reset) by seconds.
            const elapsed = Date.now() - active.lastProgressAt;
            if (elapsed >= SHELL_PROGRESS_INTERVAL_MS) {
                active.lastProgressAt = Date.now();
                postProgress();
                return;
            }
            if (active.progressTimer) {
                return;
            }
            active.progressTimer = setTimeout(() => {
                active.progressTimer = undefined;
                active.lastProgressAt = Date.now();
                postProgress();
            }, SHELL_PROGRESS_INTERVAL_MS - elapsed);
        };

        try {
            const result = await run({ signal: controller.signal, onOutput });
            this._postMessage({ type: 'shell-output', result });
        } catch (error) {
            this._postShellError(displayCommand, this._errorMessage(error));
        } finally {
            if (active.progressTimer) {
                clearTimeout(active.progressTimer);
                active.progressTimer = undefined;
            }
            if (this._activeShell === active) {
                this._activeShell = undefined;
            }
        }
    }

    /**
     * Restart adbd as root once on the selected device. This is host-side
     * `adb root`; the shell console cannot run it inside the device shell.
     */
    private async _runAdbRoot(): Promise<void> {
        const deviceId = this._currentDeviceId;
        if (!deviceId) {
            void vscode.window.showWarningMessage(l10n.t('No device selected'));
            return;
        }
        await this._startShellExecution('adb root', async () => ({
            ...(await this._shellService.executeAdbCommand(deviceId, ['root'])),
            command: 'adb root',
        }));
    }

    private _stopShell(): void {
        this._activeShell?.controller.abort();
    }

    /**
     * Opens a regular integrated terminal (the user's default shell) with
     * `ANDROID_SERIAL` scoped to the selected device. adb honours that variable
     * on Windows cmd/PowerShell, Git Bash, macOS zsh and Linux bash, so no
     * shell-specific command or `adb shell` session is needed.
     */
    private _openTerminal(): void {
        const deviceId = this._currentDeviceId;
        if (!deviceId) {
            void vscode.window.showWarningMessage(l10n.t('No device selected'));
            return;
        }

        try {
            const terminal = vscode.window.createTerminal({
                name: l10n.t('ADB terminal ({0})', deviceId),
                env: { ANDROID_SERIAL: deviceId },
                location: vscode.TerminalLocation.Editor,
                iconPath: new vscode.ThemeIcon('terminal'),
            });
            terminal.show();
        } catch (error) {
            void vscode.window.showErrorMessage(
                l10n.t('Failed to open terminal: {0}', this._errorMessage(error))
            );
        }
    }

    private async _loadCommands(): Promise<void> {
        try {
            const commands = await this._commandConfig.load();
            this._postMessage({ type: 'shell-custom-commands', commands });
        } catch (error) {
            this._postMessage({
                type: 'shell-custom-commands',
                commands: [],
                error: this._errorMessage(error),
            });
        }
    }

    /**
     * Prompts for every {{variable}} from left to right with VS Code's input box,
     * then executes the command with per-argument POSIX quoting by default.
     */
    private async _runCustomCommand(id: string): Promise<void> {
        const command = this._commandConfig.getCommands().find((item) => item.id === id) as
            | (CustomShellCommand & Record<string, unknown>)
            | undefined;
        if (!command) {
            return;
        }
        if (!this._currentDeviceId) {
            this._postShellError(command.label, l10n.t('No device selected'));
            return;
        }

        const steps = getCommandSteps(command as unknown as Record<string, unknown>);
        if (steps.length === 0) {
            return;
        }
        const names = extractVariablesFromCommand(command as unknown as Record<string, unknown>);
        const values: Record<string, string> = {};
        for (const name of names) {
            const meta = command.variables?.find((variable) => variable.name === name);
            const value = await vscode.window.showInputBox({
                title: command.label,
                prompt: meta?.prompt || l10n.t('Enter value for {0}', name),
                placeHolder: meta?.placeHolder,
                value: meta?.defaultValue,
                password: meta?.password === true,
                ignoreFocusOut: true,
            });
            // Cancelled: nothing is executed.
            if (value === undefined) {
                return;
            }
            values[name] = value;
        }

        const deviceId = this._currentDeviceId;
        const display = steps
            .map((step) =>
                Array.isArray(step)
                    ? stripAdbShellPrefix(step)
                          .map((part) => substituteVariables(part, values))
                          .join(' ')
                    : stripAdbShellPrefixFromString(substituteVariables(step, values))
            )
            .join(' && ');

        await this._startShellExecution(display, async (options) => {
            let stdout = '';
            let stderr = '';
            let exitCode = 0;
            let duration = 0;
            let stopped = false;
            for (let i = 0; i < steps.length; i++) {
                const step = steps[i];
                const result = Array.isArray(step)
                    ? await this._shellService.executeArgv(
                          deviceId,
                          stripAdbShellPrefix(step).map((part) =>
                              substituteVariables(part, values)
                          ),
                          options
                      )
                    : await this._shellService.executeCommand(
                          deviceId,
                          stripAdbShellPrefixFromString(substituteVariables(step, values)),
                          false,
                          options
                      );

                if (steps.length > 1) {
                    const sep = `$ ${result.command}`;
                    stdout += (stdout ? '\n' : '') + sep + '\n' + result.stdout;
                    if (result.stderr) {
                        stderr += (stderr ? '\n' : '') + sep + '\n' + result.stderr;
                    }
                } else {
                    stdout += result.stdout;
                    stderr += result.stderr;
                }
                exitCode = result.exitCode;
                duration += result.duration;
                stopped = result.stopped === true;
                if (result.exitCode !== 0 || result.stopped) {
                    return { command: display, stdout, stderr, exitCode, duration, stopped };
                }
            }
            return { command: display, stdout, stderr, exitCode, duration, stopped };
        });
    }

    private _postShellError(command: string, message: string): void {
        this._postMessage({
            type: 'shell-output',
            result: { command, stdout: '', stderr: message, exitCode: 1, duration: 0 },
        });
    }

    private _errorMessage(error: unknown): string {
        return error instanceof Error ? error.message : String(error);
    }

    private _sendHistory(): void {
        const history = this._shellService.getHistory();
        this._postMessage({ type: 'shell-history', history });
    }

    private _sendSuggestions(partial: string): void {
        const suggestions = this._shellService.getCommandSuggestions(partial || '');
        this._postMessage({ type: 'shell-suggestions', suggestions });
    }

    private _postMessage(message: any): void {
        void this._panel.webview.postMessage(message);
    }

    private _getHtmlForWebview(): string {
        const styleUri = this._panel.webview.asWebviewUri(
            vscode.Uri.joinPath(this._extensionUri, 'media', 'build', 'webview.css')
        );
        const scriptUri = this._panel.webview.asWebviewUri(
            vscode.Uri.joinPath(this._extensionUri, 'media', 'build', 'webview.js')
        );

        const htmlPath = path.join(this._extensionUri.fsPath, 'media', 'webview.html');
        let html = fs.readFileSync(htmlPath, 'utf8');

        const initialState = {
            view: 'shellLogs',
        };

        html = html.replace(/{{styleUri}}/g, styleUri.toString());
        html = html.replace(/{{scriptUri}}/g, scriptUri.toString());
        html = html.replace(/{{cspSource}}/g, this._panel.webview.cspSource);
        html = html.replace(/{{viewMode}}/g, 'panel');
        html = html.replace(/{{initialState}}/g, webviewInitialState(initialState));

        return html;
    }

    public dispose(): void {
        ShellLogsPanel.currentPanel = undefined;
        this._stopShell();
        this._configListener.dispose();
        this._commandConfig.dispose();
        this._panel.dispose();

        while (this._disposables.length) {
            const d = this._disposables.pop();
            d?.dispose();
        }
    }
}
