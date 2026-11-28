import { spawn } from 'child_process';
import { l10n } from 'vscode';
import { AdbPathResolver } from './AdbPathResolver';

export interface ApkInstallResult {
    stdout: string;
    stderr: string;
    command: string;
}

// Only these adb install switches are exposed in the webview. Keeping the
// allowlist here means a crafted message cannot smuggle arbitrary adb args.
const INSTALL_FLAGS = ['-r', '-d', '-t', '-g'] as const;
export type ApkInstallFlag = (typeof INSTALL_FLAGS)[number];

/**
 * Undefined means an older caller that did not offer the checkboxes; use the
 * same "all selected" default as the UI. An explicit empty array means the
 * user unchecked everything and must be honoured.
 */
export function normalizeInstallFlags(flags?: string[]): ApkInstallFlag[] {
    if (!Array.isArray(flags)) {
        return [...INSTALL_FLAGS];
    }
    const selected = new Set(
        flags.filter((flag): flag is ApkInstallFlag =>
            (INSTALL_FLAGS as readonly string[]).includes(flag)
        )
    );
    return INSTALL_FLAGS.filter((flag) => selected.has(flag));
}

function runAdb(deviceId: string, args: string[]): Promise<ApkInstallResult> {
    return new Promise((resolve, reject) => {
        const fullArgs = ['-s', deviceId, ...args];
        const adb = spawn(AdbPathResolver.getAdbCommand(), fullArgs, { windowsHide: true });

        let stdout = '';
        let stderr = '';

        adb.stdout?.on('data', (d) => {
            stdout += d.toString();
        });
        adb.stderr?.on('data', (d) => {
            stderr += d.toString();
        });

        adb.on('error', (err) => reject(err));
        adb.on('close', (code) => {
            const command = `adb ${fullArgs.join(' ')}`;
            if (code === 0) {
                resolve({ stdout, stderr, command });
            } else {
                reject(
                    new Error(
                        `${stderr || stdout || l10n.t('adb command failed')}\n\n${l10n.t('Command: {0}', command)}`
                    )
                );
            }
        });
    });
}

export async function installApks(
    deviceId: string,
    apkPaths: string[],
    flags?: string[]
): Promise<ApkInstallResult> {
    const files = (apkPaths || []).filter(Boolean);
    if (files.length === 0) {
        throw new Error(l10n.t('No APK files selected.'));
    }

    const installFlags = normalizeInstallFlags(flags);

    // Single APK (standard install)
    if (files.length === 1) {
        return await runAdb(deviceId, ['install', ...installFlags, files[0]]);
    }

    // Multiple APKs: try split install first; if that fails, fallback to sequential installs.
    try {
        return await runAdb(deviceId, ['install-multiple', ...installFlags, ...files]);
    } catch (err) {
        // Fallback: sequential installs (best effort)
        let combinedStdout = '';
        let combinedStderr = '';
        let lastCommand = '';

        for (const f of files) {
            const r = await runAdb(deviceId, ['install', ...installFlags, f]);
            combinedStdout += r.stdout;
            combinedStderr += r.stderr;
            lastCommand = r.command;
        }

        return { stdout: combinedStdout, stderr: combinedStderr, command: lastCommand };
    }
}
