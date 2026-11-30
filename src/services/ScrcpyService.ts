import * as fs from 'fs';
import * as path from 'path';
import { Adb, AdbServerClient } from '@yume-chan/adb';
import {
    AdbScrcpyClient,
    AdbScrcpyExitedError,
    AdbScrcpyOptions3_3_3,
} from '@yume-chan/adb-scrcpy';
import { AdbServerNodeTcpConnector } from '@yume-chan/adb-server-node-tcp';
import {
    AndroidKeyCode,
    AndroidKeyEventAction,
    AndroidKeyEventMeta,
    AndroidMotionEventAction,
    AndroidMotionEventButton,
    AndroidScreenPowerMode,
    ScrcpyCodecOptions,
    ScrcpyControlMessageWriter,
    ScrcpyDisplay,
    ScrcpyInstanceId,
    ScrcpyMediaStreamPacket,
} from '@yume-chan/scrcpy';
import { ReadableStream } from '@yume-chan/stream-extra';
import { l10n } from 'vscode';
import { AdbCommandRunner } from './AdbCommandRunner';
import type { ScrcpyVideoPacket } from './VideoFrameForwarder';

/**
 * The steps between "start" and the first decoded frame. Starting a stream
 * pushes the server jar, launches it, then waits for the video socket to hand
 * over its first packet - on a cold device that is several seconds, so the
 * webview labels the stage instead of showing one undifferentiated spinner.
 * See docs/changes/06-state-surfaces.md
 */
export type ScrcpyConnectStage = 'pushing-server' | 'starting' | 'awaiting-video';

/** A display reported by the scrcpy server's `--list-displays` mode. */
export interface ScrcpyDisplayInfo {
    id: number;
    resolution?: string;
}

export interface ScrcpyServiceEvents {
    onVideoPacket: (packet: ScrcpyVideoPacket) => void;
    onError: (error: string) => void;
    /** Fired once when the first display session comes up. */
    onConnected: () => void;
    /** Fired once when the last display session goes away. */
    onDisconnected: () => void;
    onDisplayConnected?: (displayId: number) => void;
    onDisplayDisconnected?: (displayId: number) => void;
    /** Optional: consumers that don't render progress can omit it */
    onProgress?: (stage: ScrcpyConnectStage) => void;
}

export interface ScrcpySettings {
    maxSize?: number;
    maxFps?: number;
    videoBitRate?: number;
    /** Displays to mirror together. Defaults to the primary display (0). */
    displayIds?: number[];
}

interface DisplaySession {
    displayId: number;
    client: AdbScrcpyClient<AdbScrcpyOptions3_3_3<true>>;
    controller: ScrcpyControlMessageWriter | null;
    abortController: AbortController | null;
    ptsBase: number | null;
    lastPts: number;
}

const SERVER_PATH_PREFIX = '/data/local/tmp/scrcpy-enhanced-server';
// Each server process deletes its own jar immediately after launch. Use a
// different path per display (and for probing) so one instance's cleanup can
// never remove the jar another instance is about to load.
const PROBE_SERVER_PATH = `${SERVER_PATH_PREFIX}-probe.jar`;

function displayServerPath(displayId: number): string {
    return `${SERVER_PATH_PREFIX}-${displayId}.jar`;
}

/** Include the device-side server log when the server exits before connecting. */
function describeScrcpyError(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof AdbScrcpyExitedError && error.output.length > 0) {
        const output = error.output.filter(Boolean).join(' | ');
        if (output) {
            return `${message} (${l10n.t('Scrcpy server output: {0}', output)})`;
        }
    }
    return message;
}

export class ScrcpyService {
    /** How long a video stream may go quiet before the watchdog reports a stall. */
    private static readonly VIDEO_STALL_TIMEOUT_MS = 10000;

    private adbClient: AdbServerClient | null = null;
    private adb: Adb | null = null;
    private readonly sessions = new Map<number, DisplaySession>();
    private isRunning = false;
    private events: ScrcpyServiceEvents;
    private currentDeviceId: string | null = null;
    private extensionPath: string;
    private settings: ScrcpySettings = {};
    /** Withdraws this session's device handle from AdbCommandRunner. */
    private unregisterSocket: (() => void) | null = null;

