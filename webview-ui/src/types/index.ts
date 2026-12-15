export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
    id: number;
    message: string;
    level: LogLevel;
    timestamp: Date;
}

export interface DeviceInfo {
    id: string;
    model: string;
    androidVersion: string;
    sdkVersion: number;
    battery: {
        level: number;
        isCharging: boolean;
        temperature?: number;
    };
    network: {
        connected: boolean;
        type?: 'wifi' | 'cellular' | 'ethernet' | 'none';
        signalStrength?: number; // 0-100 for WiFi
    };
    storage: {
        total: number; // bytes
        available: number; // bytes
        used: number; // bytes
    };
}

export interface DeviceListItem {
    id: string;
    name: string;
    model?: string;
    status: 'device' | 'unauthorized' | 'offline';
}

export interface AppInfo {
    packageName: string;
    label: string;
    icon?: string; // Base64 or path
    isDebug: boolean;
    lastUsed?: Date;
}

export interface DeviceFsEntry {
    name: string;
    path: string;
    isDir: boolean;
    /** Size in bytes, when the device could stat the entry. */
    size?: number;
    /** Last modification time in epoch milliseconds. */
    mtime?: number;
}

// ===== ADB Shell & Logcat (ShellLogs) =====
export interface ShellCommandResult {
    command: string;
    stdout: string;
    stderr: string;
    exitCode: number;
    duration: number;
    stopped?: boolean;
}

export interface ShellVariableConfig {
    name: string;
    prompt?: string;
    placeHolder?: string;
    defaultValue?: string;
    password?: boolean;
}

/** A command from the JSONC config. {{name}} placeholders are prompted for in VS Code. */
export interface CustomShellCommand {
    id: string;
    label: string;
    icon?: string;
    /** Array = argv + POSIX quoting; string = raw device shell command. */
    command: string | string[];
    description?: string;
    category: string;
    variables?: ShellVariableConfig[];
    [key: `command${number}`]: string | string[] | undefined;
}

export type LogcatLevel = 'V' | 'D' | 'I' | 'W' | 'E' | 'F';

export interface LogcatEntry {
    id: string;
    timestamp: any; // Date from extension host is often serialized; UI should normalize
    level: LogcatLevel;
    tag: string;
    pid: number;
    tid: number;
    message: string;
    raw: string;
    /** Resolved process name (`com.foo` or `com.foo:remote`), from the host PID map. */
    processName?: string;
    /** Synthetic PROCESS STARTED / PROCESS ENDED divider. */
    isMarker?: boolean;
    groupId?: string; // Used to group related entries (e.g., stack traces)
    isGroupStart?: boolean; // First entry in a group
    isStackTrace?: boolean; // This entry is part of a stack trace
}

export interface CrashLog {
    id: string;
    timestamp: any;
    packageName: string;
    pid: number;
    exceptionType: string;
    exceptionMessage: string;
    stackTrace: string[];
    rawLog: string;
}

export interface AppProcess {
    packageName: string;
    appName?: string;
    pid: number;
    isRunning: boolean;
}

/** A display reported by the scrcpy server's `--list-displays` mode. */
export interface DisplayInfo {
    id: number;
    resolution?: string;
}

/** Manual layout preference for the multi-display mirror grid. */
export type GridLayout = 'auto' | 'horizontal' | 'vertical';

/** Serializable mirror state carried into a new VS Code window. */
export interface MirrorSessionSnapshot {
    deviceId?: string | null;
    displayIds?: number[];
    settings?: Record<string, unknown>;
    wasStreaming?: boolean;
}

export interface TouchEventData {
    command: 'touch';
    displayId?: number;
    action: 'down' | 'move' | 'up';
    x: number;
    y: number;
    videoWidth: number;
    videoHeight: number;
}

export interface KeyEventData {
    command: 'key';
    displayId?: number;
    action: 'down' | 'up';
    keyCode: number;
    metaState: number;
}

export interface ScrollEventData {
    command: 'scroll';
    displayId?: number;
    x: number;
    y: number;
    deltaX: number;
    deltaY: number;
    videoWidth: number;
    videoHeight: number;
}

export interface PasteEventData {
    command: 'paste';
    displayId?: number;
    text: string;
}

export interface ScrcpySettings {
    maxSize?: number;
    maxFps?: number;
    videoBitRate?: number;
    displayIds?: number[];
}

/** Tools docked in the mirror toolbar; the rest fall back into the More panel. */
export type MirrorToolId = 'apk' | 'files' | 'logcat' | 'shell';

