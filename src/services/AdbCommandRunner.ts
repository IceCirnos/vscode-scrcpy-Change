import { spawn } from 'child_process';
import * as fs from 'fs';
import { l10n } from 'vscode';
import { AdbPathResolver } from './AdbPathResolver';
import { posixQuote } from './shellCommandUtils';

export interface AdbCommandResult {
    stdout: string;
    stderr: string;
    /** The device command's exit code, or the adb client's when it never ran. */
    exitCode: number;
    /** True when the user stopped a long-running command before it exited. */
    stopped?: boolean;
}

/** One incremental chunk from a running shell command. */
export interface ShellOutputChunk {
    stream: 'stdout' | 'stderr';
    text: string;
}

/** Optional cancellation and live-output hooks for long-running shell commands. */
export interface ShellExecutionOptions {
    signal?: AbortSignal;
    onOutput?: (chunk: ShellOutputChunk) => void;
}

/**
 * The part of a live `@yume-chan/adb` handle this module uses.
 *
 * Declared structurally on purpose: nothing here imports the protocol stack, so a
 * service that only needs to run a shell command never drags ~267 KB of scrcpy
 * code into its module graph. `ScrcpyService` passes its real `Adb` instance,
 * which satisfies this shape.
 */
export interface AdbSocketHandle {
    subprocess: {
        noneProtocol: {
            spawnWaitText(command: readonly string[]): Promise<string>;
        };
        /** Absent on devices predating the shell v2 protocol - no exit code there. */
        shellProtocol?: {
            spawnWaitText(command: readonly string[]): Promise<AdbCommandResult>;
        };
    };
}

interface SocketRegistration {
    deviceId: string;
    handle: AdbSocketHandle;
}

/**
 * Single entry point for one-shot ADB commands, over whichever transport is
 * available.
 *
 * Every command used to be its own `spawn('adb', ...)`: a process, a PATH lookup,
 * a new TCP connection to the ADB server and a fresh device handshake, for output
 * that is usually a few hundred bytes. When a mirror session is live there is
 * already an authenticated connection to that exact device sitting idle between
 * video packets, and the ADB protocol multiplexes streams over it - so the same
 * command costs one stream and no process at all.
 *
 * The backend is chosen per call and never retried across backends: a command
 * that failed over the socket may well have run, and re-running `rm -rf` or
 * `monkey` on the spawn path would be worse than the error.
 */
/**
 * `adb exec-out` exits 0 even when the remote command failed, and it merges the
 * command's stderr into stdout - so `cat` on a missing or unreadable path ends up
 * in the local file as a short error line instead of an error result. Refuse to
 * hand that corrupt file to the caller.
 * shortcut: recognizes only cat's own messages in files under 512 bytes; upgrade
 * to a remote size comparison if another silent exec-out failure turns up.
 */
function silentCatFailure(localPath: string): Error | undefined {
    try {
        if (fs.statSync(localPath).size > 512) {
            return undefined;
        }
        const text = fs.readFileSync(localPath, 'utf8').trim();
        if (/^cat: .*: (No such file or directory|Permission denied)$/.test(text)) {
            return new Error(text);
        }
    } catch {
        // Unreadable/absent file: the regular error path reports it.
    }
    return undefined;
}

export class AdbCommandRunner {
    /**
     * Live device handles, keyed by nothing - a Set, because both the sidebar and
     * the floating panel can own a session, possibly for different devices.
     */
    private static readonly sockets = new Set<SocketRegistration>();

    /**
     * Publishes a live device handle for the duration of a mirror session.
     * Returns the unregister function; callers must call it when the session ends,
     * or every later command will be attempted over a dead socket.
     */
    static registerSocket(deviceId: string, handle: AdbSocketHandle): () => void {
        const registration: SocketRegistration = { deviceId, handle };
        this.sockets.add(registration);
        return () => {
            this.sockets.delete(registration);
        };
    }

