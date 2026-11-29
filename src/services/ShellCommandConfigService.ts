import * as vscode from 'vscode';
import { l10n } from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import {
    CustomShellCommand,
    parseShellCommandsJsonc,
    ShellCommandsConfig,
    stringifyShellCommandsJsonc,
} from './shellCommandUtils';

const CONFIG_FILE = 'scrcpy-enhanced-shell-commands.jsonc';

/**
 * Owns the JSONC file that defines custom shell commands. Built-in quick commands
 * are seeded into the same file on first use, so there is one editable list.
 */
export class ShellCommandConfigService implements vscode.Disposable {
    private commands: CustomShellCommand[] = [];
    private filePath: string;
    private readonly watcher: vscode.FileSystemWatcher;
    private readonly changeListeners: Array<(commands: CustomShellCommand[]) => void> = [];

    constructor(
        context: vscode.ExtensionContext,
        private readonly builtins: () => CustomShellCommand[]
    ) {
        const folder = vscode.workspace.workspaceFolders?.[0];
        this.filePath = folder
            ? path.join(folder.uri.fsPath, '.vscode', CONFIG_FILE)
            : path.join(context.globalStorageUri.fsPath, CONFIG_FILE);

        this.watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(path.dirname(this.filePath), CONFIG_FILE)
        );
        this.watcher.onDidChange(() => void this.load());
        this.watcher.onDidCreate(() => void this.load());
        this.watcher.onDidDelete(() => void this.load());
    }

    onChange(listener: (commands: CustomShellCommand[]) => void): vscode.Disposable {
        this.changeListeners.push(listener);
        return new vscode.Disposable(() => {
            const index = this.changeListeners.indexOf(listener);
            if (index >= 0) {
                this.changeListeners.splice(index, 1);
            }
        });
    }

    getCommands(): CustomShellCommand[] {
        return this.commands.map((command) => ({ ...command }));
    }

    getConfigPath(): string {
        return this.filePath;
    }

    async load(): Promise<CustomShellCommand[]> {
        try {
            const text = await fs.promises.readFile(this.filePath, 'utf8');
            this.commands = parseShellCommandsJsonc(text).commands;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                // First run: write the built-in quick commands as editable JSONC.
                this.commands = this.builtins();
                await this.write(this.commands);
            } else {
                throw error;
            }
        }
        this.notify();
        return this.getCommands();
    }

    async save(commands: CustomShellCommand[]): Promise<CustomShellCommand[]> {
        this.commands = commands.map((command) => ({ ...command }));
        await this.write(this.commands);
        this.notify();
        return this.getCommands();
    }

    async importFromFile(): Promise<CustomShellCommand[] | undefined> {
        const picked = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            filters: { JSONC: ['jsonc', 'json'] },
            openLabel: l10n.t('Import commands'),
        });
        if (!picked || picked.length === 0) {
            return undefined;
        }

        const text = await fs.promises.readFile(picked[0].fsPath, 'utf8');
        const incoming = parseShellCommandsJsonc(text).commands;
        const merged = [...this.commands];
        for (const command of incoming) {
            const index = merged.findIndex((item) => item.id === command.id);
            if (index >= 0) {
                merged[index] = command;
            } else {
                merged.push(command);
            }
        }
        return this.save(merged);
    }

    async exportToFile(): Promise<void> {
        const target = await vscode.window.showSaveDialog({
            filters: { JSONC: ['jsonc', 'json'] },
            saveLabel: l10n.t('Export commands'),
            defaultUri: vscode.Uri.file(this.filePath),
        });
        if (!target) {
            return;
        }
        await fs.promises.writeFile(
            target.fsPath,
            stringifyShellCommandsJsonc({ commands: this.commands }),
            'utf8'
        );
        void vscode.window.showInformationMessage(
            l10n.t('Exported {0} command(s).', this.commands.length)
        );
    }

    async openInEditor(): Promise<void> {
        await this.load();
        const document = await vscode.workspace.openTextDocument(this.filePath);
        await vscode.window.showTextDocument(document);
    }

    /** Adds a starter command to the JSONC file and opens it for editing. */
    async addTemplate(): Promise<void> {
        const commands = [...this.commands];
        let index = 1;
        let id = `custom-command-${index}`;
        while (commands.some((command) => command.id === id)) {
            id = `custom-command-${++index}`;
        }
        commands.push({
            id,
            label: l10n.t('New command'),
            description: l10n.t('Describe this command'),
            category: l10n.t('custom'),
            command: ['echo', '{{message}}'],
            variables: [{ name: 'message', prompt: l10n.t('Message to print') }],
        });
        await this.save(commands);
        await this.openInEditor();
    }

    private async write(commands: CustomShellCommand[]): Promise<void> {
        await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
        await fs.promises.writeFile(
            this.filePath,
            stringifyShellCommandsJsonc({ commands } satisfies ShellCommandsConfig),
            'utf8'
        );
    }

    private notify(): void {
        for (const listener of [...this.changeListeners]) {
            listener(this.getCommands());
        }
    }

    dispose(): void {
        this.watcher.dispose();
        this.changeListeners.length = 0;
    }
}
