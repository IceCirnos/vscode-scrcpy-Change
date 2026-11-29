import * as vscode from 'vscode';
import { l10n } from 'vscode';
import { AdbCommandRunner, ShellExecutionOptions } from './AdbCommandRunner';

export interface ShellCommandResult {
    command: string;
    stdout: string;
    stderr: string;
    exitCode: number;
    duration: number;
    /** True when the user stopped the command before it exited. */
    stopped?: boolean;
}

export interface QuickCommand {
    id: string;
    label: string;
    icon: string;
    command: string;
    description: string;
    category: 'info' | 'app' | 'system' | 'debug' | 'media' | 'network';
}

export class AdbShellService {
    private commandHistory: string[] = [];
    private maxHistorySize = 100;

    constructor(private context: vscode.ExtensionContext) {
        this.commandHistory = this.context.globalState.get<string[]>('adb.shellHistory', []);
    }

    /**
     * Execute an ADB shell command on the device.
     * Note: command is executed within the device shell context.
     */
    async executeCommand(
        deviceId: string,
        command: string,
        interactive = false,
        options?: ShellExecutionOptions
    ): Promise<ShellCommandResult> {
        const startTime = Date.now();
        const sanitizedCommand = this.sanitizeCommand(command);

        // Deliberately unbounded, as before: these are user-typed commands, and
        // `top`, `screenrecord` and friends are expected to take their time. The
        // Shell page supplies a signal so the user can stop them explicitly.
        const result = interactive
            ? await AdbCommandRunner.shellInteractive(deviceId, sanitizedCommand, options)
            : await AdbCommandRunner.shellDetailed(
                  deviceId,
                  [sanitizedCommand],
                  undefined,
                  options
              );
        this.addToHistory(command);

        return {
            command: sanitizedCommand,
            stdout: result.stdout.trim(),
            stderr: result.stderr.trim(),
            exitCode: result.exitCode,
            duration: Date.now() - startTime,
            stopped: result.stopped,
        };
    }

    /**
     * Execute a device-shell command supplied as an argv list. Every element is
     * POSIX-quoted on the device, so values cannot be reinterpreted by cmd,
     * PowerShell or the device shell.
     */
    async executeArgv(
        deviceId: string,
        args: string[],
        options?: ShellExecutionOptions
    ): Promise<ShellCommandResult> {
        const startTime = Date.now();
        const result = await AdbCommandRunner.shellArgv(deviceId, args, options);
        const display = args.join(' ');
        this.addToHistory(display);

        return {
            command: display,
            stdout: result.stdout.trim(),
            stderr: result.stderr.trim(),
            exitCode: result.exitCode,
            duration: Date.now() - startTime,
            stopped: result.stopped,
        };
    }

    /**
     * Execute a raw ADB command (not shell).
     */
    async executeAdbCommand(deviceId: string, args: string[]): Promise<ShellCommandResult> {
        const startTime = Date.now();
        const result = await AdbCommandRunner.adb(deviceId, args);

        return {
            command: args.join(' '),
            stdout: result.stdout.trim(),
            stderr: result.stderr.trim(),
            exitCode: result.exitCode,
            duration: Date.now() - startTime,
        };
    }

    /**
     * Execute an ADB command that is not scoped to a device (`adb devices`,
     * `adb kill-server`, ...). Used by the error surface's diagnostics, which
     * have to run when no device is reachable and so cannot pass `-s`.
     */
    async executeHostCommand(args: string[]): Promise<ShellCommandResult> {
        const startTime = Date.now();
        const result = await AdbCommandRunner.host(args);

        return {
            command: `adb ${args.join(' ')}`,
            stdout: result.stdout.trim(),
            stderr: result.stderr.trim(),
            exitCode: result.exitCode,
            duration: Date.now() - startTime,
        };
    }

    /**
     * Basic sanitization for shell commands (runs on the device).
     * This intentionally stays conservative; we trim, and let ADB shell handle quoting/pipes.
     */
    private sanitizeCommand(command: string): string {
        return (command || '').trim();
    }