    /** True when `deviceId` can currently be reached without spawning a process. */
    static hasSocket(deviceId: string): boolean {
        return this.findSocket(deviceId) !== null;
    }

    /**
     * Runs a command in the device shell and returns its trimmed stdout, throwing
     * if it failed.
     *
     * `command` is the shell command only - no leading `shell`, no `-s <device>`.
     * Its elements are joined with spaces by both backends, exactly as the adb CLI
     * does, so a single element containing pipes or `;` behaves as written.
     */
    static async shell(
        deviceId: string,
        command: readonly string[],
        timeoutMs?: number
    ): Promise<string> {
        const result = await this.shellDetailed(deviceId, command, timeoutMs);
        if (result.exitCode !== 0) {
            throw new Error(
                result.stderr.trim() || l10n.t('Command failed with code {0}', result.exitCode)
            );
        }
        return result.stdout.trim();
    }

    /**
     * Same as `shell`, but reports a failing command through `exitCode` instead of
     * throwing - for callers that display stderr rather than treating it as an
     * error, like the shell console.
     */
    static async shellDetailed(
        deviceId: string,
        command: readonly string[],
        timeoutMs?: number,
        options?: ShellExecutionOptions
    ): Promise<AdbCommandResult> {
        // A cancellable/streaming command needs a process we can kill and output we
        // can forward as it arrives. The socket backend offers neither, so callers
        // that pass cancellation hooks intentionally use the spawn backend. `-t`
        // gives the device command a PTY, which lets a later Ctrl-C reach the
        // foreground process (a plain `adb.kill()` only closes the client).
        if (options?.signal || options?.onOutput) {
            return this.spawnAdb(['-s', deviceId, 'shell', '-t', ...command], timeoutMs, options);
        }

        const socket = this.findSocket(deviceId);
        if (socket) {
            return this.shellOverSocket(socket, command, timeoutMs);
        }
        return this.spawnAdb(['-s', deviceId, 'shell', ...command], timeoutMs);
    }

    /**
     * Sends a command as an argv list. Each element is single-quoted for the
     * device's POSIX shell before adb joins them, so spaces, quotes and shell
     * metacharacters inside a value stay literal. No host shell is involved.
     */
    static async shellArgv(
        deviceId: string,
        args: readonly string[],
        options?: ShellExecutionOptions
    ): Promise<AdbCommandResult> {
        if (args.length === 0) {
            throw new Error(l10n.t('No command specified'));
        }
        const command = args.map(posixQuote).join(' ');
        return this.spawnAdb(['-s', deviceId, 'shell', '-t', command], undefined, options);
    }

    /**
     * Runs a command by opening `adb -s <device> shell -t` and writing the text to
     * its stdin. Unlike `shellDetailed`, the command text is never an argv element,
     * so no host shell (cmd/PowerShell) or adb CLI argument joining can rewrite
     * quotes, redirection or escape sequences. The PTY lets an abort send Ctrl-C
     * to the device-side foreground process; `stty -echo` keeps the typed command
     * out of the captured output.
     */
    static async shellInteractive(
        deviceId: string,
        command: string,
        options?: ShellExecutionOptions
    ): Promise<AdbCommandResult> {
        return this.spawnShellStdin(deviceId, ['-s', deviceId, 'shell', '-t'], command, options);
    }

    /**
     * Runs an adb subcommand that is not a device shell - `pull`, `install`,
     * `logcat -c`. These speak their own protocols on top of the connection rather
     * than opening a shell, so they always take the spawn path.
     */
    static async adb(
        deviceId: string,
        args: readonly string[],
        timeoutMs?: number
    ): Promise<AdbCommandResult> {
        return this.spawnAdb(['-s', deviceId, ...args], timeoutMs);
    }

    /**
     * Runs an adb subcommand with no device scope - `devices`, `kill-server`. The
     * diagnostics that use these have to run when no device is reachable, so there
     * is no socket to ride and no `-s` to pass: always spawn.
     */
    static async host(args: readonly string[], timeoutMs?: number): Promise<AdbCommandResult> {
        return this.spawnAdb(args, timeoutMs);
    }