export type WebviewMessage =
    | { command: 'start'; settings?: ScrcpySettings }
    | { command: 'stop' }
    | { command: 'ready' }
    | { command: 'home'; displayId?: number }
    | { command: 'back'; displayId?: number }
    | { command: 'app-switch'; displayId?: number }
    | { command: 'screenshot' }
    // Result of writing a captured screenshot to the clipboard. Only the webview
    // can do that write, so only the webview knows whether it worked.
    | { command: 'screenshot-copied'; success: boolean; error?: string }
    | { command: 'open-file-manager' }
    | { command: 'open-logcat' }
    | { command: 'open-shell-logs' }
    | { command: 'volume-up' }
    | { command: 'volume-down' }
    | { command: 'lock-screen' }
    | { command: 'open-camera' }
    | { command: 'get-displays'; deviceId?: string | null }
    | { command: 'set-displays'; displayIds?: number[] }
    | { command: 'open-in-new-window'; snapshot?: MirrorSessionSnapshot }
    | { command: 'screen-power-toggle'; screenOff: boolean; displayId?: number }
    | { command: 'show-touches'; enabled: boolean }
    | { command: 'stay-awake'; enabled: boolean }
    | { command: 'dark-mode'; enabled: boolean }
    | { command: 'set-persistent-mirroring'; enabled: boolean }
    | { command: 'pick-apk-files' }
    | { command: 'install-apk'; files?: string[]; flags?: string[] }
    // The decoder needs an IDR: it just (re)configured, and every keyframe carries
    // the SPS+PPS it needs. Without this it would wait for the encoder's next
    // scheduled keyframe, which is seconds away.
    | { command: 'video-request-keyframe'; displayId?: number }
    // The decode queue is running deep, or shallow again. Only the webview can see
    // this; while saturated the extension forwards keyframes and nothing else.
    | { command: 'video-backpressure'; saturated: boolean; displayId?: number }
    | { command: 'get-device-info' }
    | { command: 'get-device-list' }
    | { command: 'select-device'; deviceId: string }
    | { command: 'connect-wireless'; ip: string }
    | {
          command: 'fm-list-dir';
          path: string;
          deviceId?: string;
          root?: boolean;
          requestId?: number;
      }
    | {
          command: 'fm-list-tree';
          path: string;
          deviceId?: string;
          root?: boolean;
          requestId?: number;
      }
    | { command: 'fm-check-root'; deviceId?: string }
    | {
          command: 'fm-save-state';
          deviceId?: string;
          path: string;
          root?: boolean;
          expanded?: string[];
          sortKey?: string;
          sortDir?: number;
      }
    | { command: 'fm-open-file'; path: string; deviceId?: string; root?: boolean }
    | { command: 'fm-delete'; path: string; isDir?: boolean; deviceId?: string; root?: boolean }
    | { command: 'fm-export'; path: string; isDir?: boolean; deviceId?: string; root?: boolean }
    | {
          command: 'fm-import';
          path: string;
          deviceId?: string;
          root?: boolean;
          mode?: 'files' | 'folder';
      }
    | {
          command: 'fm-quick-import';
          deviceId?: string;
          root?: boolean;
          localPaths: string[];
          remoteDir: string;
      }
    | {
          command: 'fm-quick-export';
          deviceId?: string;
          root?: boolean;
          remotePaths: string[];
          localTarget: string;
      }
    | { command: 'fm-duplicate'; path: string; isDir?: boolean; deviceId?: string; root?: boolean }
    | { command: 'fm-rename'; path: string; name: string; deviceId?: string; root?: boolean }
    // `refresh` bypasses the extension-side package cache (the UI refresh button)
    | { command: 'get-app-list'; refresh?: boolean }
    | { command: 'get-recent-apps'; refresh?: boolean }
    | { command: 'get-debug-apps'; refresh?: boolean }
    | { command: 'launch-app'; packageName: string }
    // Shell & Logs
    | { command: 'shell-execute'; shellCommand: string; interactive?: boolean }
    | { command: 'shell-stop-shell' }
    | { command: 'shell-get-custom-commands' }
    | { command: 'shell-run-custom'; id: string }
    | { command: 'shell-add-custom' }
    | { command: 'shell-open-custom-config' }
    | { command: 'shell-import-custom' }
    | { command: 'shell-export-custom' }
    | { command: 'shell-get-history' }
    | { command: 'shell-clear-history' }
    | { command: 'shell-get-suggestions'; partial: string }
    | { command: 'shell-open-terminal' }
    | { command: 'shell-adb-root' }
    | {
          command: 'logcat-start';
          packageName?: string;
          logLevel?: LogcatLevel;
          buffers?: ('main' | 'system' | 'crash' | 'events')[];
          clear?: boolean;
      }
    | { command: 'logcat-stop' }
    | { command: 'logcat-clear' }
    | { command: 'logcat-get-apps' }
    | { command: 'logcat-get-packages' }
    | TouchEventData
    | KeyEventData
    | ScrollEventData
    | PasteEventData;

