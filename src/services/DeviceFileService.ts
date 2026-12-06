import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { l10n } from 'vscode';
import { AdbCommandRunner, type AdbCommandResult } from './AdbCommandRunner';
import { posixQuote } from './shellCommandUtils';

export interface DeviceFsEntry {
    name: string;
    path: string;
    isDir: boolean;
    /** Size in bytes. Symlinks are followed; directories report the directory size. */
    size?: number;
    /** Last modification time in epoch milliseconds. */
    mtime?: number;
}

/**
 * Android ships several incompatible `su` implementations:
 * - toybox/AOSP su takes `su [WHO [COMMAND...]]` and rejects `-c`;
 * - Magisk/superuser su takes `su -c COMMAND`.
 * The working form is probed once per device and cached.
 */
type RootStyle = 'uid' | 'dash-c' | 'root-c';

const COMMAND_TIMEOUT_MS = 20_000;
const STAT_TIMEOUT_MS = 30_000;
/** Keep a single `stat` invocation comfortably below the device shell's arg limit. */
const STAT_BATCH_CHARS = 6000;
/** Root-only paths that must never be removed through the file manager. */
const PROTECTED_PATHS = new Set([
    '/',
    '/sdcard',
    '/storage',
    '/storage/emulated',
    '/storage/emulated/0',
]);

function normalizeRemotePath(p: string): string {
    const raw = (p || '').trim().replace(/\\/g, '/');
    if (!raw) return '/';
    if (raw === '/') return '/';
    const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
    // Collapse multiple slashes + remove trailing slash (except root)
    const collapsed = withLeading.replace(/\/{2,}/g, '/');
    return collapsed.length > 1 ? collapsed.replace(/\/+$/g, '') : collapsed;
}

function joinRemotePath(parent: string, child: string): string {
    const p = normalizeRemotePath(parent);
    const c = (child || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!c) return p;
    if (p === '/') return `/${c}`;
    return `${p}/${c}`;
}

function quote(p: string): string {
    return posixQuote(p);
}

/** True when the directory contains any regular file at any depth. */
function hasAnyFile(dir: string): boolean {
    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return false;
    }
    if (entries.some((entry) => entry.isFile())) return true;
    return entries.some((entry) => entry.isDirectory() && hasAnyFile(path.join(dir, entry.name)));
}

function parseStatLines(output: string): Array<{ path: string; size?: number; mtime?: number }> {
    const parsed: Array<{ path: string; size?: number; mtime?: number }> = [];
    for (const line of output.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const first = line.indexOf('|');
        if (first < 0) continue;
        const second = line.indexOf('|', first + 1);
        if (second < 0) continue;

        const size = Number(line.slice(0, first));
        const mtimeSeconds = Number(line.slice(first + 1, second));
        const remotePath = line.slice(second + 1);
        if (!remotePath) continue;

        parsed.push({
            path: remotePath,
            size: Number.isFinite(size) ? size : undefined,
            mtime: Number.isFinite(mtimeSeconds) ? mtimeSeconds * 1000 : undefined,
        });
    }
    return parsed;
}

export class DeviceFileService {
    /** Successful `su` invocation style, per device. Failures are retried on demand. */
    private readonly rootStyles = new Map<string, RootStyle>();

    async listDir(deviceId: string, dirPath: string, asRoot = false): Promise<DeviceFsEntry[]> {
        const normalizedPath = normalizeRemotePath(dirPath);
        const names = await this.listNames(deviceId, normalizedPath, asRoot);

        const entries: DeviceFsEntry[] = names.map((rawName) => {
            const isDir = rawName.endsWith('/');
            const name = isDir ? rawName.slice(0, -1) : rawName;
            return {
                name,
                isDir,
                path: joinRemotePath(normalizedPath, name),
            };
        });

        if (entries.length > 0) {
            await this.attachStats(deviceId, entries, asRoot);
        }

        // Sort: directories first, then alphabetical
        entries.sort((a, b) => {
            if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
            return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });

        return entries;
    }