    constructor(events: ScrcpyServiceEvents, extensionPath: string) {
        this.events = events;
        this.extensionPath = extensionPath;
    }

    /**
     * Enumerates the device's displays without keeping a mirror session alive.
     * The scrcpy server supports this by starting in list-displays mode and
     * exiting before it opens any video/control sockets.
     */
    async listDisplays(deviceId?: string | null): Promise<ScrcpyDisplayInfo[]> {
        const connector = new AdbServerNodeTcpConnector({
            host: '127.0.0.1',
            port: 5037,
        });
        const server = new AdbServerClient(connector);

        let adb: Adb | null = null;
        try {
            const devices = await server.getDevices();
            let selectedDevice = devices.find((device) => device.state === 'device');
            if (deviceId) {
                selectedDevice = devices.find(
                    (device) => device.serial === deviceId && device.state === 'device'
                );
            }

            if (!selectedDevice) {
                throw new Error(
                    l10n.t(
                        'No Android device found. Ensure USB debugging is enabled in Developer Options and authorize the connection on your device.'
                    )
                );
            }

            adb = await server.createAdb(selectedDevice);
            await this.pushServer(adb, PROBE_SERVER_PATH);

            // getDisplays mutates its options, so it must never receive one of
            // the live session options.
            const displays: ScrcpyDisplay[] = await AdbScrcpyClient.getDisplays(
                adb,
                PROBE_SERVER_PATH,
                this.createOptions(0)
            );

            return displays.map((display) => ({
                id: display.id,
                resolution: display.resolution,
            }));
        } finally {
            await adb?.close().catch(() => {
                // The temporary connection is already gone; nothing to unwind.
            });
        }
    }

    async start(
        deviceId?: string | null,
        settings?: ScrcpySettings,
        displayIds?: number[] | null
    ): Promise<void> {
        if (this.isRunning) {
            this.events.onError(l10n.t('Scrcpy is already running'));
            return;
        }

        this.settings = settings || {};

        try {
            await this.connect(deviceId);

            // Set running before the first session starts so video readers can run.
            this.isRunning = true;
            await this.setDisplays(this.settings.displayIds ?? displayIds);
        } catch (error) {
            const errorMessage = describeScrcpyError(error);
            console.error(l10n.t('Failed to start scrcpy: {0}', errorMessage));
            this.events.onError(l10n.t('Failed to start scrcpy: {0}', errorMessage));
            this.stop();
        }
    }

    /**
     * Starts/stops individual display sessions without tearing down the shared
     * ADB connection. Used when the user changes the display checkboxes while
     * mirroring is already active.
     */
    async updateDisplays(displayIds?: number[] | null): Promise<void> {
        if (!this.isRunning || !this.adb) {
            return;
        }

        try {
            await this.setDisplays(displayIds);
        } catch (error) {
            const errorMessage = describeScrcpyError(error);
            this.events.onError(l10n.t('Failed to update displays: {0}', errorMessage));
        }
    }

    private async connect(deviceId?: string | null): Promise<void> {
        const connector = new AdbServerNodeTcpConnector({
            host: '127.0.0.1',
            port: 5037,
        });
        this.adbClient = new AdbServerClient(connector);

        const devices = await this.adbClient.getDevices();
        let selectedDevice = devices.find((device) => device.state === 'device');
        if (deviceId) {
            selectedDevice = devices.find(
                (device) => device.serial === deviceId && device.state === 'device'
            );
        }

        if (!selectedDevice) {
            throw new Error(
                l10n.t(
                    'No Android device found. Ensure USB debugging is enabled in Developer Options and authorize the connection on your device.'
                )
            );
        }

        this.currentDeviceId = selectedDevice.serial;
        this.adb = await this.adbClient.createAdb(selectedDevice);

        // This connection is authenticated, idle between video packets, and
        // multiplexes streams - so every other service's one-shot commands can
        // ride it instead of spawning their own adb client.
        this.unregisterSocket = AdbCommandRunner.registerSocket(selectedDevice.serial, this.adb);
    }