    /**
     * Streams `adb -s <device> exec-out <args>` stdout straight into a local file.
     *
     * `exec-out` does not allocate a PTY, so binary data (and the `su`-wrapped
     * `cat` used to read root-only files) survives intact. The partial file is
     * removed when the command fails, times out or is cancelled.
     */
    static execOutToFile(
        deviceId: string,
        args: readonly string[],
        localPath: string,
        timeoutMs?: number
    ): Promise<void> {
        return new Promise((resolve, reject) => {
            const adb = spawn(
                AdbPathResolver.getAdbCommand(),
                ['-s', deviceId, 'exec-out', ...args],
                { windowsHide: true }
            );
            const file = fs.createWriteStream(localPath);
            const stderrChunks: Buffer[] = [];
            let settled = false;
            let timer: NodeJS.Timeout | null = null;

            const removePartialFile = (): void => {
                try {
                    fs.unlink(localPath, () => {
                        // Ignore: the file may never have been created.
                    });
                } catch {
                    // Ignore.
                }
            };

            const clearTimer = (): void => {
                if (timer) {
                    clearTimeout(timer);
                    timer = null;
                }
            };

            const fail = (error: Error): void => {
                if (settled) return;
                settled = true;
                clearTimer();
                try {
                    adb.kill();
                } catch {
                    // The process may already have exited.
                }
                file.destroy();
                removePartialFile();
                reject(error);
            };

            file.on('error', fail);
            adb.stdout.pipe(file);
            adb.stderr.on('data', (data: Buffer) => {
                stderrChunks.push(data);
            });
            adb.on('error', (err) =>
                fail(new Error(l10n.t('ADB command error: {0}', err.message)))
            );

            if (timeoutMs !== undefined) {
                timer = setTimeout(() => {
                    if (settled) return;
                    fail(
                        new Error(
                            l10n.t(
                                'ADB command timed out after {0}ms: {1}',
                                timeoutMs,
                                args.join(' ')
                            )
                        )
                    );
                }, timeoutMs);
            }

            adb.on('close', (code) => {
                if (settled) return;
                settled = true;
                clearTimer();

                const finalize = (): void => {
                    if (code === 0) {
                        const failure = silentCatFailure(localPath);
                        if (failure) {
                            removePartialFile();
                            reject(failure);
                            return;
                        }
                        resolve();
                        return;
                    }
                    removePartialFile();
                    const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();
                    reject(new Error(stderr || l10n.t('ADB command failed')));
                };

                // `pipe` already ends the stream when stdout closes; calling end()
                // again is harmless, but the finish event may have fired already.
                if (file.writableFinished) {
                    finalize();
                } else {
                    file.once('finish', finalize);
                    file.end();
                }
            });
        });
    }

    /**
     * adb warns on stderr when -t is requested but stdin is not a TTY. We need -t
     * for Ctrl-C delivery, so filter the warning instead of changing transport.
     */
    private static readonly PTY_STDERR_NOISE =
        /Remote PTY will not be allocated because stdin is not a terminal\.\r?\nUse multiple -t options to force remote PTY allocation\.?\r?\n?/g;

    private static filterStderr(text: string): string {
        if (!text) {
            return text;
        }
        return text.replace(this.PTY_STDERR_NOISE, '');
    }

    private static findSocket(deviceId: string): AdbSocketHandle | null {
        for (const registration of this.sockets) {
            if (registration.deviceId === deviceId) {
                return registration.handle;
            }
        }
        return null;
    }

