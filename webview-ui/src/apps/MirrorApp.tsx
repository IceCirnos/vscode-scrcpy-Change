import { useState, useCallback, useEffect, useRef, type CSSProperties } from 'react';
import { Toolbar, Placeholder, ZoomHud } from '../components';
import type { VideoCanvasHandle } from '../components';
import { MirrorTile } from '../components/MirrorTile';
import { ClockOverlay, type ClockPosition } from '../components/ClockOverlay';
import { createVideoPacketBus, type VideoPacketBus } from '../components/VideoPacketBus';
import { useVSCodeMessages, useSettingsStorage, useZoom, useFrameFit } from '../hooks';
import type { AppSettings } from '../hooks/useSettingsStorage';
import type {
    ConnectionStatus,
    DisplayInfo,
    ExtensionMessage,
    DeviceListItem,
    GridLayout,
    ScrollEventData,
} from '../types';
import { copyPngToClipboard } from '../utils/clipboardImage';
import { t } from '../i18n';
import '../styles/toolbar.css';
import '../styles/settingsPanel.css';
import '../styles/videoContainer.css';
import '../styles/zoomHud.css';
import '../styles/phoneFrame.css';
import '../styles/deviceFrames.css';
import '../styles/placeholder.css';
import '../styles/mirrorGrid.css';
import '../styles/clockOverlay.css';

const DEFAULT_CLOCK_POSITION: ClockPosition = { x: 12, y: 12 };

/** Physical Samsung S20 body ratio (69.1mm x 151.7mm), matching deviceFrames.css */
const DEVICE_SKIN_ASPECT_RATIO = 69.1 / 151.7;

function normalizeDisplayIds(value: unknown): number[] {
    if (!Array.isArray(value)) {
        return [0];
    }
    const ids = Array.from(
        new Set(
            value.filter(
                (id): id is number => typeof id === 'number' && Number.isInteger(id) && id >= 0
            )
        )
    ).sort((a, b) => a - b);
    return ids.length > 0 ? ids : [0];
}

function toScrcpySettings(settings: Partial<AppSettings>, displayIds: number[]) {
    return {
        maxSize: parseInt(settings.quality || '0', 10),
        maxFps: parseInt(settings.fps || '60', 10),
        videoBitRate: parseInt(settings.bitrate || '8', 10) * 1_000_000,
        displayIds,
    };
}