export type ExtensionMessage =
    | { type: 'connecting' }
    | { type: 'connected' }
    | { type: 'disconnected' }
    | { type: 'display-list'; displays: DisplayInfo[] }
    | { type: 'restore-state'; snapshot: MirrorSessionSnapshot }
    | { type: 'display-connected'; displayId: number }
    | { type: 'display-disconnected'; displayId: number }
    | { type: 'video-config'; displayId: number; data: ArrayBuffer } // SPS+PPS, Annex-B
    // Exactly one access unit, tagged with the display it belongs to.
    | { type: 'video'; displayId: number; k: 0 | 1; pts: number; data: ArrayBuffer }
    // Discard one decoder's state and resync on its next keyframe.
    | { type: 'video-reset'; displayId: number }
    | { type: 'error'; message: string; requestId?: number }
    | { type: 'screenshot-data'; data: ArrayBuffer } // PNG bytes, for the clipboard
    // The capture itself failed. The extension has already shown the error; this
    // exists so the webview can stop showing the capture as in flight.
    | { type: 'screenshot-failed' }
    | { type: 'apk-files-selected'; paths: string[] }
    | { type: 'apk-install-status'; level: 'info' | 'warn' | 'error'; message: string }
    | { type: 'apk-install-result'; success: boolean; message: string }
    | { type: 'device-info'; info: DeviceInfo }
    | { type: 'device-list'; devices: DeviceListItem[] }
    | { type: 'device-selected'; deviceId: string }
    | { type: 'wireless-connect-result'; success: boolean; message: string; ip: string }
    | {
          type: 'fm-dir';
          deviceId: string;
          path: string;
          entries: DeviceFsEntry[];
          root?: boolean;
          requestId?: number;
      }
    | {
          type: 'fm-tree';
          deviceId?: string;
          path: string;
          entries: DeviceFsEntry[];
          root?: boolean;
          requestId?: number;
          error?: string;
      }
    | { type: 'fm-root-status'; deviceId?: string; available: boolean; message?: string }
    | { type: 'fm-operation-started'; operation: 'import' | 'export' }
    | { type: 'fm-open-result'; success: boolean; message: string }
    | { type: 'fm-delete-result'; success: boolean; message: string }
    | {
          type: 'fm-export-result';
          success: boolean;
          cancelled?: boolean;
          message: string;
      }
    | {
          type: 'fm-import-result';
          success: boolean;
          cancelled?: boolean;
          message: string;
      }
    | { type: 'fm-duplicate-result'; success: boolean; message: string; path?: string }
    | {
          type: 'fm-rename-result';
          success: boolean;
          message: string;
          oldPath?: string;
          path?: string;
      }
    | { type: 'app-list'; apps: AppInfo[] }
    | { type: 'recent-apps'; apps: AppInfo[] }
    | { type: 'debug-apps'; apps: AppInfo[] }
    | { type: 'app-launched'; packageName: string }
    // Shell & Logs
    | { type: 'shell-output'; result: ShellCommandResult }
    | {
          type: 'shell-progress';
          command: string;
          stdout: string;
          stderr: string;
          /** Delta update: append to the current live output instead of replacing it. */
          append?: boolean;
      }
    | { type: 'shell-custom-commands'; commands: CustomShellCommand[]; error?: string }
    | { type: 'shell-history'; history: string[] }
    | { type: 'shell-suggestions'; suggestions: string[] }
    | { type: 'logcat-batch'; entries: LogcatEntry[] }
    | { type: 'crash-detected'; crash: CrashLog }
    | { type: 'logcat-error'; error: string }
    | { type: 'logcat-started' }
    | { type: 'logcat-stopped' }
    | { type: 'logcat-cleared' }
    | { type: 'logcat-apps'; apps: AppProcess[] }
    | { type: 'logcat-packages'; packages: string[] };