    private static async shellOverSocket(
        handle: AdbSocketHandle,
        command: readonly string[],
        timeoutMs: number | undefined
    ): Promise<AdbCommandResult> {
        const label = command.join(' ');
        const shellProtocol = handle.subprocess.shellProtocol;

        if (shellProtocol) {
            return this.withTimeout(shellProtocol.spawnWaitText(command), timeoutMs, label);
        }

        // Shell v1: one merged output stream and no exit status - the same
        // information the adb CLI has against these devices. Reporting success is
        // the honest answer, since failure is indistinguishable from output.
        const stdout = await this.withTimeout(
            handle.subprocess.noneProtocol.spawnWaitText(command),
            timeoutMs,
            label
        );
        return { stdout, stderr: '', exitCode: 0 };
    }

    /**
     * Rejects only when adb itself could not run or the command outlived its
     * timeout; a non-zero exit is reported in the result, so callers decide.
     */
    private static spawnAdb(
        args: readonly string[],
        timeoutMs: number | undefined,
        options?: ShellExecutionOptions
    ): Promise<AdbCommandResult> {
        return new Promise((resolve, reject) => {
            const adb = spawn(AdbPathResolver.getAdbCommand(), [...args], {
                windowsHide: true,
            });

            // Package dumps run to several MB; collecting chunks and concatenating
            // once avoids the quadratic cost of repeated string concatenation.
            const stdoutChunks: Buffer[] = [];
            const stderrChunks: Buffer[] = [];
            let settled = false;
            let timeoutTimer: NodeJS.Timeout | null = null;
            let forceKillTimer: NodeJS.Timeout | null = null;
            let onAbort: (() => void) | undefined;

            const outputText = (chunks: readonly Buffer[]): string =>
                Buffer.concat(chunks).toString('utf8').replace(/\r\n/g, '\n');

            const clearForceKillTimer = (): void => {
                if (forceKillTimer) {
                    clearTimeout(forceKillTimer);
                    forceKillTimer = null;
                }
            };

            const finish = (fn: () => void) => {
                if (settled) {
                    return;
                }
                settled = true;
                if (timeoutTimer) {
                    clearTimeout(timeoutTimer);
                    timeoutTimer = null;
                }
                clearForceKillTimer();
                if (options?.signal && onAbort) {
                    options.signal.removeEventListener('abort', onAbort);
                }
                fn();
            };

            const stoppedResult = (): AdbCommandResult => ({
                stdout: outputText(stdoutChunks),
                stderr: this.withStoppedMessage(this.filterStderr(outputText(stderrChunks))),
                exitCode: 130,
                stopped: true,
            });

            // A PTY-backed shell command sees this as SIGINT. The timer is a
            // fallback for commands that ignore it or for non-shell adb calls.
            const sendInterrupt = (): void => {
                if (!adb.stdin || adb.stdin.destroyed) {
                    return;
                }
                try {
                    adb.stdin.write('\u0003');
                } catch {
                    // stdin may have closed between the check and the write.
                }
            };

            const scheduleForceKill = (): void => {
                if (forceKillTimer) {
                    return;
                }
                forceKillTimer = setTimeout(() => {
                    forceKillTimer = null;
                    try {
                        adb.kill();
                    } catch {
                        // The process may already have exited.
                    }
                }, 250);
            };

            if (timeoutMs !== undefined) {
                timeoutTimer = setTimeout(() => {
                    if (settled) {
                        return;
                    }
                    adb.kill();
                    finish(() =>
                        reject(
                            new Error(
                                l10n.t(
                                    'ADB command timed out after {0}ms: {1}',
                                    timeoutMs,
                                    args.join(' ')
                                )
                            )
                        )
                    );
                }, timeoutMs);
            }

            onAbort = () => {
                if (settled) {
                    return;
                }
                // Resolve right away: waiting for the device process to exit is
                // exactly what made the Stop button feel blocked for `logcat`.
                settled = true;
                if (timeoutTimer) {
                    clearTimeout(timeoutTimer);
                    timeoutTimer = null;
                }
                if (options?.signal && onAbort) {
                    options.signal.removeEventListener('abort', onAbort);
                }
                sendInterrupt();
                scheduleForceKill();
                resolve(stoppedResult());
            };
            if (options?.signal) {
                if (options.signal.aborted) {
                    onAbort();
                    return;
                }
                options.signal.addEventListener('abort', onAbort, { once: true });
            }

            adb.stdout.on('data', (data: Buffer) => {
                if (settled) {
                    return;
                }
                stdoutChunks.push(data);
                options?.onOutput?.({ stream: 'stdout', text: data.toString() });
            });
            adb.stderr.on('data', (data: Buffer) => {
                if (settled) {
                    return;
                }
                stderrChunks.push(data);
                const text = this.filterStderr(data.toString());
                if (text) {
                    options?.onOutput?.({ stream: 'stderr', text });
                }
            });

            // A closed stdin must not turn into an unhandled EPIPE later.
            adb.stdin?.on('error', () => {});

            adb.on('close', (code) => {
                clearForceKillTimer();
                finish(() =>
                    resolve({
                        stdout: outputText(stdoutChunks),
                        stderr: this.filterStderr(outputText(stderrChunks)),
                        exitCode: code ?? 0,
                    })
                );
            });

            adb.on('error', (err) => {
                clearForceKillTimer();
                finish(() => reject(new Error(l10n.t('ADB command error: {0}', err.message))));
            });
        });
    }