export default function MirrorApp() {
    const [status, setStatus] = useState<ConnectionStatus>('disconnected');
    const [error, setError] = useState<string | undefined>();
    const [deviceList, setDeviceList] = useState<DeviceListItem[]>([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
    const [wirelessIp, setWirelessIp] = useState('');
    const [wirelessBusy, setWirelessBusy] = useState(false);
    const [wirelessMessage, setWirelessMessage] = useState('');
    const [isCapturing, setIsCapturing] = useState(false);
    const [isPanning, setIsPanning] = useState(false);
    // Alt held while zoomed in: pan is one click away, so show the grab cursor
    const [isPanReady, setIsPanReady] = useState(false);

    const [displays, setDisplays] = useState<DisplayInfo[]>([]);
    const [isLoadingDisplays, setIsLoadingDisplays] = useState(false);
    const [activeDisplayIds, setActiveDisplayIds] = useState<number[]>([]);
    const [activeDisplayId, setActiveDisplayId] = useState(0);

    // Imperative handles, one per tile. Zoom/pan invalidate every rect cache
    // through these instead of through changing props, so the transform never
    // re-renders a canvas that a decoder is drawing into.
    const canvasHandlesRef = useRef(new Map<number, VideoCanvasHandle>());
    const handleTransformChange = useCallback(() => {
        for (const handle of canvasHandlesRef.current.values()) {
            handle.invalidateGeometry();
        }
    }, []);
    const registerCanvasHandle = useCallback(
        (displayId: number, handle: VideoCanvasHandle | null) => {
            if (handle) {
                canvasHandlesRef.current.set(displayId, handle);
            } else {
                canvasHandlesRef.current.delete(displayId);
            }
        },
        []
    );

    // Video messages bypass React state. One bus, one listener per live tile.
    const busRef = useRef<VideoPacketBus | null>(null);
    if (!busRef.current) {
        busRef.current = createVideoPacketBus();
    }
    const videoBus = busRef.current;

    // Load settings from storage
    const { settings, isLoaded, saveSettings, updateSetting, resetSettings } = useSettingsStorage();
    const showDeviceSkin = settings.showDeviceSkin ?? true;
    const persistentMirroring = settings.persistentMirroring ?? false;
    const rightClickBack = settings.rightClickBack !== false;
    const clockEnabled = settings.clockEnabled ?? false;
    const clockShowSeconds = settings.clockShowSeconds ?? true;
    const clockShowDate = settings.clockShowDate ?? false;
    const clockFontSize = settings.clockFontSize ?? 24;
    const clockOpacity = settings.clockOpacity ?? 0.75;
    const clockPosition = settings.clockPosition ?? DEFAULT_CLOCK_POSITION;
    const [selectedDisplayIds, setSelectedDisplayIds] = useState<number[]>(
        settings.displayIds ?? [0]
    );
    const selectedDisplayIdsRef = useRef(selectedDisplayIds);
    // Enumeration pushes the server jar and launches scrcpy in list mode, so an
    // implicit probe must not repeat for a device that was already scanned.
    const lastProbedDeviceIdRef = useRef<string | null>(null);

    const handleZoomPersist = useCallback(
        (value: number) => {
            updateSetting('zoom', value);
        },
        [updateSetting]
    );

    const {
        zoom,
        panX,
        panY,
        isHudVisible,
        viewportRef,
        contentRef,
        zoomIn,
        zoomOut,
        resetZoom,
        zoomAtPoint,
        panBy,
        setPanActive,
        showHud,
        holdHud,
    } = useZoom({
        initialZoom: settings.zoom,
        isSettingsLoaded: isLoaded,
        onZoomChange: handleZoomPersist,
        onTransformChange: handleTransformChange,
    });

    const handlePanStateChange = useCallback(
        (panning: boolean) => {
            setIsPanning(panning);
            setPanActive(panning);
        },
        [setPanActive]
    );

    // Alt is the pan modifier, so hint it with a grab cursor while it is held.
    // Only armed above 100%, where the pan clamp actually allows travel; below
    // that the listeners are not even attached. Auto-repeat keydowns set the
    // same value, which React bails out of without rendering.
    useEffect(() => {
        if (zoom <= 1) {
            setIsPanReady(false);
            return;
        }
        const syncAlt = (event: KeyboardEvent) => setIsPanReady(event.altKey);
        const clearAlt = () => setIsPanReady(false);

        window.addEventListener('keydown', syncAlt);
        window.addEventListener('keyup', syncAlt);
        window.addEventListener('blur', clearAlt);
        return () => {
            window.removeEventListener('keydown', syncAlt);
            window.removeEventListener('keyup', syncAlt);
            window.removeEventListener('blur', clearAlt);
        };
    }, [zoom]);

    // The skin is laid out from --phone-height, so size it to the panel instead of
    // leaving it at the 630px design default. Skinless mirroring already stretches.
    // Measured even with the skin off: the multi-display grid needs a tile height
    // that fits the viewport, while the single-display skinless view still stretches.
    const frameHeight = useFrameFit({
        containerRef: viewportRef,
        aspectRatio: DEVICE_SKIN_ASPECT_RATIO,
    });

    const addLog = useCallback((_message: string, _level: 'info' | 'warn' | 'error' = 'info') => {
        // Logging disabled for performance
    }, []);

    // Use a ref to store postMessage to avoid circular dependency
    const postMessageRef = useRef<((msg: any) => void) | null>(null);

    // Stable: every decoder holds these callbacks across configurations, and each
    // one tags its request with the display it owns.
    const requestKeyFrame = useCallback((displayId: number) => {
        postMessageRef.current?.({ command: 'video-request-keyframe', displayId });
    }, []);

    const reportBackpressure = useCallback((displayId: number, saturated: boolean) => {
        postMessageRef.current?.({ command: 'video-backpressure', displayId, saturated });
    }, []);

    const resetAllDecoders = useCallback(() => {
        for (const displayId of canvasHandlesRef.current.keys()) {
            videoBus.publish(displayId, { type: 'reset' });
        }
    }, [videoBus]);

    const handleMessage = useCallback(
        (message: ExtensionMessage) => {
            // Process video outside React's batching for maximum performance. The bus
            // delivers a packet straight to its tile's decoder; no React state is
            // touched at frame rate. Deliberately not gated on connection status:
            // `connected` arrives before the first configuration packet.
            if (message.type === 'video') {
                videoBus.publish(message.displayId, {
                    type: 'packet',
                    data: message.data,
                    keyframe: message.k === 1,
                    pts: message.pts,
                });
                return;
            }

            if (message.type === 'video-config') {
                videoBus.publish(message.displayId, { type: 'config', data: message.data });
                return;
            }

            // Sent when the extension resumes forwarding after skipping frames. Each
            // decoder ignores the rest of the interrupted GOP and picks up cleanly on
            // the keyframe the extension just requested from the device.
            if (message.type === 'video-reset') {
                videoBus.publish(message.displayId, { type: 'reset' });
                return;
            }

            // React 18's createRoot batches every update in an event handler
            // automatically - no unstable_batchedUpdates wrapper needed.
            switch (message.type) {
                case 'connecting':
                    setStatus('connecting');
                    setActiveDisplayIds([]);
                    break;

                case 'connected':
                    setStatus('connected');
                    setError(undefined);
                    // Display events usually arrive first; fall back to the configured
                    // selection for hosts that only emit the aggregate signal.
                    setActiveDisplayIds((previous) =>
                        previous.length > 0 ? previous : selectedDisplayIdsRef.current
                    );
                    // Request device info after state update
                    setTimeout(() => {
                        postMessageRef.current?.({ command: 'get-device-info' });
                    }, 0);
                    break;

                // Sent by a freshly created webview after a mirror was moved into a
                // separate VS Code window. Webview state is per-webview, so without
                // this the new window would lose every setting and the live stream.
                case 'restore-state': {
                    const snapshot = message.snapshot;
                    const ids = normalizeDisplayIds(snapshot.displayIds);
                    // Saving the whole snapshot (including displayIds) keeps the
                    // selection alive if VS Code reloads the webview during the move.
                    saveSettings({
                        ...(snapshot.settings ?? {}),
                        displayIds: ids,
                    } as Partial<AppSettings>);

                    selectedDisplayIdsRef.current = ids;
                    setSelectedDisplayIds(ids);

                    if (snapshot.deviceId) {
                        lastProbedDeviceIdRef.current = snapshot.deviceId;
                        setSelectedDeviceId(snapshot.deviceId);
                    }

                    if (snapshot.wasStreaming) {
                        setTimeout(() => {
                            postMessageRef.current?.({
                                command: 'start',
                                settings: toScrcpySettings(snapshot.settings ?? {}, ids),
                            });
                        }, 0);
                    }
                    break;
                }

                case 'display-list': {
                    setDisplays(message.displays);
                    setIsLoadingDisplays(false);
                    // Drop saved displays the device no longer reports, but never
                    // drop the primary one. Normalize outside the state updater so
                    // the ref and persisted settings cannot diverge in StrictMode.
                    const detected = new Set(message.displays.map((display) => display.id));
                    const stillPresent = selectedDisplayIdsRef.current.filter((id) =>
                        detected.has(id)
                    );
                    const next = stillPresent.length > 0 ? stillPresent : [0];
                    selectedDisplayIdsRef.current = next;
                    setSelectedDisplayIds(next);
                    updateSetting('displayIds', next);
                    break;
                }

                case 'display-connected':
                    setActiveDisplayIds((previous) =>
                        previous.includes(message.displayId)
                            ? previous
                            : [...previous, message.displayId].sort((a, b) => a - b)
                    );
                    break;

                case 'display-disconnected':
                    setActiveDisplayIds((previous) =>
                        previous.filter((id) => id !== message.displayId)
                    );
                    break;

                case 'disconnected':
                    setStatus('disconnected');
                    // A capture in flight will never answer once the session is gone.
                    setIsCapturing(false);
                    resetAllDecoders();
                    setActiveDisplayIds([]);
                    break;

                case 'error':
                    setError(message.message);
                    break;

                case 'screenshot-data': {
                    const png = message.data;
                    void copyPngToClipboard(png)
                        .then(
                            () =>
                                postMessageRef.current?.({
                                    command: 'screenshot-copied',
                                    success: true,
                                }),
                            (copyError: unknown) =>
                                postMessageRef.current?.({
                                    command: 'screenshot-copied',
                                    success: false,
                                    error:
                                        copyError instanceof Error
                                            ? copyError.message
                                            : String(copyError),
                                })
                        )
                        .finally(() => setIsCapturing(false));
                    break;
                }

                case 'screenshot-failed':
                    setIsCapturing(false);
                    break;

                case 'device-info':
                    // Device info received but not used in new UI
                    break;

                case 'device-list':
                    setDeviceList(message.devices);
                    break;

                case 'device-selected':
                    // Updating selectedDeviceId retriggers the probe effect. Posting
                    // here as well would enumerate displays twice (and restart the
                    // scrcpy server twice) for every device change.
                    setSelectedDeviceId(message.deviceId);
                    break;
                case 'wireless-connect-result':
                    setWirelessBusy(false);
                    setWirelessMessage(message.message);
                    if (message.success && message.ip) {
                        setWirelessIp(message.ip);
                    }
                    break;

                case 'app-list':
                case 'recent-apps':
                case 'debug-apps':
                case 'app-launched':
                case 'fm-dir':
                    // Not used in mirror UI
                    break;
            }
        },
        [videoBus, resetAllDecoders, updateSetting, saveSettings]
    );

    const { postMessage } = useVSCodeMessages(handleMessage);

    // Store postMessage in ref for use in callbacks
    useEffect(() => {
        postMessageRef.current = postMessage;
    }, [postMessage]);

    // Request device list on mount
    useEffect(() => {
        postMessage({ command: 'get-device-list' });
    }, [postMessage]);

    useEffect(() => {
        selectedDisplayIdsRef.current = selectedDisplayIds;
    }, [selectedDisplayIds]);

    // Settings arrive from webview state after the first render; adopt the saved
    // display selection once so a stored multi-display choice is not lost.
    const didLoadDisplaySettingsRef = useRef(false);
    useEffect(() => {
        if (!isLoaded || didLoadDisplaySettingsRef.current) {
            return;
        }
        didLoadDisplaySettingsRef.current = true;
        const saved = settings.displayIds ?? [0];
        selectedDisplayIdsRef.current = saved;
        setSelectedDisplayIds(saved);
    }, [isLoaded, settings.displayIds]);

    const probeDisplays = useCallback(
        (deviceId: string, force: boolean) => {
            if (!force && lastProbedDeviceIdRef.current === deviceId) {
                return;
            }
            lastProbedDeviceIdRef.current = deviceId;
            setIsLoadingDisplays(true);
            postMessage({ command: 'get-displays', deviceId });
        },
        [postMessage]
    );

    const getTargetDeviceId = useCallback(
        () => selectedDeviceId ?? deviceList[0]?.id ?? null,
        [deviceList, selectedDeviceId]
    );

    const isConnectedRef = useRef(status === 'connected');
    useEffect(() => {
        isConnectedRef.current = status === 'connected';
    }, [status]);

    useEffect(() => {
        const deviceId = getTargetDeviceId();
        // `connected` also delivers a device-selected message. A live mirror
        // already owns the ADB connection, so don't launch a second scrcpy
        // server just to enumerate screens mid-stream.
        if (deviceId && !isConnectedRef.current) {
            probeDisplays(deviceId, false);
        }
    }, [getTargetDeviceId, probeDisplays]);

    // Explicit refresh from the settings panel or toolbar always forces a scan.
    const handleRefreshDisplays = useCallback(() => {
        const deviceId = getTargetDeviceId();
        if (deviceId) {
            probeDisplays(deviceId, true);
        }
    }, [getTargetDeviceId, probeDisplays]);

    // Keep extension behavior in sync with toolbar setting.
    useEffect(() => {
        if (!isLoaded) {
            return;
        }

        postMessage({
            command: 'set-persistent-mirroring',
            enabled: persistentMirroring,
        });
    }, [isLoaded, persistentMirroring, postMessage]);

    const handleSelectDevice = useCallback(
        (deviceId: string) => {
            addLog(`Selecting device: ${deviceId}`);
            postMessage({ command: 'select-device', deviceId });
        },
        [addLog, postMessage]
    );

    const handleRefreshDevices = useCallback(() => {
        addLog('Refreshing device list...');
        postMessage({ command: 'get-device-list' });
    }, [addLog, postMessage]);

    const handleConnectWireless = useCallback(
        (ip: string) => {
            const value = ip.trim();
            if (!value) return;
            setWirelessBusy(true);
            setWirelessMessage('');
            postMessage({ command: 'connect-wireless', ip: value });
        },
        [postMessage]
    );

    const handleToggleDisplay = useCallback(
        (displayId: number) => {
            const current = selectedDisplayIdsRef.current;
            const toggled = current.includes(displayId)
                ? current.filter((id) => id !== displayId)
                : [...current, displayId].sort((a, b) => a - b);
            // Keep at least the primary display selected.
            const next = toggled.length > 0 ? toggled : [0];
            selectedDisplayIdsRef.current = next;
            setSelectedDisplayIds(next);
            updateSetting('displayIds', next);

            if (status === 'connected') {
                postMessage({ command: 'set-displays', displayIds: next });
            }
        },
        [postMessage, status, updateSetting]
    );

    const handleActivateDisplay = useCallback((displayId: number) => {
        setActiveDisplayId(displayId);
    }, []);

    useEffect(() => {
        if (activeDisplayIds.length > 0 && !activeDisplayIds.includes(activeDisplayId)) {
            setActiveDisplayId(activeDisplayIds[0]);
        }
    }, [activeDisplayId, activeDisplayIds]);

    const handleStart = useCallback(() => {
        addLog('Starting mirror...');
        setError(undefined);
        resetAllDecoders();
        // Send scrcpy settings with the start command
        postMessage({
            command: 'start',
            settings: toScrcpySettings(settings, selectedDisplayIdsRef.current),
        });
    }, [addLog, resetAllDecoders, postMessage, settings.quality, settings.fps, settings.bitrate]);

    const handleStop = useCallback(() => {
        addLog('Stopping mirror...');
        postMessage({ command: 'stop' });
    }, [addLog, postMessage]);

    const handleRetry = useCallback(() => {
        addLog('Retrying connection...');
        // First stop any existing connection
        postMessage({ command: 'stop' });
        // Clear error and reset video decoders
        setError(undefined);
        resetAllDecoders();
        // Wait a bit before restarting to ensure clean stop
        setTimeout(() => {
            postMessage({
                command: 'start',
                settings: toScrcpySettings(settings, selectedDisplayIdsRef.current),
            });
        }, 300);
    }, [addLog, resetAllDecoders, postMessage, settings.quality, settings.fps, settings.bitrate]);

    const isConnected = status === 'connected';
    const hasMultipleDisplays = activeDisplayIds.length > 1;
    const gridLayout: GridLayout = settings.gridLayout ?? 'auto';
    const displayCount = Math.max(1, activeDisplayIds.length);

    let gridColumns: number;
    let gridRows: number;
    if (gridLayout === 'vertical') {
        gridColumns = 1;
        gridRows = displayCount;
    } else if (gridLayout === 'horizontal') {
        gridColumns = displayCount;
        gridRows = 1;
    } else {
        gridColumns = Math.min(3, Math.max(2, Math.ceil(Math.sqrt(displayCount))));
        gridRows = Math.ceil(displayCount / gridColumns);
    }
    const tileHeight =
        gridLayout === 'auto' ? frameHeight / Math.max(gridColumns, gridRows, 1) : frameHeight;

    const handleHome = useCallback(() => {
        if (!isConnected) {
            addLog('Please start mirroring first', 'warn');
            return;
        }
        addLog('Home button pressed');
        postMessage({ command: 'home', displayId: activeDisplayId });
    }, [isConnected, addLog, postMessage, activeDisplayId]);

    const handleBack = useCallback(() => {
        if (!isConnected) {
            addLog('Please start mirroring first', 'warn');
            return;
        }
        addLog('Back button pressed');
        postMessage({ command: 'back', displayId: activeDisplayId });
    }, [isConnected, addLog, postMessage, activeDisplayId]);

    // Right-click targets the canvas that received it, so this must not fall back
    // to the toolbar's active display.
    const handleRightClickBack = useCallback(
        (displayId: number) => {
            if (!isConnected) {
                return;
            }
            addLog(`Right-click Back on display ${displayId}`);
            postMessage({ command: 'back', displayId });
        },
        [isConnected, addLog, postMessage]
    );

    const handleAppView = useCallback(() => {
        if (!isConnected) {
            addLog('Please start mirroring first', 'warn');
            return;
        }
        addLog('App view button pressed');
        postMessage({ command: 'app-switch', displayId: activeDisplayId });
    }, [isConnected, addLog, postMessage, activeDisplayId]);

    const handleScreenshot = useCallback(() => {
        if (!isConnected) {
            addLog('Please start mirroring first', 'warn');
            return;
        }
        addLog('Capturing screenshot');
        setIsCapturing(true);
        postMessage({ command: 'screenshot' });
    }, [isConnected, addLog, postMessage]);

    const handleTouchEvent = useCallback(
        (
            displayId: number,
            action: 'down' | 'move' | 'up',
            x: number,
            y: number,
            videoWidth: number,
            videoHeight: number
        ) => {
            postMessage({
                command: 'touch',
                displayId,
                action,
                x,
                y,
                videoWidth,
                videoHeight,
            });
        },
        [postMessage]
    );

    const handleScrollEvent = useCallback(
        (
            displayId: number,
            x: number,
            y: number,
            deltaX: number,
            deltaY: number,
            videoWidth: number,
            videoHeight: number
        ) => {
            if (!isConnected) {
                addLog('Please start mirroring first', 'warn');
                return;
            }

            const message: ScrollEventData = {
                command: 'scroll',
                displayId,
                x,
                y,
                deltaX,
                deltaY,
                videoWidth,
                videoHeight,
            };

            postMessage(message);
        },
        [isConnected, addLog, postMessage]
    );

    const handleKeyEvent = useCallback(
        (displayId: number, action: 'down' | 'up', keyCode: number, metaState: number) => {
            postMessage({
                command: 'key',
                displayId,
                action,
                keyCode,
                metaState,
            });
        },
        [postMessage]
    );

    const handlePasteText = useCallback(
        (displayId: number, text: string) => {
            postMessage({ command: 'paste', displayId, text });
        },
        [postMessage]
    );

    // Toolbar is memo'd and takes ~15 handlers. Every one has to be referentially
    // stable or the memo never hits and the whole settings/more panel tree
    // re-renders on any MirrorApp render.
    const handleShowDeviceSkinChange = useCallback(
        (value: boolean) => updateSetting('showDeviceSkin', value),
        [updateSetting]
    );

    const handleGradientColor1Change = useCallback(
        (color1: string) => updateSetting('gradientColor1', color1),
        [updateSetting]
    );

    const handleGradientColor2Change = useCallback(
        (color2: string) => updateSetting('gradientColor2', color2),
        [updateSetting]
    );

    const handleDeviceSkinColorChange = useCallback(
        (color: string) => updateSetting('deviceSkinColor', color),
        [updateSetting]
    );

    const handleTouchFeedbackChange = useCallback(
        (enabled: boolean) => updateSetting('touchFeedback', enabled),
        [updateSetting]
    );

    const handleQualityChange = useCallback(
        (value: string) => updateSetting('quality', value),
        [updateSetting]
    );

    const handleFpsChange = useCallback(
        (value: string) => updateSetting('fps', value),
        [updateSetting]
    );

    const handleBitrateChange = useCallback(
        (value: string) => updateSetting('bitrate', value),
        [updateSetting]
    );

    const handleCursorStyleChange = useCallback(
        (value: 'crosshair' | 'default') => updateSetting('cursorStyle', value),
        [updateSetting]
    );

    const handlePersistentMirroringChange = useCallback(
        (enabled: boolean) => updateSetting('persistentMirroring', enabled),
        [updateSetting]
    );

    const handleRightClickBackChange = useCallback(
        (enabled: boolean) => updateSetting('rightClickBack', enabled),
        [updateSetting]
    );

    const handleGridLayoutChange = useCallback(
        (layout: GridLayout) => updateSetting('gridLayout', layout),
        [updateSetting]
    );

    const handleClockEnabledChange = useCallback(
        (enabled: boolean) => updateSetting('clockEnabled', enabled),
        [updateSetting]
    );

    const handleClockShowSecondsChange = useCallback(
        (enabled: boolean) => updateSetting('clockShowSeconds', enabled),
        [updateSetting]
    );

    const handleClockShowDateChange = useCallback(
        (enabled: boolean) => updateSetting('clockShowDate', enabled),
        [updateSetting]
    );

    const handleClockFontSizeChange = useCallback(
        (size: number) => updateSetting('clockFontSize', size),
        [updateSetting]
    );

    const handleClockOpacityChange = useCallback(
        (opacity: number) => updateSetting('clockOpacity', opacity),
        [updateSetting]
    );

    const handleClockPositionChange = useCallback(
        (position: ClockPosition) => updateSetting('clockPosition', position),
        [updateSetting]
    );

    // The overlay's own close button has the same effect as the More switch.
    const handleClockClose = useCallback(
        () => updateSetting('clockEnabled', false),
        [updateSetting]
    );

    const handleOpenInNewWindow = useCallback(() => {
        postMessage({
            command: 'open-in-new-window',
            snapshot: {
                deviceId: selectedDeviceId ?? deviceList[0]?.id ?? null,
                displayIds: selectedDisplayIdsRef.current,
                settings: { ...settings },
                wasStreaming: status === 'connected',
            },
        });
    }, [deviceList, postMessage, selectedDeviceId, settings, status]);

    const handleResetSettings = useCallback(() => {
        resetSettings();
        resetZoom();
    }, [resetSettings, resetZoom]);

    // Toggling the device skin is a pure CSS change: the canvas backing store is
    // sized from the decoded frame, not from the skin, so the stream keeps running.
    // The canvas must stay mounted for that - see the `skinVisible` prop below.
    //
    // Both of those resize the canvas' CSS box without a zoom/pan transform, so the
    // rect cache is invalidated here. Zoom and pan go through useZoom's
    // onTransformChange instead, which fires after the transform is written.
    useEffect(() => {
        handleTransformChange();
    }, [showDeviceSkin, frameHeight, gridLayout, handleTransformChange]);

    // Surface the zoom HUD briefly once the stream comes up, so it's discoverable
    useEffect(() => {
        if (isConnected) {
            showHud();
        }
    }, [isConnected, showHud]);

    // Update CSS variable for video container background gradient
    useEffect(() => {
        if (!isLoaded) return;

        if (showDeviceSkin || !isConnected) {
            // Use gradient when device skin is on OR when not connected
            const color1 = settings.gradientColor1 || 'rgba(238, 174, 202, 1)';
            const color2 = settings.gradientColor2 || 'rgba(148, 187, 233, 1)';
            const gradient = `radial-gradient(circle, ${color1} 0%, ${color2} 100%)`;
            document.documentElement.style.setProperty('--video-container-bg-gradient', gradient);
        } else {
            // Use black background when device skin is off AND streaming is active
            document.documentElement.style.setProperty(
                '--video-container-bg-gradient',
                'rgba(0, 0, 0, 1.0)'
            );
        }
    }, [isLoaded, isConnected, showDeviceSkin, settings.gradientColor1, settings.gradientColor2]);

    // Update CSS variable for cursor style
    useEffect(() => {
        if (!isLoaded) return;
        const cursor = settings.cursorStyle || 'crosshair';
        document.documentElement.style.setProperty('--video-canvas-cursor', cursor);
    }, [isLoaded, settings.cursorStyle]);

    const renderTile = (displayId: number) => (
        <MirrorTile
            key={displayId}
            displayId={displayId}
            label={hasMultipleDisplays ? t('Display {0}', displayId) : undefined}
            isConnected={isConnected}
            isActive={hasMultipleDisplays && displayId === activeDisplayId}
            isGridTile={hasMultipleDisplays}
            bus={videoBus}
            skinColor={settings.deviceSkinColor}
            skinVisible={showDeviceSkin}
            touchEnabled={settings.touchFeedback !== false}
            onActivate={handleActivateDisplay}
            onRequestKeyFrame={requestKeyFrame}
            onBackpressureChange={reportBackpressure}
            onRegisterHandle={registerCanvasHandle}
            onTouchEvent={handleTouchEvent}
            onScrollEvent={handleScrollEvent}
            onKeyEvent={handleKeyEvent}
            onPasteText={handlePasteText}
            rightClickBack={rightClickBack}
            onRightClickBack={handleRightClickBack}
            onLog={addLog}
            onZoomWheel={zoomAtPoint}
            onPan={panBy}
            onPanStateChange={handlePanStateChange}
        />
    );

    return (
        <>
            <div
                ref={viewportRef}
                className={`video-container ${
                    !showDeviceSkin && isConnected ? 'no-device-skin' : ''
                } ${isPanning ? 'panning' : ''} ${isPanReady && !isPanning ? 'pan-ready' : ''}`}
                style={
                    {
                        // Custom properties aren't part of React's CSSProperties.
                        // The grid uses a smaller frame height so several tiles fit.
                        '--phone-height': `${hasMultipleDisplays ? tileHeight : frameHeight}px`,
                        '--frame-ratio': DEVICE_SKIN_ASPECT_RATIO,
                        '--grid-columns': gridColumns,
                        '--grid-rows': gridRows,
                    } as CSSProperties
                }
            >
                {isConnected ? (
                    <>
                        {/* useZoom writes `transform` here imperatively - a pan must
                            not go through React state, and React must not fight it.
                            --phone-height therefore rides the container instead: it
                            inherits down to the frame, and React owns that node's
                            style outright. */}
                        <div
                            ref={contentRef}
                            className={`zoom-content${hasMultipleDisplays ? ' mirror-zoom-content' : ''}`}
                        >
                            {/* One tile per live display. Tiles are keyed by id, so
                                toggling another display never remounts this decoder. */}
                            {hasMultipleDisplays ? (
                                <div className={`mirror-grid layout-${gridLayout}`}>
                                    {activeDisplayIds.map(renderTile)}
                                </div>
                            ) : (
                                renderTile(activeDisplayIds[0] ?? 0)
                            )}
                        </div>
                        <ZoomHud
                            zoom={zoom}
                            isVisible={isHudVisible}
                            isPanned={panX !== 0 || panY !== 0}
                            onZoomIn={zoomIn}
                            onZoomOut={zoomOut}
                            onReset={resetZoom}
                            onHoldVisible={holdHud}
                            onReleaseVisible={showHud}
                        />
                        {clockEnabled && (
                            <ClockOverlay
                                position={clockPosition}
                                showSeconds={clockShowSeconds}
                                showDate={clockShowDate}
                                fontSize={clockFontSize}
                                opacity={clockOpacity}
                                onPositionChange={handleClockPositionChange}
                                onClose={handleClockClose}
                            />
                        )}
                    </>
                ) : (
                    <Placeholder
                        error={error}
                        isConnecting={status === 'connecting'}
                        onStart={error ? handleRetry : handleStart}
                    />
                )}
            </div>
            <Toolbar
                status={status}
                onStart={handleStart}
                onStop={handleStop}
                onHome={handleHome}
                onBack={handleBack}
                onAppView={handleAppView}
                onScreenshot={handleScreenshot}
                isCapturing={isCapturing}
                devices={deviceList}
                selectedDeviceId={selectedDeviceId}
                onSelectDevice={handleSelectDevice}
                onRefreshDevices={handleRefreshDevices}
                wirelessIp={wirelessIp}
                onWirelessIpChange={setWirelessIp}
                onConnectWireless={handleConnectWireless}
                wirelessBusy={wirelessBusy}
                wirelessMessage={wirelessMessage}
                toolbarPosition="bottom"
                showDeviceSkin={showDeviceSkin}
                onShowDeviceSkinChange={handleShowDeviceSkinChange}
                gradientColor1={settings.gradientColor1}
                gradientColor2={settings.gradientColor2}
                onGradientColor1Change={handleGradientColor1Change}
                onGradientColor2Change={handleGradientColor2Change}
                deviceSkinColor={settings.deviceSkinColor}
                onDeviceSkinColorChange={handleDeviceSkinColorChange}
                touchFeedback={settings.touchFeedback !== false}
                onTouchFeedbackChange={handleTouchFeedbackChange}
                quality={settings.quality}
                onQualityChange={handleQualityChange}
                fps={settings.fps}
                onFpsChange={handleFpsChange}
                bitrate={settings.bitrate}
                onBitrateChange={handleBitrateChange}
                cursorStyle={settings.cursorStyle}
                onCursorStyleChange={handleCursorStyleChange}
                onResetSettings={handleResetSettings}
                persistentMirroring={persistentMirroring}
                onPersistentMirroringChange={handlePersistentMirroringChange}
                rightClickBack={rightClickBack}
                onRightClickBackChange={handleRightClickBackChange}
                gridLayout={gridLayout}
                onGridLayoutChange={handleGridLayoutChange}
                onOpenInNewWindow={handleOpenInNewWindow}
                displays={displays}
                selectedDisplayIds={selectedDisplayIds}
                onToggleDisplay={handleToggleDisplay}
                onRefreshDisplays={handleRefreshDisplays}
                isLoadingDisplays={isLoadingDisplays}
                activeDisplayId={activeDisplayId}
                clockEnabled={clockEnabled}
                clockShowSeconds={clockShowSeconds}
                clockShowDate={clockShowDate}
                clockFontSize={clockFontSize}
                clockOpacity={clockOpacity}
                onClockEnabledChange={handleClockEnabledChange}
                onClockShowSecondsChange={handleClockShowSecondsChange}
                onClockShowDateChange={handleClockShowDateChange}
                onClockFontSizeChange={handleClockFontSizeChange}
                onClockOpacityChange={handleClockOpacityChange}
            />
        </>
    );
}
