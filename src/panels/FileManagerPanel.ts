import * as vscode from 'vscode';
import { l10n } from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { webviewInitialState } from '../i18n';
import { DeviceManager } from '../services/DeviceManager';
import { DeviceFileService, normalizeRemotePath } from '../services/DeviceFileService';

type SortKey = 'name' | 'mtime' | 'size';

/** Last browsing location for one device, restored when the panel reopens. */
interface SavedLocation {
    path: string;
    root: boolean;
    expanded: string[];
    sortKey: SortKey;
    sortDir: 1 | -1;
}

interface SavedFileManagerState {
    lastDeviceId?: string;
    locations: Record<string, SavedLocation>;
}

const SAVED_STATE_KEY = 'scrcpyEnhanced.fileManager.state';
const MAX_SAVED_DEVICES = 20;

/** Accepts a pasted Windows/POSIX path, a quoted path, or a file:// URI. */
function normalizeLocalPath(raw: string): string {
    let value = stripInvisiblePathChars(raw).trim();
    if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
    ) {
        value = value.slice(1, -1).trim();
    }
    if (/^file:\/\//i.test(value)) {
        try {
            value = fileURLToPath(value);
        } catch {
            // Leave it as-is; the caller reports a missing-path error.
        }
    }
    if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) {
        value = path.join(os.homedir(), value.slice(1));
    }
    return value;
}

/**
 * Strip directional/zero-width marks that come along when a path is copied
 * from chat, logs or a browser. They are invisible but make fs.existsSync and
 * adb treat the path as a different (non-existent) string.
 */