    /**
     * One-shot interactive shell: feed the exact command text to `adb shell -t`
     * stdin and wait for a unique end marker printed by the device shell. The PTY
     * is what makes an abort useful: Ctrl-C reaches the running process instead of
     * only killing the adb client.
     */
    private static spawnShellStdin(
        deviceId: string,
        args: readonly string[],
        command: string,
        options?: ShellExecutionOptions
    ): Promise<AdbCommandResult> {
        const deviceTag = deviceId.replace(/[^A-Za-z0-9_]/g, '_');
        const token = `__VSCODE_SCRCPY_DONE_${deviceTag}_${Math.random().toString(36).slice(2)}_${Date.now()}__`;
        // No line anchor: a command such as `printf abc` may leave the cursor on
        // the same line when the marker is appended.
        const marker = new RegExp(`${token}:(\\d+)`);
        const markerTailLimit = 8192;

        return new Promise((resolve, reject) => {
            const adb = spawn(AdbPathResolver.getAdbCommand(), [...args], { windowsHide: true });
            const stdoutChunks: Buffer[] = [];
            const stderrChunks: Buffer[] = [];
            let stdoutTail = '';
            let settled = false;
            let forceKillTimer: NodeJS.Timeout | null = null;
            let onAbort: (() => void) | undefined;

            const outputText = (chunks: readonly Buffer[]): string =>
                Buffer.concat(chunks).toString('utf8').replace(/\r\n/g, '\n');

            const cleanStdout = (): string => {
                const full = outputText(stdoutChunks);
                const match = marker.exec(full);
                const beforeMarker = match ? full.slice(0, match.index) : full;
                return beforeMarker.replace(/\r?\n$/, '');
            };

            const clearForceKillTimer = (): void => {
                if (forceKillTimer) {
                    clearTimeout(forceKillTimer);
                    forceKillTimer = null;
                }
            };

            const detachAbort = (): void => {
                if (options?.signal && onAbort) {
                    options.signal.removeEventListener('abort', onAbort);
                }
            };

            const finish = (fn: () => void) => {
                if (settled) {
                    return;
                }
                settled = true;
                clearForceKillTimer();
                detachAbort();
                try {
                    adb.stdin?.end();
                } catch {
                    // stdin may already be closed.
                }
                try {
                    adb.kill();
                } catch {
                    // The process may already have exited.
                }
                fn();
            };

            const sendInterrupt = (): void => {
                if (!adb.stdin || adb.stdin.destroyed) {
                    return;
                }
                try {
                    adb.stdin.write('\u0003');
                } catch {
                    // stdin may have closed between the check and the write.
                }
            };

            const scheduleForceKill = (): void => {
                if (forceKillTimer) {
                    return;
                }
                forceKillTimer = setTimeout(() => {
                    forceKillTimer = null;
                    try {
                        adb.kill();
                    } catch {
                        // The process may already have exited.
                    }
                }, 250);
            };

            onAbort = () => {
                if (settled) {
                    return;
                }
                settled = true;
                detachAbort();
                // Keep stdin open long enough for Ctrl-C to travel over the PTY.
                sendInterrupt();
                scheduleForceKill();
                resolve({
                    stdout: cleanStdout(),
                    stderr: this.withStoppedMessage(this.filterStderr(outputText(stderrChunks))),
                    exitCode: 130,
                    stopped: true,
                });
            };
            if (options?.signal) {
                if (options.signal.aborted) {
                    onAbort();
                    return;
                }
                options.signal.addEventListener('abort', onAbort, { once: true });
            }

            const checkMarker = () => {
                const match = marker.exec(stdoutTail);
                if (!match) {
                    return;
                }
                finish(() =>
                    resolve({
                        stdout: cleanStdout(),
                        stderr: this.filterStderr(outputText(stderrChunks)).trim(),
                        exitCode: Number(match[1]),
                    })
                );
            };

            adb.stdout.on('data', (data: Buffer) => {
                if (settled) {
                    return;
                }
                const text = data.toString();
                stdoutChunks.push(data);
                stdoutTail = (stdoutTail + text).slice(-markerTailLimit);
                options?.onOutput?.({ stream: 'stdout', text });
                checkMarker();
            });
            adb.stderr.on('data', (data: Buffer) => {
                if (settled) {
                    return;
                }
                const text = data.toString();
                stderrChunks.push(data);
                const filtered = this.filterStderr(text);
                if (filtered) {
                    options?.onOutput?.({ stream: 'stderr', text: filtered });
                }
            });
            adb.on('close', (code) => {
                clearForceKillTimer();
                finish(() =>
                    resolve({
                        stdout: cleanStdout(),
                        stderr: this.filterStderr(outputText(stderrChunks)).trim(),
                        exitCode: code ?? 0,
                    })
                );
            });
            adb.on('error', (err) => {
                clearForceKillTimer();
                finish(() => reject(new Error(l10n.t('ADB command error: {0}', err.message))));
            });

            if (!adb.stdin) {
                finish(() => reject(new Error(l10n.t('ADB shell stdin is unavailable'))));
                return;
            }
            // A closed stdin must not turn into an unhandled EPIPE later.
            adb.stdin.on('error', () => {});
            // Disable echo so the typed command and marker do not appear in stdout.
            // stdin is deliberately left open: an abort needs it for Ctrl-C.
            adb.stdin.write(`stty -echo 2>/dev/null\n${command}\necho ${token}:$?\n`);
        });
    }