    private async pushServer(adb: Adb, devicePath: string): Promise<void> {
        // Read the server file from assets folder (cross-platform)
        const serverPath = path.join(this.extensionPath, 'assets', 'scrcpy-server');
        const serverBuffer = fs.readFileSync(serverPath);

        // Create a ReadableStream from the buffer
        const serverStream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array(serverBuffer));
                controller.close();
            },
        });

        // The library defaults to its own hardcoded path. Pass the exact path
        // that start()/getDisplays() will use, including the display suffix.
        await AdbScrcpyClient.pushServer(adb, serverStream, devicePath);
    }

    private createOptions(displayId: number): AdbScrcpyOptions3_3_3<true> {
        const maxSize = this.settings.maxSize || 0;
        const maxFps = this.settings.maxFps || 60;
        const videoBitRate = this.settings.videoBitRate || 8_000_000;

        return new AdbScrcpyOptions3_3_3({
            video: true,
            audio: false,
            control: true,
            cleanup: true,
            displayId,
            // Each display is a separate server process. Without a unique scid
            // they would all try to claim the same abstract socket name.
            scid: ScrcpyInstanceId.random(),
            maxSize,
            videoBitRate,
            maxFps,
            videoCodec: 'h264',
            tunnelForward: false,
            sendDeviceMeta: true,
            sendFrameMeta: true,
            sendDummyByte: true,
            sendCodecMeta: true,
            // Low-latency codec options
            videoCodecOptions: new ScrcpyCodecOptions({
                maxBframes: 0,
            }),
        });
    }

    private normalizeDisplayIds(displayIds?: number[] | null): number[] {
        const ids = (displayIds ?? [0]).filter(
            (id): id is number => Number.isFinite(id) && Number.isInteger(id) && id >= 0
        );
        const unique = Array.from(new Set(ids));
        return unique.length > 0 ? unique : [0];
    }

    private async setDisplays(displayIds?: number[] | null): Promise<void> {
        if (!this.isRunning || !this.adb) {
            return;
        }

        const requested = this.normalizeDisplayIds(displayIds);
        const hadSessions = this.sessions.size > 0;

        for (const displayId of Array.from(this.sessions.keys())) {
            if (!requested.includes(displayId)) {
                this.removeDisplay(displayId);
                this.events.onDisplayDisconnected?.(displayId);
            }
        }

        for (const displayId of requested) {
            if (this.sessions.has(displayId)) {
                continue;
            }

            try {
                await this.startDisplay(displayId);
                this.events.onDisplayConnected?.(displayId);
            } catch (error) {
                const errorMessage = describeScrcpyError(error);
                this.events.onError(
                    l10n.t('Failed to start display {0}: {1}', displayId, errorMessage)
                );
            }
        }

        // No sessions means nothing is rendering. In particular, a first start
        // where every display failed must still tear down the ADB connection and
        // emit `disconnected`, or the webview stays on "connecting" forever.
        if (this.sessions.size === 0) {
            this.finishStop();
            return;
        }

        if (!hadSessions) {
            this.events.onConnected();
        }
    }

    private async startDisplay(displayId: number): Promise<void> {
        if (!this.adb) {
            throw new Error(l10n.t('ADB not connected'));
        }

        // Each scrcpy server unlinks its own jar immediately after launch. Give
        // every display a separate path and re-push it for every start, so a
        // previously started display can never delete this one's jar and make
        // app_process abort with a bare "Aborted" message.
        const deviceServerPath = displayServerPath(displayId);
        this.events.onProgress?.('pushing-server');
        await this.pushServer(this.adb, deviceServerPath);

        this.events.onProgress?.('starting');
        const client = await AdbScrcpyClient.start(
            this.adb,
            deviceServerPath,
            this.createOptions(displayId)
        );

        const session: DisplaySession = {
            displayId,
            client,
            controller: client.controller ?? null,
            abortController: null,
            ptsBase: null,
            lastPts: 0,
        };
        this.sessions.set(displayId, session);

        try {
            if (client.videoStream) {
                this.events.onProgress?.('awaiting-video');
                const videoStream = await client.videoStream;

                // Size changes are driven by the decoded frames in the webview,
                // but consuming the callback keeps the stream metadata in sync.
                videoStream.sizeChanged(() => {
                    // No host-side rendering state to update.
                });

                void this.processVideoStream(session, videoStream.stream);
            }

            void this.processOutputMessages(session);

            client.exited
                .then(() => {
                    if (this.sessions.get(displayId) === session) {
                        this.sessions.delete(displayId);
                        this.disposeSession(session);
                        this.events.onDisplayDisconnected?.(displayId);
                        if (this.sessions.size === 0) {
                            this.finishStop();
                        }
                    }
                })
                .catch((error) => {
                    console.error(l10n.t('Scrcpy client error:'), error);
                });
        } catch (error) {
            if (this.sessions.get(displayId) === session) {
                this.sessions.delete(displayId);
                this.disposeSession(session);
            }
            throw error;
        }
    }

    private removeDisplay(displayId: number): void {
        const session = this.sessions.get(displayId);
        if (!session) {
            return;
        }
        this.sessions.delete(displayId);
        this.disposeSession(session);
    }

    private disposeSession(session: DisplaySession): void {
        session.abortController?.abort();
        session.abortController = null;
        session.controller?.close().catch(console.error);
        session.client.close().catch(console.error);
    }

    private async processVideoStream(
        session: DisplaySession,
        stream: ReadableStream<ScrcpyMediaStreamPacket>
    ): Promise<void> {
        const abortController = new AbortController();
        session.abortController = abortController;
        const abortSignal = abortController.signal;

        const reader = stream.getReader();

        // The stream is a native WHATWG ReadableStream, so cancel() settles any
        // in-flight read() with { done: true }. That ends the loop below without
        // racing a timeout Promise against the read.
        const cancelRead = () => {
            reader.cancel().catch(() => {
                // Already closed or errored; nothing to unwind.
            });
        };

        const stallTimer = setTimeout(() => {
            if (this.sessions.get(session.displayId) === session) {
                console.warn(
                    l10n.t(
                        'No video packets for {0}ms; stream idle',
                        ScrcpyService.VIDEO_STALL_TIMEOUT_MS
                    )
                );
            }
        }, ScrcpyService.VIDEO_STALL_TIMEOUT_MS);

        try {
            if (abortSignal.aborted) {
                cancelRead();
            } else {
                abortSignal.addEventListener('abort', cancelRead, { once: true });
            }

            while (this.sessions.get(session.displayId) === session) {
                const { done, value } = await reader.read();
                if (done || !value) {
                    break;
                }

                stallTimer.refresh();

                if (!value.data || value.data.length === 0) {
                    continue;
                }

                // value.data is a subarray view into the shared socket read buffer,
                // so it has to be copied synchronously here and can never be
                // retained. A plain Uint8Array rather than Buffer.from: Buffer
                // allocates from a shared pool, whose .buffer is a slab far larger
                // than the packet, and the forwarder posts .buffer directly.
                const data = new Uint8Array(value.data.length);
                data.set(value.data);

                if (value.type === 'configuration') {
                    this.events.onVideoPacket({
                        displayId: session.displayId,
                        type: 'config',
                        data,
                    });
                    continue;
                }

                this.events.onVideoPacket({
                    displayId: session.displayId,
                    type: 'frame',
                    data,
                    keyframe: value.keyframe === true,
                    pts: this.rebasePts(session, value.pts),
                });
            }
        } catch (error) {
            if (this.sessions.get(session.displayId) === session) {
                console.error(l10n.t('Error processing video stream:'), error);
            }
        } finally {
            clearTimeout(stallTimer);
            abortSignal.removeEventListener('abort', cancelRead);

            try {
                reader.releaseLock();
            } catch {
                // Ignore if already released
            }

            if (session.abortController === abortController) {
                session.abortController = null;
            }
        }
    }

    /**
     * Device presentation timestamps, as plain microsecond numbers relative to
     * the first frame of the session.
     *
     * Two reasons not to forward the raw value: a bigint is not cloneable through
     * VS Code's postMessage path, and `resetVideo()` restarts the encoder, which can
     * restart its timestamps too. A backwards timestamp makes the decoder reject the
     * chunk, so the series is rebased on any jump and forced to keep increasing.
     */
    private rebasePts(session: DisplaySession, pts: bigint | undefined): number {
        if (pts === undefined) {
            session.lastPts += 1000;
            return session.lastPts;
        }

        const micros = Number(pts);
        if (session.ptsBase === null || micros < session.ptsBase) {
            session.ptsBase = micros - session.lastPts;
        }

        const rebased = micros - session.ptsBase;
        session.lastPts = rebased > session.lastPts ? rebased : session.lastPts + 1;
        return session.lastPts;
    }

    private async processOutputMessages(session: DisplaySession): Promise<void> {
        try {
            const reader = session.client.output.getReader();
            while (true) {
                const { done } = await reader.read();
                if (done) break;
                // Server log lines are intentionally ignored.
            }
        } catch (error) {
            console.error(l10n.t('Error processing output:'), error);
        }
    }

    private getSession(displayId?: number | null): DisplaySession | null {
        if (displayId !== undefined && displayId !== null) {
            return this.sessions.get(displayId) ?? null;
        }
        return this.sessions.values().next().value ?? null;
    }

    private getController(displayId?: number | null): ScrcpyControlMessageWriter | null {
        return this.getSession(displayId)?.controller ?? null;
    }

    sendTouchEvent(
        displayId: number | undefined,
        action: string,
        x: number,
        y: number,
        videoWidth: number,
        videoHeight: number
    ): void {
        const controller = this.getController(displayId);
        if (!controller) {
            console.warn(l10n.t('Controller not connected'));
            return;
        }

        try {
            let androidAction: (typeof AndroidMotionEventAction)[keyof typeof AndroidMotionEventAction];
            let pressure: number;
            let buttons: number;

            switch (action) {
                case 'down':
                    androidAction = AndroidMotionEventAction.Down;
                    pressure = 1.0;
                    buttons = AndroidMotionEventButton.Primary;
                    break;
                case 'move':
                    androidAction = AndroidMotionEventAction.Move;
                    pressure = 1.0;
                    buttons = AndroidMotionEventButton.Primary;
                    break;
                case 'up':
                    androidAction = AndroidMotionEventAction.Up;
                    pressure = 0.0;
                    buttons = AndroidMotionEventButton.None;
                    break;
                default:
                    console.warn(l10n.t('Unknown touch action:'), action);
                    return;
            }

            // These writers are async, so the enclosing try/catch only ever sees a
            // synchronous throw. A disconnect mid-gesture rejects instead, which
            // without this handler is an unhandled rejection.
            controller
                .injectTouch({
                    action: androidAction,
                    pointerId: BigInt(0),
                    pointerX: x,
                    pointerY: y,
                    videoWidth: videoWidth,
                    videoHeight: videoHeight,
                    pressure: pressure,
                    actionButton: buttons,
                    buttons: buttons,
                })
                .catch((error) => console.error(l10n.t('Error sending touch event:'), error));
        } catch (error) {
            console.error(l10n.t('Error sending touch event:'), error);
        }
    }

    sendKeyEvent(
        displayId: number | undefined,
        action: string,
        keyCode: number,
        metaState: number
    ): void {
        const controller = this.getController(displayId);
        if (!controller) {
            console.warn(l10n.t('Controller not connected'));
            return;
        }

        try {
            let androidAction: (typeof AndroidKeyEventAction)[keyof typeof AndroidKeyEventAction];

            switch (action) {
                case 'down':
                    androidAction = AndroidKeyEventAction.Down;
                    break;
                case 'up':
                    androidAction = AndroidKeyEventAction.Up;
                    break;
                default:
                    console.warn(l10n.t('Unknown key action:'), action);
                    return;
            }

            controller
                .injectKeyCode({
                    action: androidAction,
                    keyCode: keyCode as AndroidKeyCode,
                    repeat: 0,
                    metaState: metaState as AndroidKeyEventMeta,
                })
                .catch((error) => console.error(l10n.t('Error sending key event:'), error));
        } catch (error) {
            console.error(l10n.t('Error sending key event:'), error);
        }
    }

    setScreenPowerMode(displayId: number | undefined, mode: 0 | 2): void {
        const controller = this.getController(displayId);
        if (!controller) {
            console.warn(l10n.t('Controller not connected'));
            return;
        }

        try {
            const powerMode =
                mode === 0 ? AndroidScreenPowerMode.Off : AndroidScreenPowerMode.Normal;
            controller
                .setScreenPowerMode(powerMode)
                .catch((error) => console.error(l10n.t('Error setting screen power mode:'), error));
        } catch (error) {
            console.error(l10n.t('Error setting screen power mode:'), error);
        }
    }

    sendScroll(
        displayId: number | undefined,
        x: number,
        y: number,
        deltaX: number,
        deltaY: number,
        videoWidth: number,
        videoHeight: number
    ): void {
        const controller = this.getController(displayId);
        if (!controller) {
            console.warn(l10n.t('Controller not connected'));
            return;
        }

        if (videoWidth <= 0 || videoHeight <= 0) {
            console.warn(l10n.t('Invalid video size for scroll'));
            return;
        }

        try {
            // Frontend sends deltaY where positive = scroll down
            // Scrcpy expects positive = scroll up, so we negate it
            // The scrollX/scrollY values are float values between -1 and 1
            const scrollX = Math.max(-1, Math.min(1, -deltaX / 120));
            const scrollY = Math.max(-1, Math.min(1, -deltaY / 120));

            controller
                .injectScroll({
                    pointerX: Math.round(x),
                    pointerY: Math.round(y),
                    videoWidth: videoWidth,
                    videoHeight: videoHeight,
                    scrollX: scrollX,
                    scrollY: scrollY,
                    buttons: 0,
                })
                .catch((error) => console.error(l10n.t('Error sending scroll event:'), error));
        } catch (error) {
            console.error(l10n.t('Error sending scroll event:'), error);
        }
    }

    /**
     * Asks a display's device to emit a keyframe immediately instead of waiting
     * for the next scheduled one. Used to resync a webview decoder after a gap.
     */
    requestKeyFrame(displayId?: number | null): void {
        const controller = this.getController(displayId);
        if (!controller) {
            console.warn(l10n.t('Controller not connected'));
            return;
        }

        try {
            controller.resetVideo().catch(console.error);
        } catch (error) {
            console.error(l10n.t('Error requesting key frame:'), error);
        }
    }

    stop(): void {
        const wasActive = this.isRunning || this.sessions.size > 0;

        for (const displayId of Array.from(this.sessions.keys())) {
            this.removeDisplay(displayId);
        }
        this.finishStop(wasActive);
    }

    private finishStop(emitDisconnected = true): void {
        this.isRunning = false;
        this.currentDeviceId = null;

        // Before dropping the handle: a command routed to a dead socket cannot fall
        // back, since it may already have run.
        this.unregisterSocket?.();
        this.unregisterSocket = null;

        this.adb = null;
        this.adbClient = null;

        if (emitDisconnected) {
            this.events.onDisconnected();
        }
    }

    isActive(): boolean {
        return this.isRunning;
    }

    getCurrentDeviceId(): string | null {
        return this.currentDeviceId;
    }

    getActiveDisplayIds(): number[] {
        return Array.from(this.sessions.keys());
    }

    async captureScreenshot(): Promise<Buffer> {
        if (!this.adb || !this.isRunning) {
            throw new Error(l10n.t('No connected device available for screenshot'));
        }

        // Use @yume-chan/adb subprocess to capture screenshot (cross-platform)
        const result = await this.adb.subprocess.noneProtocol.spawnWait(['screencap', '-p']);
        return Buffer.from(result);
    }

    async launchApp(packageName: string, displayId?: number | null): Promise<void> {
        const controller = this.getController(displayId);
        if (!controller) {
            throw new Error(l10n.t('Controller not connected'));
        }

        try {
            await controller.startApp(packageName);
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            throw new Error(l10n.t('Failed to launch app {0}: {1}', packageName, errorMessage));
        }
    }

    async pasteText(text: string, displayId?: number | null): Promise<void> {
        const controller = this.getController(displayId);
        if (!controller) {
            console.error(l10n.t('[ScrcpyService] pasteText failed - no controller'));
            throw new Error(l10n.t('Controller not connected'));
        }

        if (!text || text.length === 0) {
            console.log(l10n.t('[ScrcpyService] pasteText aborted - empty text'));
            return;
        }

        try {
            console.log(l10n.t('[ScrcpyService] Calling controller.setClipboard...'), {
                content: text.substring(0, 50),
                sequence: '0n',
                paste: true,
            });
            // Use setClipboard with paste=true to set device clipboard and auto-paste
            // sequence=0n means don't wait for acknowledgment
            await controller.setClipboard({
                content: text,
                sequence: 0n,
                paste: true,
            });
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error(l10n.t('[ScrcpyService] setClipboard failed:'), errorMessage);
            throw new Error(l10n.t('Failed to paste text: {0}', errorMessage));
        }
    }
}