function stripInvisiblePathChars(value: string): string {
    return (value || '').replace(
        /[\u0000-\u001F\u007F\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g,
        ''
    );
}

/** A host path (or URI) pasted where an Android path is expected. */
function isHostPath(value: string): boolean {
    return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\') || /^file:\/\//i.test(value);
}

export class FileManagerPanel {
    public static currentPanel: FileManagerPanel | undefined;
    public static readonly viewType = 'scrcpyEnhancedFileManager';

    private readonly _panel: vscode.WebviewPanel;
    private readonly _context: vscode.ExtensionContext;
    private readonly _extensionUri: vscode.Uri;
    private _disposables: vscode.Disposable[] = [];

    private _deviceManager: DeviceManager | null = null;
    private _fileService: DeviceFileService;
    private readonly _cacheDir: vscode.Uri;
    private _savedState: SavedFileManagerState;

    public static createOrShow(context: vscode.ExtensionContext) {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;

        if (FileManagerPanel.currentPanel) {
            FileManagerPanel.currentPanel._panel.reveal(column);
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            FileManagerPanel.viewType,
            l10n.t('Device File Manager'),
            column || vscode.ViewColumn.One,
            {
                enableScripts: true,
                // Keep the React tree (path, tree expansion, sort order) alive
                // while another editor tab is focused. Without this VS Code
                // destroys the webview context and every return starts over.
                retainContextWhenHidden: true,
                localResourceRoots: [context.extensionUri, context.globalStorageUri],
            }
        );

        FileManagerPanel.currentPanel = new FileManagerPanel(panel, context);
    }

    public static kill() {
        FileManagerPanel.currentPanel?._panel.dispose();
    }

    private constructor(panel: vscode.WebviewPanel, context: vscode.ExtensionContext) {
        this._panel = panel;
        this._context = context;
        this._extensionUri = context.extensionUri;
        this._fileService = new DeviceFileService();
        this._cacheDir = vscode.Uri.joinPath(context.globalStorageUri, 'file-manager-cache');
        const storedState = context.globalState.get<SavedFileManagerState>(SAVED_STATE_KEY);
        this._savedState =
            storedState && typeof storedState === 'object' && storedState.locations
                ? storedState
                : { locations: {} };

        this._deviceManager = new DeviceManager(context, {
            onDeviceList: (devices) => {
                this._panel.webview.postMessage({ type: 'device-list', devices });
            },
            onError: (error) => {
                this._panel.webview.postMessage({ type: 'error', message: error });
            },
        });

        this._panel.webview.html = this._getHtmlForWebview();
        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

        this._panel.webview.onDidReceiveMessage(
            async (message) => {
                switch (message.command) {
                    case 'ready':
                        await this._handleReady();
                        break;
                    case 'get-device-list':
                        await this._deviceManager?.refreshDeviceList();
                        break;
                    case 'connect-wireless':
                        await this._handleConnectWireless(message.ip);
                        break;
                    case 'select-device':
                        await this._handleSelectDevice(message.deviceId);
                        break;
                    case 'fm-list-dir':
                        await this._handleListDir(
                            message.path,
                            message.root === true,
                            message.requestId,
                            message.deviceId
                        );
                        break;
                    case 'fm-list-tree':
                        await this._handleListTree(
                            message.path,
                            message.root === true,
                            message.requestId,
                            message.deviceId
                        );
                        break;
                    case 'fm-check-root':
                        await this._handleCheckRoot(message.deviceId);
                        break;
                    case 'fm-open-file':
                        await this._handleOpenFile(
                            message.path,
                            message.root === true,
                            message.deviceId
                        );
                        break;
                    case 'fm-delete':
                        await this._handleDelete(
                            message.path,
                            message.isDir === true,
                            message.root === true,
                            message.deviceId
                        );
                        break;
                    case 'fm-export':
                        await this._handleExport(
                            message.path,
                            message.isDir === true,
                            message.root === true,
                            message.deviceId
                        );
                        break;
                    case 'fm-import':
                        await this._handleImport(
                            message.path,
                            message.root === true,
                            message.deviceId,
                            message.mode === 'files' || message.mode === 'folder'
                                ? message.mode
                                : undefined
                        );
                        break;
                    case 'fm-quick-import':
                        await this._handleQuickImport(message);
                        break;
                    case 'fm-quick-export':
                        await this._handleQuickExport(message);
                        break;
                    case 'fm-duplicate':
                        await this._handleDuplicate(
                            message.path,
                            message.isDir === true,
                            message.root === true,
                            message.deviceId
                        );
                        break;
                    case 'fm-rename':
                        await this._handleRename(
                            message.path,
                            message.name,
                            message.root === true,
                            message.deviceId
                        );
                        break;
                    case 'fm-save-state':
                        await this._handleSaveState(message);
                        break;
                }
            },
            null,
            this._disposables
        );
    }

    private async _handleReady() {
        await this._deviceManager?.refreshDeviceList();

        // Try to resolve a preferred device and tell the UI, so it can auto-load listings.
        try {
            const devices = (await this._deviceManager?.enumerateDevices()) ?? [];
            const savedDeviceId = this._savedState.lastDeviceId;
            const savedDeviceConnected =
                savedDeviceId !== undefined &&
                devices.some((device) => device.id === savedDeviceId && device.status === 'device');
            const deviceId =
                (savedDeviceConnected ? savedDeviceId : null) ||
                (await this._deviceManager?.getPreferredDevice()) ||
                null;
            if (deviceId) {
                await this._deviceManager?.selectDevice(deviceId);
                this._panel.webview.postMessage({ type: 'device-selected', deviceId });
            }
        } catch {
            // Ignore; UI will show "no device selected" until user picks one.
        }
    }

    private async _handleSelectDevice(deviceId: string) {
        if (!this._deviceManager) return;
        await this._deviceManager.selectDevice(deviceId);
        this._panel.webview.postMessage({ type: 'device-selected', deviceId });
    }

    private async _handleConnectWireless(ip: unknown): Promise<void> {
        const target = typeof ip === 'string' ? ip.trim() : '';
        if (!target) {
            this._panel.webview.postMessage({
                type: 'wireless-connect-result',
                success: false,
                message: l10n.t('IP address is required'),
                ip: target,
            });
            return;
        }
        try {
            const output = await this._deviceManager?.connectWireless(target);
            this._panel.webview.postMessage({
                type: 'wireless-connect-result',
                success: true,
                message: output || l10n.t('Connected to {0}', target),
                ip: target,
            });
        } catch (error) {
            this._panel.webview.postMessage({
                type: 'wireless-connect-result',
                success: false,
                message: error instanceof Error ? error.message : String(error),
                ip: target,
            });
        }
    }

    private async _resolveDevice(requestedDeviceId?: string): Promise<string | null> {
        return (
            requestedDeviceId ||
            this._deviceManager?.getCurrentDeviceId() ||
            (await this._deviceManager?.getPreferredDevice()) ||
            null
        );
    }

    private _noDeviceMessage(): string {
        return l10n.t('No Android device connected. Connect a device (adb devices) and try again.');
    }

    private async _handleListDir(
        dirPath: string,
        root: boolean,
        requestId: number | undefined,
        requestedDeviceId?: string
    ) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({ type: 'error', message: msg, requestId });
            vscode.window.showErrorMessage(msg);
            return;
        }

        try {
            const normalizedPath =
                typeof dirPath === 'string' && dirPath.trim() ? dirPath.trim() : '/';
            const entries = await this._fileService.listDir(deviceId, normalizedPath, root);
            this._panel.webview.postMessage({
                type: 'fm-dir',
                deviceId,
                path: normalizedPath,
                entries,
                root,
                requestId,
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'error',
                message: l10n.t('Failed to list {0}: {1}', dirPath, msg),
                requestId,
            });
        }
    }

    private async _handleListTree(
        dirPath: string,
        root: boolean,
        requestId: number | undefined,
        requestedDeviceId?: string
    ) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            this._panel.webview.postMessage({
                type: 'fm-tree',
                path: dirPath,
                entries: [],
                root,
                requestId,
                error: this._noDeviceMessage(),
            });
            return;
        }

        try {
            const normalizedPath =
                typeof dirPath === 'string' && dirPath.trim() ? dirPath.trim() : '/';
            const entries = await this._fileService.listDirs(deviceId, normalizedPath, root);
            this._panel.webview.postMessage({
                type: 'fm-tree',
                deviceId,
                path: normalizedPath,
                entries,
                root,
                requestId,
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-tree',
                path: dirPath,
                entries: [],
                root,
                requestId,
                error: l10n.t('Failed to list {0}: {1}', dirPath, msg),
            });
        }
    }

    private async _handleCheckRoot(requestedDeviceId?: string) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            this._panel.webview.postMessage({
                type: 'fm-root-status',
                available: false,
                message: this._noDeviceMessage(),
            });
            return;
        }

        const available = await this._fileService.checkRoot(deviceId);
        this._panel.webview.postMessage({
            type: 'fm-root-status',
            deviceId,
            available,
            message: available ? undefined : l10n.t('Root access is not available on this device.'),
        });
    }

    private async _handleOpenFile(remotePath: string, root: boolean, requestedDeviceId?: string) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({
                type: 'fm-open-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(msg);
            return;
        }

        const rp = typeof remotePath === 'string' ? remotePath.trim() : '';
        if (!rp) {
            this._panel.webview.postMessage({
                type: 'fm-open-result',
                success: false,
                message: l10n.t('Missing file path'),
            });
            return;
        }

        try {
            await vscode.workspace.fs.createDirectory(this._cacheDir);

            const fileName = DeviceFileService.makeCacheFileName(rp);
            const localFsPath = path.join(this._cacheDir.fsPath, fileName);

            if (fs.existsSync(localFsPath)) {
                try {
                    fs.unlinkSync(localFsPath);
                } catch {
                    // ignore
                }
            }

            await this._fileService.pullFile(deviceId, rp, localFsPath, root);

            // Open in OS default app (Windows will show "Open with..." if no association exists).
            const ok = await vscode.env.openExternal(vscode.Uri.file(localFsPath));
            if (!ok) {
                await this._openWithOsDefault(localFsPath);
            }

            this._panel.webview.postMessage({
                type: 'fm-open-result',
                success: true,
                message: l10n.t('Opening file...'),
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-open-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(l10n.t('Failed to open file: {0}', msg));
        }
    }

    private async _handleDelete(
        remotePath: string,
        isDir: boolean,
        root: boolean,
        requestedDeviceId?: string
    ) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({
                type: 'fm-delete-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(msg);
            return;
        }

        const rp = typeof remotePath === 'string' ? remotePath.trim() : '';
        if (!rp) {
            this._panel.webview.postMessage({
                type: 'fm-delete-result',
                success: false,
                message: l10n.t('Missing file path'),
            });
            return;
        }

        try {
            await this._fileService.deletePath(deviceId, rp, isDir, root);
            this._panel.webview.postMessage({
                type: 'fm-delete-result',
                success: true,
                message: l10n.t('Deleted.'),
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-delete-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(l10n.t('Failed to delete: {0}', msg));
        }
    }

    private async _handleExport(
        remotePath: string,
        isDir: boolean,
        root: boolean,
        requestedDeviceId?: string
    ) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(msg);
            return;
        }

        const rp = typeof remotePath === 'string' ? remotePath.trim() : '';
        if (!rp) {
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: l10n.t('Missing file path'),
            });
            return;
        }

        let localTarget: string;
        if (isDir) {
            const picked = await vscode.window.showOpenDialog({
                canSelectMany: false,
                canSelectFiles: false,
                canSelectFolders: true,
                openLabel: l10n.t('Select destination folder'),
            });
            if (!picked || picked.length === 0) {
                this._panel.webview.postMessage({
                    type: 'fm-export-result',
                    success: false,
                    cancelled: true,
                    message: '',
                });
                return;
            }
            localTarget = picked[0].fsPath;
        } else {
            const baseName = path.posix.basename(rp.replace(/\\/g, '/')) || 'export';
            const safeName = baseName.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_') || 'export';
            const picked = await vscode.window.showSaveDialog({
                saveLabel: l10n.t('Save exported file'),
                defaultUri: vscode.Uri.file(path.join(os.homedir(), safeName)),
            });
            if (!picked) {
                this._panel.webview.postMessage({
                    type: 'fm-export-result',
                    success: false,
                    cancelled: true,
                    message: '',
                });
                return;
            }
            localTarget = picked.fsPath;
        }

        try {
            this._panel.webview.postMessage({ type: 'fm-operation-started', operation: 'export' });
            const warning = await this._fileService.exportPath(
                deviceId,
                rp,
                localTarget,
                isDir,
                root
            );
            if (warning) {
                const message = l10n.t(
                    'Exported to {0}, but some items could not be read.',
                    localTarget
                );
                this._panel.webview.postMessage({
                    type: 'fm-export-result',
                    success: true,
                    message,
                });
                vscode.window.showWarningMessage(message);
            } else {
                this._panel.webview.postMessage({
                    type: 'fm-export-result',
                    success: true,
                    message: l10n.t('Exported to {0}.', localTarget),
                });
            }
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(l10n.t('Failed to export: {0}', msg));
        }
    }

    private async _handleImport(
        remoteDir: string,
        root: boolean,
        requestedDeviceId?: string,
        browseMode?: 'files' | 'folder'
    ) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(msg);
            return;
        }

        const rawDir = stripInvisiblePathChars(
            typeof remoteDir === 'string' ? remoteDir : ''
        ).trim();
        if (!rawDir) {
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: l10n.t('Missing remote path'),
            });
            return;
        }
        if (isHostPath(rawDir)) {
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: l10n.t('Device path must start with "/", for example /sdcard/Download.'),
            });
            return;
        }
        const dir = normalizeRemotePath(rawDir);
        const mode = browseMode
            ? { mode: browseMode }
            : await vscode.window.showQuickPick(
                  [
                      {
                          label: l10n.t('Import files'),
                          description: l10n.t('One or more files'),
                          mode: 'files' as const,
                      },
                      {
                          label: l10n.t('Import folder'),
                          description: l10n.t('A folder and its contents'),
                          mode: 'folder' as const,
                      },
                  ],
                  { placeHolder: l10n.t('Import into {0}', dir) }
              );
        if (!mode) {
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                cancelled: true,
                message: '',
            });
            return;
        }

        const picked =
            mode.mode === 'files'
                ? await vscode.window.showOpenDialog({
                      canSelectMany: true,
                      canSelectFiles: true,
                      canSelectFolders: false,
                      openLabel: l10n.t('Import files'),
                  })
                : await vscode.window.showOpenDialog({
                      canSelectMany: false,
                      canSelectFiles: false,
                      canSelectFolders: true,
                      openLabel: l10n.t('Import folder'),
                  });

        if (!picked || picked.length === 0) {
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                cancelled: true,
                message: '',
            });
            return;
        }

        try {
            this._panel.webview.postMessage({ type: 'fm-operation-started', operation: 'import' });
            await this._fileService.importPaths(
                deviceId,
                dir,
                picked.map((uri) => uri.fsPath),
                root
            );
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: true,
                message: l10n.t('Imported {0} item(s).', picked.length),
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(l10n.t('Failed to import: {0}', msg));
        }
    }

    private async _handleQuickImport(message: {
        remoteDir?: string;
        localPaths?: string[];
        deviceId?: string;
        root?: boolean;
    }): Promise<void> {
        const deviceId = await this._resolveDevice(message.deviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: msg,
            });
            return;
        }

        const rawDir = stripInvisiblePathChars(
            typeof message.remoteDir === 'string' ? message.remoteDir : ''
        ).trim();
        if (!rawDir || isHostPath(rawDir)) {
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: l10n.t('Device path must start with "/", for example /sdcard/Download.'),
            });
            return;
        }
        const dir = normalizeRemotePath(rawDir);

        const localPaths = (Array.isArray(message.localPaths) ? message.localPaths : [])
            .map(normalizeLocalPath)
            .filter(Boolean);
        if (localPaths.length === 0) {
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: l10n.t('Nothing to import.'),
            });
            return;
        }

        const missing = localPaths.find((localPath) => !fs.existsSync(localPath));
        if (missing) {
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: l10n.t('Local path does not exist: {0}', missing),
            });
            return;
        }

        // A trailing slash means "import into this folder". Without it an existing
        // folder is still a folder; a new path becomes the new name for one item.
        let toPath: string | undefined;
        if (!rawDir.endsWith('/')) {
            const info = await this._fileService
                .statPath(deviceId, dir, message.root === true)
                .catch(() => undefined);
            if (localPaths.length === 1) {
                if (info && !info.isDir) toPath = dir;
            } else if (!info?.isDir) {
                this._panel.webview.postMessage({
                    type: 'fm-import-result',
                    success: false,
                    message: l10n.t(
                        'Importing multiple items needs a folder target ending with "/".'
                    ),
                });
                return;
            }
        }

        try {
            this._panel.webview.postMessage({ type: 'fm-operation-started', operation: 'import' });
            await this._fileService.importPaths(
                deviceId,
                dir,
                localPaths,
                message.root === true,
                toPath
            );
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: true,
                message: l10n.t('Imported {0} item(s).', localPaths.length),
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-import-result',
                success: false,
                message: msg,
            });
        }
    }

    private async _handleQuickExport(message: {
        remotePaths?: string[];
        localTarget?: string;
        deviceId?: string;
        root?: boolean;
    }): Promise<void> {
        const deviceId = await this._resolveDevice(message.deviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: msg,
            });
            return;
        }

        const remotePaths = (Array.isArray(message.remotePaths) ? message.remotePaths : [])
            .map((value) =>
                typeof value === 'string' ? stripInvisiblePathChars(value).trim() : ''
            )
            .filter(Boolean);
        if (remotePaths.length === 0) {
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: l10n.t('Nothing to export.'),
            });
            return;
        }
        const invalidRemote = remotePaths.find((remotePath) => isHostPath(remotePath));
        if (invalidRemote) {
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: l10n.t('Device path must start with "/", for example /sdcard/Download.'),
            });
            return;
        }

        const localTargetInput =
            typeof message.localTarget === 'string' ? normalizeLocalPath(message.localTarget) : '';
        if (!localTargetInput) {
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: l10n.t('Missing file path'),
            });
            return;
        }
        const localTarget = path.resolve(localTargetInput);

        let targetIsDir = false;
        try {
            targetIsDir = fs.statSync(localTarget).isDirectory();
        } catch {
            // The target may not exist yet; a trailing slash still marks a folder.
        }
        const targetLooksLikeDir = targetIsDir || /[\\/]$/.test(localTargetInput);
        if (remotePaths.length > 1 && !targetLooksLikeDir) {
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: l10n.t(
                    'When exporting multiple items, choose an existing folder or end the path with a slash.'
                ),
            });
            return;
        }

        // A folder target keeps the original names; for a single file a plain
        // local path is the new name. Directory exports keep the source name.

        try {
            this._panel.webview.postMessage({ type: 'fm-operation-started', operation: 'export' });
            const exported: string[] = [];
            let warning: string | undefined;
            for (const remotePath of remotePaths) {
                const info = await this._fileService.statPath(
                    deviceId,
                    remotePath,
                    message.root === true
                );
                if (info.isDir) {
                    const sourceName =
                        path.posix.basename(remotePath.replace(/\\/g, '/').replace(/\/+$/, '')) ||
                        'folder';
                    const container = targetLooksLikeDir ? localTarget : path.dirname(localTarget);
                    const desiredName = targetLooksLikeDir
                        ? sourceName
                        : path.basename(localTarget);
                    fs.mkdirSync(container, { recursive: true });
                    const result = await this._fileService.exportPath(
                        deviceId,
                        remotePath,
                        container,
                        true,
                        message.root === true
                    );
                    const actual = path.join(container, sourceName);
                    const finalPath = path.join(container, desiredName);
                    const samePath =
                        process.platform === 'win32'
                            ? actual.toLowerCase() === finalPath.toLowerCase()
                            : actual === finalPath;
                    if (!samePath && fs.existsSync(actual)) {
                        if (fs.existsSync(finalPath)) {
                            throw new Error(l10n.t('Local path already exists: {0}', finalPath));
                        }
                        fs.renameSync(actual, finalPath);
                    }
                    if (result) warning = result;
                    exported.push(samePath ? actual : finalPath);
                    continue;
                }

                const destination = targetLooksLikeDir
                    ? path.join(localTarget, path.posix.basename(remotePath))
                    : localTarget;
                fs.mkdirSync(path.dirname(destination), { recursive: true });
                const result = await this._fileService.exportPath(
                    deviceId,
                    remotePath,
                    destination,
                    false,
                    message.root === true
                );
                if (result) warning = result;
                exported.push(destination);
            }

            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: true,
                message: warning
                    ? l10n.t(
                          'Exported to {0}, but some items could not be read.',
                          exported.join(', ')
                      )
                    : exported.length === 1
                      ? l10n.t('Exported to {0}.', exported[0])
                      : l10n.t('Exported {0} item(s) to {1}.', exported.length, localTarget),
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-export-result',
                success: false,
                message: msg,
            });
        }
    }

    private async _handleDuplicate(
        remotePath: string,
        isDir: boolean,
        root: boolean,
        requestedDeviceId?: string
    ) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({
                type: 'fm-duplicate-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(msg);
            return;
        }

        const rp = typeof remotePath === 'string' ? remotePath.trim() : '';
        if (!rp) {
            this._panel.webview.postMessage({
                type: 'fm-duplicate-result',
                success: false,
                message: l10n.t('Missing file path'),
            });
            return;
        }

        try {
            const target = await this._fileService.duplicatePath(deviceId, rp, isDir, root);
            this._panel.webview.postMessage({
                type: 'fm-duplicate-result',
                success: true,
                path: target,
                message: l10n.t('Created duplicate: {0}', target),
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-duplicate-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(l10n.t('Failed to duplicate: {0}', msg));
        }
    }

    private async _handleRename(
        remotePath: string,
        newName: string,
        root: boolean,
        requestedDeviceId?: string
    ) {
        const deviceId = await this._resolveDevice(requestedDeviceId);
        if (!deviceId) {
            const msg = this._noDeviceMessage();
            this._panel.webview.postMessage({
                type: 'fm-rename-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(msg);
            return;
        }

        const rp = typeof remotePath === 'string' ? remotePath.trim() : '';
        if (!rp) {
            this._panel.webview.postMessage({
                type: 'fm-rename-result',
                success: false,
                message: l10n.t('Missing file path'),
            });
            return;
        }

        try {
            const target = await this._fileService.renamePath(deviceId, rp, newName, root);
            this._panel.webview.postMessage({
                type: 'fm-rename-result',
                success: true,
                oldPath: rp,
                path: target,
                message: l10n.t('Renamed to {0}', path.posix.basename(target)),
            });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this._panel.webview.postMessage({
                type: 'fm-rename-result',
                success: false,
                message: msg,
            });
            vscode.window.showErrorMessage(l10n.t('Failed to rename: {0}', msg));
        }
    }

    private async _handleSaveState(message: {
        deviceId?: string;
        path?: string;
        root?: boolean;
        expanded?: string[];
        sortKey?: string;
        sortDir?: number;
    }): Promise<void> {
        const deviceId =
            typeof message.deviceId === 'string' && message.deviceId.trim()
                ? message.deviceId.trim()
                : null;
        const dirPath = typeof message.path === 'string' ? message.path.trim() : '';
        if (!deviceId || !dirPath) return;

        const expanded = Array.isArray(message.expanded)
            ? message.expanded
                  .filter((p): p is string => typeof p === 'string' && p.startsWith('/'))
                  .slice(0, 1000)
            : [];
        const sortKey: SortKey =
            message.sortKey === 'mtime' || message.sortKey === 'size' ? message.sortKey : 'name';

        const locations: Record<string, SavedLocation> = {
            ...this._savedState.locations,
            [deviceId]: {
                path: dirPath,
                root: message.root === true,
                expanded,
                sortKey,
                sortDir: message.sortDir === -1 ? -1 : 1,
            },
        };

        // Keep the persisted map small if many devices are used over time.
        for (const key of Object.keys(locations)) {
            if (Object.keys(locations).length <= MAX_SAVED_DEVICES) break;
            if (key !== deviceId) delete locations[key];
        }

        this._savedState = { lastDeviceId: deviceId, locations };
        await this._context.globalState.update(SAVED_STATE_KEY, this._savedState);
    }

    private _openWithOsDefault(localFsPath: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const platform = process.platform;

            if (platform === 'win32') {
                // cmd.exe start uses default app association; if none, Windows prompts "Open with..."
                const child = spawn('cmd.exe', ['/c', 'start', '', localFsPath], {
                    windowsHide: true,
                });
                child.on('error', reject);
                child.on('close', (code) =>
                    code === 0
                        ? resolve()
                        : reject(new Error(l10n.t('start exited with code {0}', code ?? -1)))
                );
                return;
            }

            if (platform === 'darwin') {
                const child = spawn('open', [localFsPath]);
                child.on('error', reject);
                child.on('close', (code) =>
                    code === 0
                        ? resolve()
                        : reject(new Error(l10n.t('open exited with code {0}', code ?? -1)))
                );
                return;
            }

            const child = spawn('xdg-open', [localFsPath]);
            child.on('error', reject);
            child.on('close', (code) =>
                code === 0
                    ? resolve()
                    : reject(new Error(l10n.t('xdg-open exited with code {0}', code ?? -1)))
            );
        });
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

        const lastDeviceId = this._savedState.lastDeviceId;
        const savedLocation = lastDeviceId ? this._savedState.locations[lastDeviceId] : undefined;
        const initialState = {
            view: 'fileManager',
            defaultPath: savedLocation?.path ?? '/sdcard',
            lastDeviceId,
            savedLocation,
        };

        html = html.replace(/{{styleUri}}/g, styleUri.toString());
        html = html.replace(/{{scriptUri}}/g, scriptUri.toString());
        html = html.replace(/{{cspSource}}/g, this._panel.webview.cspSource);
        html = html.replace(/{{viewMode}}/g, 'panel');
        html = html.replace(/{{initialState}}/g, webviewInitialState(initialState));

        return html;
    }

    public dispose() {
        FileManagerPanel.currentPanel = undefined;
        this._deviceManager = null;
        this._panel.dispose();

        while (this._disposables.length) {
            const d = this._disposables.pop();
            d?.dispose();
        }
    }
}