    /** Marks a partial result as user-stopped without discarding its output. */
    private static withStoppedMessage(stderr: string): string {
        const message = l10n.t('Command stopped by user');
        const normalized = stderr.replace(/\r\n/g, '\n').trimEnd();
        return normalized ? `${normalized}\n${message}` : message;
    }

    /**
     * Bounds a socket command the way `kill()` bounds a spawned one.
     *
     * The loser of the race is still awaited internally, so a late rejection stays
     * handled; the device-side process is left to finish on its own, exactly as it
     * is when the adb client is killed.
     */
    private static async withTimeout<T>(
        work: Promise<T>,
        timeoutMs: number | undefined,
        label: string
    ): Promise<T> {
        if (timeoutMs === undefined) {
            return work;
        }

        let timer: NodeJS.Timeout | undefined;
        try {
            return await Promise.race([
                work,
                new Promise<never>((_, reject) => {
                    timer = setTimeout(
                        () =>
                            reject(
                                new Error(
                                    l10n.t(
                                        'ADB command timed out after {0}ms: {1}',
                                        timeoutMs,
                                        label
                                    )
                                )
                            ),
                        timeoutMs
                    );
                }),
            ]);
        } finally {
            if (timer) {
                clearTimeout(timer);
            }
        }
    }
}