    private addToHistory(command: string): void {
        const trimmed = (command || '').trim();
        if (!trimmed) return;

        if (this.commandHistory[0] === trimmed) {
            return;
        }

        this.commandHistory.unshift(trimmed);
        if (this.commandHistory.length > this.maxHistorySize) {
            this.commandHistory = this.commandHistory.slice(0, this.maxHistorySize);
        }

        void this.context.globalState.update('adb.shellHistory', this.commandHistory);
    }

    getHistory(): string[] {
        return [...this.commandHistory];
    }

    clearHistory(): void {
        this.commandHistory = [];
        void this.context.globalState.update('adb.shellHistory', []);
    }

    getQuickCommands(): QuickCommand[] {
        return [
            // Device Info
            {
                id: 'device-info',
                label: l10n.t('Device Info'),
                icon: 'smartphone',
                command:
                    'getprop ro.product.model && getprop ro.build.version.release && getprop ro.build.version.sdk',
                description: l10n.t('Get device model, Android version, and SDK'),
                category: 'info',
            },
            {
                id: 'battery-info',
                label: l10n.t('Battery Status'),
                icon: 'battery',
                command: 'dumpsys battery',
                description: l10n.t('Detailed battery information'),
                category: 'info',
            },
            {
                id: 'memory-info',
                label: l10n.t('Memory Usage'),
                icon: 'memory',
                command: 'cat /proc/meminfo | head -10',
                description: l10n.t('RAM usage information'),
                category: 'info',
            },
            {
                id: 'storage-info',
                label: l10n.t('Storage'),
                icon: 'hard-drive',
                command: 'df -h /data /sdcard',
                description: l10n.t('Storage usage information'),
                category: 'info',
            },

            // App Management
            {
                id: 'list-apps',
                label: l10n.t('List Apps'),
                icon: 'package',
                command: 'pm list packages -3',
                description: l10n.t('List all third-party installed apps'),
                category: 'app',
            },
            {
                id: 'running-apps',
                label: l10n.t('Running Apps'),
                icon: 'activity',
                command: 'dumpsys activity recents | grep "Recent #" | head -10',
                description: l10n.t('Show recently used apps'),
                category: 'app',
            },
            {
                id: 'current-activity',
                label: l10n.t('Current Activity'),
                icon: 'layout',
                command: 'dumpsys activity activities | grep mResumedActivity',
                description: l10n.t('Show current foreground activity'),
                category: 'app',
            },

            // Network
            {
                id: 'network-info',
                label: l10n.t('Network Info'),
                icon: 'wifi',
                command: 'ip addr show wlan0 | grep inet',
                description: l10n.t('WiFi IP address'),
                category: 'network',
            },
            {
                id: 'wifi-status',
                label: l10n.t('WiFi Status'),
                icon: 'signal',
                command: 'dumpsys wifi | grep "mWifiInfo"',
                description: l10n.t('WiFi connection details'),
                category: 'network',
            },

            // System
            {
                id: 'cpu-info',
                label: l10n.t('CPU Usage'),
                icon: 'cpu',
                command: 'top -n 1 -b | head -15',
                description: l10n.t('CPU usage snapshot'),
                category: 'system',
            },
            {
                id: 'processes',
                label: l10n.t('Processes'),
                icon: 'list',
                command: 'ps -A | head -20',
                description: l10n.t('List running processes'),
                category: 'system',
            },

            // Debug
            {
                id: 'layout-bounds',
                label: l10n.t('Toggle Layout Bounds'),
                icon: 'grid',
                command:
                    'CUR=$(getprop debug.layout 2>/dev/null); ' +
                    'if [ "$CUR" = "true" ]; then ' +
                    '  setprop debug.layout false; echo "' +
                    l10n.t('Layout bounds: OFF') +
                    '"; ' +
                    'else ' +
                    '  setprop debug.layout true; echo "' +
                    l10n.t('Layout bounds: ON') +
                    '"; ' +
                    'fi; ' +
                    // Nudge system UI to reflect the change (best-effort; harmless if it fails)
                    'service call activity 1599295570 >/dev/null 2>&1 || true',
                description: l10n.t('Show/hide layout bounds'),
                category: 'debug',
            },

            // Media
            {
                id: 'screenshot',
                label: l10n.t('Screenshot'),
                icon: 'camera',
                command:
                    'screencap -p /sdcard/scrcpy-enhanced-screenshot.png && echo "' +
                    l10n.t('Saved to /sdcard/scrcpy-enhanced-screenshot.png') +
                    '"',
                description: l10n.t('Capture screenshot to device'),
                category: 'media',
            },
            {
                id: 'screen-record-start',
                label: l10n.t('Start Recording'),
                icon: 'video',
                command:
                    'OUT=/sdcard/scrcpy-enhanced-recording.mp4; ' +
                    'PIDFILE=/sdcard/.scrcpy-enhanced-screenrecord.pid; ' +
                    // Try to detach so the command returns immediately (so UI stays responsive)
                    '(nohup screenrecord --time-limit 180 "$OUT" >/dev/null 2>&1 & echo $! > "$PIDFILE") >/dev/null 2>&1 ' +
                    '|| (screenrecord --time-limit 180 "$OUT" >/dev/null 2>&1 & echo $! > "$PIDFILE"); ' +
                    'echo "' +
                    l10n.t('Recording started: $OUT') +
                    '"; ' +
                    'echo "' +
                    l10n.t('Tip: run Stop Recording to finish early.') +
                    '"',
                description: l10n.t('Start screen recording (3 min max)'),
                category: 'media',
            },
            {
                id: 'screen-record-stop',
                label: l10n.t('Stop Recording'),
                icon: 'square',
                command:
                    'PIDFILE=/sdcard/.scrcpy-enhanced-screenrecord.pid; ' +
                    'if [ -f "$PIDFILE" ]; then ' +
                    '  PID=$(cat "$PIDFILE" 2>/dev/null); ' +
                    '  if [ -n "$PID" ]; then kill -2 "$PID" 2>/dev/null || kill "$PID" 2>/dev/null; fi; ' +
                    '  rm -f "$PIDFILE"; ' +
                    'fi; ' +
                    // Fallbacks across Android toolsets (toybox/busybox/toolbox variants)
                    '(toybox pkill -2 screenrecord || pkill -2 screenrecord || killall -2 screenrecord) 2>/dev/null || true; ' +
                    'echo "' +
                    l10n.t('Stop signal sent to screenrecord.') +
                    '"',
                description: l10n.t('Stop screen recording (saves the file)'),
                category: 'media',
            },
        ];
    }

    getCommandSuggestions(partial: string): string[] {
        const commonCommands = [
            'getprop',
            'pm list packages',
            'pm list packages -3',
            'pm path',
            'pm clear',
            'pm dump',
            'am start',
            'am force-stop',
            'am broadcast',
            'dumpsys',
            'dumpsys battery',
            'dumpsys meminfo',
            'dumpsys activity',
            'dumpsys window',
            'dumpsys cpuinfo',
            'settings get',
            'settings put',
            'settings list',
            'input tap',
            'input swipe',
            'input text',
            'input keyevent',
            'cat /proc/meminfo',
            'cat /proc/cpuinfo',
            'df -h',
            'ls -la',
            'ps -A',
            'top -n 1',
            'netstat -an',
            'ip addr',
            'ifconfig',
            'screencap',
            'screenrecord',
        ];

        const lowerPartial = (partial || '').toLowerCase().trim();
        if (!lowerPartial) {
            return [...new Set([...this.commandHistory, ...commonCommands])].slice(0, 10);
        }

        const allCommands = [...this.commandHistory, ...commonCommands];
        const unique = [...new Set(allCommands)];

        return unique.filter((cmd) => cmd.toLowerCase().includes(lowerPartial)).slice(0, 10);
    }
}