    /** Directory-only listing used by the lazy file tree. */
    async listDirs(deviceId: string, dirPath: string, asRoot = false): Promise<DeviceFsEntry[]> {
        const normalizedPath = normalizeRemotePath(dirPath);
        const names = await this.listNames(deviceId, normalizedPath, asRoot);

        const entries = names
            .filter((name) => name.endsWith('/'))
            .map((rawName) => {
                const name = rawName.slice(0, -1);
                return {
                    name,
                    isDir: true,
                    path: joinRemotePath(normalizedPath, name),
                };
            });

        entries.sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
        );
        return entries;
    }

    /** Returns true when the device grants a root shell without further prompts. */
    async checkRoot(deviceId: string): Promise<boolean> {
        try {
            await this.ensureRootStyle(deviceId);
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Pull a file from the device to a local path.
     * Note: remotePath must be an absolute device path (e.g. /sdcard/DCIM/..).
     */
    async pullFile(
        deviceId: string,
        remotePath: string,
        localPath: string,
        asRoot = false
    ): Promise<void> {
        const rp = normalizeRemotePath(remotePath);
        if (!rp || rp === '/') {
            throw new Error(l10n.t('Missing remote path'));
        }

        if (asRoot) {
            const style = await this.ensureRootStyle(deviceId);
            // `exec-out` has no PTY, so binary bytes survive intact. Unlike the
            // shell service it passes argv through verbatim (no device-side shell
            // parse), so the command string must not be quoted a second time.
            await AdbCommandRunner.execOutToFile(
                deviceId,
                this.rootExecArgs(style, `cat ${quote(rp)}`),
                localPath
            );
            return;
        }

        // `pull` speaks the sync protocol rather than opening a shell, so it stays
        // on the spawn path even while a mirror socket is live.
        const result = await AdbCommandRunner.adb(deviceId, ['pull', rp, localPath]);
        if (result.exitCode !== 0) {
            throw new Error(
                (result.stderr || result.stdout || l10n.t('ADB command failed')).trim()
            );
        }
    }

    /**
     * Export a file or directory to the host.
     *
     * For root-only paths the file is streamed with `exec-out`; directories are
     * staged to a temporary, shell-readable path first and then pulled normally.
     *
     * A directory pull that fails on some unreadable descendants still copies the
     * readable ones; that returns a warning string instead of throwing.
     */
    async exportPath(
        deviceId: string,
        remotePath: string,
        localTarget: string,
        isDir: boolean,
        asRoot = false
    ): Promise<string | undefined> {
        const rp = normalizeRemotePath(remotePath);
        if (!rp) {
            throw new Error(l10n.t('Missing remote path'));
        }

        if (!isDir || !asRoot) {
            if (isDir) {
                return this.pullDirectory(deviceId, rp, localTarget);
            }
            await this.pullFile(deviceId, rp, localTarget, asRoot);
            return undefined;
        }

        const token = crypto.randomBytes(6).toString('hex');
        const stageRoot = `/data/local/tmp/.scrcpy-enhanced-fm-${token}`;
        const name = path.posix.basename(rp) || 'folder';
        const staged = `${stageRoot}/${name}`;

        try {
            // `cp -a` keeps the original owner/mode, which can leave the staged
            // copy unreadable to the adb sync service (it runs as `shell`). Open
            // up read/execute bits before pulling.
            await this.run(
                deviceId,
                `rm -rf ${quote(stageRoot)}; mkdir -p ${quote(stageRoot)}; ` +
                    `cp -a ${quote(rp)} ${quote(staged)} 2>/dev/null || ` +
                    `cp -r ${quote(rp)} ${quote(staged)}; ` +
                    `(chmod -R a+rX ${quote(staged)} 2>/dev/null || true)`,
                true
            );
            return this.pullDirectory(deviceId, staged, localTarget);
        } finally {
            try {
                await this.run(deviceId, `rm -rf ${quote(stageRoot)}`, true, COMMAND_TIMEOUT_MS);
            } catch {
                // Best-effort cleanup; the staged copy is hidden in /data/local/tmp.
            }
        }
    }

    /**
     * `adb pull` exits non-zero when any descendant is unreadable, even though the
     * readable files were copied. Distinguish that partial success from a pull
     * that produced nothing.
     */
    private async pullDirectory(
        deviceId: string,
        remotePath: string,
        localTarget: string
    ): Promise<string | undefined> {
        const before = new Set<string>();
        try {
            for (const name of fs.readdirSync(localTarget)) before.add(name);
        } catch {
            // Destination may not exist yet; adb creates it.
        }

        // `adb pull` exits 0 and copies nothing when the top-level directory is
        // unreadable, so remember whether the source was empty to catch that.
        let remoteHadEntries = false;
        try {
            remoteHadEntries = (await this.listNames(deviceId, remotePath, false)).length > 0;
        } catch {
            // Listing is advisory only; the pull below reports real failures.
        }

        const result = await AdbCommandRunner.adb(deviceId, ['pull', remotePath, localTarget]);
        const nested = path.join(localTarget, path.posix.basename(remotePath));
        const destination = fs.existsSync(nested) ? nested : localTarget;
        const copied = hasAnyFile(destination);

        if (result.exitCode === 0) {
            if (remoteHadEntries && !copied) {
                return l10n.t('Some items could not be read.');
            }
            return undefined;
        }

        const detail = (result.stderr || result.stdout || l10n.t('ADB command failed')).trim();
        let created = copied;
        if (!fs.existsSync(nested)) {
            try {
                created = fs.readdirSync(localTarget).some((name) => !before.has(name));
            } catch {
                created = false;
            }
        }
        if (!created) {
            throw new Error(detail);
        }
        return detail;
    }

    /**
     * Push local files/folders into a device directory.
     *
     * Root destinations are unreachable by the adb sync service, so the content
     * is pushed to a temporary shell-readable directory and copied with `su`.
     */
    async importPaths(
        deviceId: string,
        remoteDir: string,
        localPaths: readonly string[],
        asRoot = false
    ): Promise<void> {
        const dir = normalizeRemotePath(remoteDir);
        if (!dir) {
            throw new Error(l10n.t('Missing remote path'));
        }
        if (localPaths.length === 0) {
            throw new Error(l10n.t('Nothing to import.'));
        }

        await this.run(deviceId, `mkdir -p ${quote(dir)}`, asRoot, COMMAND_TIMEOUT_MS);

        if (!asRoot) {
            for (const localPath of localPaths) {
                const result = await AdbCommandRunner.adb(deviceId, ['push', localPath, dir]);
                if (result.exitCode !== 0) {
                    throw new Error(
                        (result.stderr || result.stdout || l10n.t('ADB command failed')).trim()
                    );
                }
            }
            return;
        }

        const token = crypto.randomBytes(6).toString('hex');
        const stageRoot = `/data/local/tmp/.scrcpy-enhanced-fm-${token}`;

        try {
            await this.run(
                deviceId,
                `rm -rf ${quote(stageRoot)}; mkdir -p ${quote(stageRoot)}`,
                true,
                COMMAND_TIMEOUT_MS
            );

            const stagedNames: string[] = [];
            for (const localPath of localPaths) {
                const result = await AdbCommandRunner.adb(deviceId, ['push', localPath, stageRoot]);
                if (result.exitCode !== 0) {
                    throw new Error(
                        (result.stderr || result.stdout || l10n.t('ADB command failed')).trim()
                    );
                }
                stagedNames.push(path.basename(localPath.replace(/[\\/]+$/, '')));
            }

            const commands = stagedNames.map((name) => {
                const staged = `${stageRoot}/${name}`;
                const target = `${dir}/${name}`;
                // Plain `cp -r` rather than `cp -a`: the staged files are owned by
                // `shell`, and root-only destinations usually belong to another
                // uid (root, or an app). Match the destination directory instead.
                return (
                    `cp -r ${quote(staged)} ${quote(dir)}/ && ` +
                    `(chown -R $(stat -L -c '%u:%g' ${quote(dir)}) ${quote(target)} 2>/dev/null || true)`
                );
            });
            if (commands.length > 0) {
                await this.run(deviceId, commands.join('; '), true);
            }
        } finally {
            try {
                await this.run(deviceId, `rm -rf ${quote(stageRoot)}`, true, COMMAND_TIMEOUT_MS);
            } catch {
                // Best-effort cleanup.
            }
        }
    }

    /**
     * Create a sibling copy of a file or directory (`name - Copy.ext`).
     * Returns the remote path of the new entry.
     */
    async duplicatePath(
        deviceId: string,
        remotePath: string,
        isDir: boolean,
        asRoot = false
    ): Promise<string> {
        const rp = normalizeRemotePath(remotePath);
        if (!rp || rp === '/') {
            throw new Error(l10n.t('Missing remote path'));
        }

        const parent = path.posix.dirname(rp);
        const base = path.posix.basename(rp);
        const ext = isDir ? '' : path.posix.extname(base);
        const stem = ext ? base.slice(0, -ext.length) : base;
        const copyLabel = l10n.t('Copy');

        let existing = new Set<string>();
        try {
            const siblings = await this.listDir(deviceId, parent, asRoot);
            existing = new Set(siblings.map((entry) => entry.name));
        } catch {
            // Listing can fail when the parent is only partially readable; the
            // copy command below reports the real error in that case.
        }

        let name = `${stem} - ${copyLabel}${ext}`;
        let index = 2;
        while (existing.has(name) && index < 1000) {
            name = `${stem} - ${copyLabel} (${index})${ext}`;
            index++;
        }
        const target = joinRemotePath(parent, name);

        const command = isDir
            ? `cp -a ${quote(rp)} ${quote(target)} 2>/dev/null || cp -r ${quote(rp)} ${quote(target)}`
            : `cp -a ${quote(rp)} ${quote(target)} 2>/dev/null || cp ${quote(rp)} ${quote(target)}`;
        await this.run(deviceId, command, asRoot);
        return target;
    }

    /**
     * Delete a file (or directory if isDir=true) on the device.
     */
    async deletePath(
        deviceId: string,
        remotePath: string,
        isDir: boolean,
        asRoot = false
    ): Promise<void> {
        const rp = normalizeRemotePath(remotePath);
        if (!rp) {
            throw new Error(l10n.t('Missing remote path'));
        }
        if (PROTECTED_PATHS.has(rp)) {
            throw new Error(l10n.t('Refusing to delete protected path'));
        }

        if (isDir) {
            await this.run(deviceId, `rm -rf -- ${quote(rp)}`, asRoot);
        } else {
            await this.run(deviceId, `rm -f -- ${quote(rp)}`, asRoot);
        }
    }

    /**
     * Rename a file or directory in place. Returns the new remote path.
     */
    async renamePath(
        deviceId: string,
        remotePath: string,
        newName: string,
        asRoot = false
    ): Promise<string> {
        const rp = normalizeRemotePath(remotePath);
        if (!rp || rp === '/') {
            throw new Error(l10n.t('Missing remote path'));
        }
        if (PROTECTED_PATHS.has(rp)) {
            throw new Error(l10n.t('Refusing to rename protected path'));
        }

        const name = (newName || '').trim();
        if (!name) {
            throw new Error(l10n.t('File name cannot be empty.'));
        }
        if (name === '.' || name === '..' || /[\\/]/.test(name) || name.includes('\0')) {
            throw new Error(l10n.t('Invalid file name.'));
        }

        const parent = path.posix.dirname(rp);
        const target = joinRemotePath(parent, name);
        if (target === rp) return rp;

        // `mv -n` alone still exits 0 when it skips, so fail explicitly instead
        // of silently leaving the old name in place.
        const command =
            `if [ -e ${quote(target)} ]; then echo __SCRCPY_RENAME_EXISTS__ >&2; exit 1; fi; ` +
            `mv -- ${quote(rp)} ${quote(target)}`;
        try {
            await this.run(deviceId, command, asRoot);
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            if (msg.includes('__SCRCPY_RENAME_EXISTS__')) {
                throw new Error(l10n.t('A file or folder named {0} already exists.', name));
            }
            throw error;
        }
        return target;
    }

    static makeCacheFileName(remotePath: string): string {
        const rawBase = path.posix.basename(remotePath.replace(/\\/g, '/')) || 'file';
        // Sanitize for Windows/macOS/Linux filenames
        const base = rawBase.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'file';
        const hash = crypto.createHash('sha1').update(remotePath).digest('hex').slice(0, 10);
        // Preserve extension to ensure OS file associations work (images/videos/etc).
        const ext = path.posix.extname(base);
        const stem = ext ? base.slice(0, -ext.length) : base;
        return `${stem}-${hash}${ext}`;
    }

    private async listNames(deviceId: string, dirPath: string, asRoot: boolean): Promise<string[]> {
        const q = quote(dirPath);
        let output: string;
        try {
            // `-L` marks symlinked directories with a trailing slash, matching how
            // users expect /sdcard and /storage/self/primary to be navigable.
            output = await this.run(deviceId, `ls -a -p -L ${q}`, asRoot, COMMAND_TIMEOUT_MS);
        } catch (error) {
            try {
                output = await this.run(deviceId, `ls -a -p ${q}`, asRoot, COMMAND_TIMEOUT_MS);
            } catch {
                throw error;
            }
        }

        return output
            .split(/\r?\n/)
            .map((line) => line.replace(/\r$/, ''))
            .filter((line) => {
                // `-p` marks directories with a trailing slash, so the dot entries
                // arrive as `./` and `../` rather than `.` and `..`.
                if (!line) return false;
                const name = line.replace(/\/+$/, '');
                return !!name && name !== '.' && name !== '..';
            });
    }

    private async attachStats(
        deviceId: string,
        entries: DeviceFsEntry[],
        asRoot: boolean
    ): Promise<void> {
        const byPath = new Map(entries.map((entry) => [entry.path, entry] as const));
        let batch: string[] = [];
        let batchChars = 0;

        const flush = async (): Promise<boolean> => {
            if (batch.length === 0) return true;
            const command = `stat -L -c '%s|%Y|%n' ${batch.join(' ')}`;
            batch = [];
            batchChars = 0;

            let result: AdbCommandResult;
            try {
                // Partial permission failures still print the readable entries, so
                // inspect stdout even when the command exits non-zero.
                result = await this.runDetailed(deviceId, command, asRoot, STAT_TIMEOUT_MS);
            } catch {
                return false;
            }

            for (const parsed of parseStatLines(result.stdout)) {
                const entry = byPath.get(parsed.path);
                if (!entry) continue;
                if (parsed.size !== undefined) entry.size = parsed.size;
                if (parsed.mtime !== undefined) entry.mtime = parsed.mtime;
            }
            return true;
        };

        for (const entry of entries) {
            const quoted = quote(entry.path);
            if (batchChars + quoted.length + 1 > STAT_BATCH_CHARS && batch.length > 0) {
                if (!(await flush())) return;
            }
            batch.push(quoted);
            batchChars += quoted.length + 1;
        }
        await flush();
    }

    private async ensureRootStyle(deviceId: string): Promise<RootStyle> {
        const cached = this.rootStyles.get(deviceId);
        if (cached) return cached;

        const hasSu = await AdbCommandRunner.shellDetailed(deviceId, ['command -v su'], 8000)
            .then((result) => result.exitCode === 0 && result.stdout.trim().length > 0)
            .catch(() => false);
        if (!hasSu) {
            throw new Error(l10n.t('Root access is not available on this device.'));
        }

        const candidates: Array<[RootStyle, string]> = [
            // toybox/AOSP su first: it fails fast on `-c`, and Magisk su accepts
            // the positional user form too.
            ['uid', 'su 0 id -u'],
            ['dash-c', `su -c ${quote('id -u')}`],
            ['root-c', `su root -c ${quote('id -u')}`],
        ];

        for (const [style, command] of candidates) {
            const result = await AdbCommandRunner.shellDetailed(
                deviceId,
                [command],
                COMMAND_TIMEOUT_MS
            ).catch(() => null);
            if (result && result.exitCode === 0 && result.stdout.trim() === '0') {
                this.rootStyles.set(deviceId, style);
                return style;
            }
        }

        throw new Error(l10n.t('Root access was denied on this device.'));
    }

    /**
     * Arguments for `adb shell`, where adb joins argv with spaces and the device
     * shell parses the result. Each `su` form therefore gets the command as a
     * single, pre-quoted argv element.
     */
    private rootCommandArgs(style: RootStyle, command: string): readonly string[] {
        switch (style) {
            case 'uid':
                return ['su', '0', 'sh', '-c', quote(command)];
            case 'dash-c':
                return ['su', '-c', quote(command)];
            case 'root-c':
                return ['su', 'root', '-c', quote(command)];
        }
    }

    /**
     * Arguments for `adb exec-out`, which passes argv straight to the device
     * process without a shell. The `sh -c` command string is already shell-
     * quoted internally, so quoting it again would make `sh` look for an
     * executable whose name contains quotes.
     */
    private rootExecArgs(style: RootStyle, command: string): readonly string[] {
        switch (style) {
            case 'uid':
                return ['su', '0', 'sh', '-c', command];
            case 'dash-c':
                return ['su', '-c', command];
            case 'root-c':
                return ['su', 'root', '-c', command];
        }
    }

    private async runDetailed(
        deviceId: string,
        command: string,
        asRoot: boolean,
        timeoutMs?: number
    ): Promise<AdbCommandResult> {
        if (!asRoot) {
            return AdbCommandRunner.shellDetailed(deviceId, [command], timeoutMs);
        }
        const style = await this.ensureRootStyle(deviceId);
        return AdbCommandRunner.shellDetailed(
            deviceId,
            this.rootCommandArgs(style, command),
            timeoutMs
        );
    }

    private async run(
        deviceId: string,
        command: string,
        asRoot: boolean,
        timeoutMs?: number
    ): Promise<string> {
        const result = await this.runDetailed(deviceId, command, asRoot, timeoutMs);
        if (result.exitCode !== 0) {
            throw new Error(
                result.stderr.trim() ||
                    result.stdout.trim() ||
                    l10n.t('Command failed with code {0}', result.exitCode)
            );
        }
        return result.stdout;
    }
}
