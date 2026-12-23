import { useState, useEffect, useLayoutEffect, useRef, memo, type ReactNode } from 'react';
import {
    Smartphone,
    Monitor,
    ChevronLeft,
    ChevronDown,
    Circle,
    Square,
    Play,
    Square as StopIcon,
    Camera,
    Loader2,
    MoreVertical,
    Settings,
    RotateCw,
    RotateCcw,
    Check,
    ExternalLink,
    CloudUpload,
    FolderOpen,
    BugPlay,
    Terminal,
} from 'lucide-react';
import type {
    ConnectionStatus,
    DeviceListItem,
    DisplayInfo,
    GridLayout,
    MirrorToolId,
} from '../types';
import { vscode } from '../vscode';
import { SettingsPanel } from './SettingsPanel';
import { MorePanel } from './MorePanel';
import { Tooltip } from './Tooltip';
import { t } from '../i18n';
import '../styles/deviceSelector.css';

// One 32px button plus the 2px flex gap between toolbar buttons.
const TOOL_SLOT_WIDTH = 34;
// The device selector is flex:1 but must never shrink below this (see markup).
const DEVICE_GROUP_MIN_WIDTH = 50;

interface ToolbarProps {
    status: ConnectionStatus;
    onStart: () => void;
    onStop: () => void;
    onHome?: () => void;
    onBack?: () => void;
    onAppView?: () => void;
    onScreenshot?: () => void;
    isCapturing?: boolean;
    devices: DeviceListItem[];
    selectedDeviceId: string | null;
    onSelectDevice: (deviceId: string) => void;
    onRefreshDevices: () => void;
    wirelessIp?: string;
    onWirelessIpChange?: (value: string) => void;
    onConnectWireless?: (ip: string) => void;
    wirelessBusy?: boolean;
    wirelessMessage?: string;
    toolbarPosition?: 'top' | 'bottom';
    showDeviceSkin?: boolean;
    onShowDeviceSkinChange?: (show: boolean) => void;
    gradientColor1?: string;
    gradientColor2?: string;
    onGradientColor1Change?: (color1: string) => void;
    onGradientColor2Change?: (color2: string) => void;
    deviceSkinColor?: string;
    onDeviceSkinColorChange?: (color: string) => void;
    touchFeedback?: boolean;
    onTouchFeedbackChange?: (enabled: boolean) => void;
    quality?: string;
    onQualityChange?: (quality: string) => void;
    fps?: string;
    onFpsChange?: (fps: string) => void;
    bitrate?: string;
    onBitrateChange?: (bitrate: string) => void;
    cursorStyle?: 'crosshair' | 'default';
    onCursorStyleChange?: (style: 'crosshair' | 'default') => void;
    onResetSettings?: () => void;
    persistentMirroring?: boolean;
    onPersistentMirroringChange?: (enabled: boolean) => void;
    rightClickBack?: boolean;
    onRightClickBackChange?: (enabled: boolean) => void;
    gridLayout?: GridLayout;
    onGridLayoutChange?: (layout: GridLayout) => void;
    onOpenInNewWindow?: () => void;
    displays?: DisplayInfo[];
    selectedDisplayIds?: number[];
    onToggleDisplay?: (displayId: number) => void;
    onRefreshDisplays?: () => void;
    isLoadingDisplays?: boolean;
    activeDisplayId?: number;
    clockEnabled?: boolean;
    clockShowSeconds?: boolean;
    clockShowDate?: boolean;
    clockFontSize?: number;
    clockOpacity?: number;
    onClockEnabledChange?: (enabled: boolean) => void;
    onClockShowSecondsChange?: (enabled: boolean) => void;
    onClockShowDateChange?: (enabled: boolean) => void;
    onClockFontSizeChange?: (size: number) => void;
    onClockOpacityChange?: (opacity: number) => void;
}

export const Toolbar = memo(function Toolbar({
    status,
    onStart,
    onStop,
    onHome,
    onBack,
    onAppView,
    onScreenshot,
    isCapturing = false,
    devices,
    selectedDeviceId,
    onSelectDevice,
    onRefreshDevices,
    wirelessIp = '',
    onWirelessIpChange,
    onConnectWireless,
    wirelessBusy = false,
    wirelessMessage,
    toolbarPosition = 'bottom',
    showDeviceSkin,
    onShowDeviceSkinChange,
    gradientColor1,
    gradientColor2,
    onGradientColor1Change,
    onGradientColor2Change,
    deviceSkinColor,
    onDeviceSkinColorChange,
    touchFeedback,
    onTouchFeedbackChange,
    quality,
    onQualityChange,
    fps,
    onFpsChange,
    bitrate,
    onBitrateChange,
    cursorStyle,
    onCursorStyleChange,
    onResetSettings,
    persistentMirroring = false,
    onPersistentMirroringChange,
    rightClickBack,
    onRightClickBackChange,
    gridLayout = 'auto',
    onGridLayoutChange,
    onOpenInNewWindow,
    displays = [],
    selectedDisplayIds = [],
    onToggleDisplay,
    onRefreshDisplays,
    isLoadingDisplays = false,
    activeDisplayId,
    clockEnabled = false,
    clockShowSeconds = true,
    clockShowDate = false,
    clockFontSize = 24,
    clockOpacity = 0.75,
    onClockEnabledChange,
    onClockShowSecondsChange,
    onClockShowDateChange,
    onClockFontSizeChange,
    onClockOpacityChange,
}: ToolbarProps) {
    const isConnected = status === 'connected';
    const isConnecting = status === 'connecting';
    const [showDeviceDropdown, setShowDeviceDropdown] = useState(false);
    const [showDisplayDropdown, setShowDisplayDropdown] = useState(false);
    const [showSettingsPanel, setShowSettingsPanel] = useState(false);
    const [showMorePanel, setShowMorePanel] = useState(false);
    // Tools start docked in the bottom bar. Width measurement may fold the tail
    // into More, but the default is always "show everything".
    const [visibleToolCount, setVisibleToolCount] = useState(4);
    const rowRef = useRef<HTMLDivElement>(null);
    const displayGroupRef = useRef<HTMLDivElement>(null);
    const navGroupRef = useRef<HTMLDivElement>(null);
    const actionsGroupRef = useRef<HTMLDivElement>(null);

    // Quick control toggle states (persisted in Toolbar so they survive panel close/open)
    const [screenOff, setScreenOff] = useState(false);
    const [showTouches, setShowTouches] = useState(false);
    const [stayAwake, setStayAwake] = useState(false);
    const [darkMode, setDarkMode] = useState(false);

    // Reset screen off state when streaming stops. Derived from the status prop
    // rather than a second `message` listener - that listener ran for every video
    // packet just to check for one message type.
    useEffect(() => {
        if (status === 'disconnected') {
            setScreenOff(false);
        }
    }, [status]);

    // Decide how many tools fit in the bar. The device selector is allowed to
    // shrink to its minimum, every other group is measured as-is, and only the
    // tools that do not fit are handed back to the More panel.
    useLayoutEffect(() => {
        const row = rowRef.current;
        const displayGroup = displayGroupRef.current;
        const navGroup = navGroupRef.current;
        const actionsGroup = actionsGroupRef.current;
        if (!row || !displayGroup || !navGroup || !actionsGroup) {
            return;
        }

        const measure = () => {
            // Four gaps between the five groups in the row.
            const fixedWidth =
                displayGroup.offsetWidth + navGroup.offsetWidth + actionsGroup.offsetWidth + 16;
            const available = row.clientWidth - DEVICE_GROUP_MIN_WIDTH - fixedWidth;
            const next = Math.max(0, Math.min(4, Math.floor(available / TOOL_SLOT_WIDTH)));
            setVisibleToolCount((previous) => (previous === next ? previous : next));
        };

        measure();

        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', measure);
            return () => window.removeEventListener('resize', measure);
        }

        const observer = new ResizeObserver(measure);
        observer.observe(row);
        observer.observe(displayGroup);
        observer.observe(navGroup);
        observer.observe(actionsGroup);
        return () => observer.disconnect();
    }, []);

    const selectedDevice = devices.find((d) => d.id === selectedDeviceId);
    const statusDotClass =
        status === 'connected'
            ? 'connected'
            : status === 'connecting'
              ? 'connecting'
              : 'disconnected';

    const displaySummary =
        selectedDisplayIds.length > 1
            ? t('{0} displays', selectedDisplayIds.length)
            : selectedDisplayIds.length === 1
              ? t('Display {0}', selectedDisplayIds[0])
              : t('Displays');

    const handleDeviceSelect = (deviceId: string) => {
        onSelectDevice(deviceId);
        setShowDeviceDropdown(false);
    };

    const closeOverlays = () => {
        setShowMorePanel(false);
        setShowSettingsPanel(false);
        setShowDeviceDropdown(false);
        setShowDisplayDropdown(false);
    };

    const toolItems: Array<{
        id: MirrorToolId;
        label: string;
        description: string;
        icon: ReactNode;
        tooltipIcon: ReactNode;
        iconColor: 'blue' | 'green' | 'yellow';
        onClick: () => void;
    }> = [
        {
            id: 'apk',
            label: t('APK Installer'),
            description: t('Drop or select APK files to install'),
            icon: <CloudUpload size={14} />,
            tooltipIcon: <CloudUpload size={10} />,
            iconColor: 'blue',
            onClick: () => {
                setShowMorePanel(true);
                setShowSettingsPanel(false);
                setShowDeviceDropdown(false);
                setShowDisplayDropdown(false);
            },
        },
        {
            id: 'files',
            label: t('File Manager'),
            description: t('Browse device files'),
            icon: <FolderOpen size={14} />,
            tooltipIcon: <FolderOpen size={10} />,
            iconColor: 'green',
            onClick: () => {
                closeOverlays();
                vscode.postMessage({ command: 'open-file-manager' });
            },
        },
        {
            id: 'logcat',
            label: t('ADB Logcat'),
            description: t('Real-time Android device logs'),
            icon: <BugPlay size={14} />,
            tooltipIcon: <BugPlay size={10} />,
            iconColor: 'blue',
            onClick: () => {
                closeOverlays();
                vscode.postMessage({ command: 'open-logcat' });
            },
        },
        {
            id: 'shell',
            label: t('ADB Shell'),
            description: t('Run commands, screenshots, and more'),
            icon: <Terminal size={14} />,
            tooltipIcon: <Terminal size={10} />,
            iconColor: 'yellow',
            onClick: () => {
                closeOverlays();
                vscode.postMessage({ command: 'open-shell-logs' });
            },
        },
    ];
    const hiddenToolIds = toolItems.slice(visibleToolCount).map((tool) => tool.id);

    return (
        <>
            {/* Clicking anywhere outside the toolbar/panel closes the overlay. */}
            {(showSettingsPanel || showMorePanel || showDeviceDropdown || showDisplayDropdown) && (
                <div className="panel-backdrop" onPointerDown={closeOverlays} aria-hidden="true" />
            )}
            <div
                className={`toolbar-container ${toolbarPosition === 'top' ? 'toolbar-at-top' : ''}`}
            >
                {/* Settings Panel */}
                {showSettingsPanel && (
                    <SettingsPanel
                        onClose={() => setShowSettingsPanel(false)}
                        toolbarPosition={toolbarPosition}
                        showDeviceSkin={showDeviceSkin}
                        onShowDeviceSkinChange={onShowDeviceSkinChange}
                        gradientColor1={gradientColor1}
                        gradientColor2={gradientColor2}
                        onGradientColor1Change={onGradientColor1Change}
                        onGradientColor2Change={onGradientColor2Change}
                        deviceSkinColor={deviceSkinColor}
                        onDeviceSkinColorChange={onDeviceSkinColorChange}
                        touchFeedback={touchFeedback}
                        onTouchFeedbackChange={onTouchFeedbackChange}
                        quality={quality}
                        onQualityChange={onQualityChange}
                        fps={fps}
                        onFpsChange={onFpsChange}
                        bitrate={bitrate}
                        onBitrateChange={onBitrateChange}
                        cursorStyle={cursorStyle}
                        onCursorStyleChange={onCursorStyleChange}
                        persistentMirroring={persistentMirroring}
                        onPersistentMirroringChange={onPersistentMirroringChange}
                        rightClickBack={rightClickBack}
                        onRightClickBackChange={onRightClickBackChange}
                        gridLayout={gridLayout}
                        onGridLayoutChange={onGridLayoutChange}
                        onResetSettings={onResetSettings}
                    />
                )}

                {/* More Panel */}
                {showMorePanel && (
                    <MorePanel
                        onClose={() => setShowMorePanel(false)}
                        toolbarPosition={toolbarPosition}
                        hiddenTools={hiddenToolIds}
                        screenOff={screenOff}
                        onScreenOffChange={setScreenOff}
                        showTouches={showTouches}
                        onShowTouchesChange={setShowTouches}
                        stayAwake={stayAwake}
                        onStayAwakeChange={setStayAwake}
                        darkMode={darkMode}
                        onDarkModeChange={setDarkMode}
                        activeDisplayId={activeDisplayId}
                        clockEnabled={clockEnabled}
                        clockShowSeconds={clockShowSeconds}
                        clockShowDate={clockShowDate}
                        clockFontSize={clockFontSize}
                        clockOpacity={clockOpacity}
                        onClockEnabledChange={(value) => onClockEnabledChange?.(value)}
                        onClockShowSecondsChange={(value) => onClockShowSecondsChange?.(value)}
                        onClockShowDateChange={(value) => onClockShowDateChange?.(value)}
                        onClockFontSizeChange={(value) => onClockFontSizeChange?.(value)}
                        onClockOpacityChange={(value) => onClockOpacityChange?.(value)}
                    />
                )}

                <div className={`toolbar ${toolbarPosition === 'top' ? 'toolbar-at-top' : ''}`}>
                    <div className="toolbar-row" ref={rowRef}>
                        {/* Left: Device Selector */}
                        <div className="toolbar-group" style={{ flex: 1, minWidth: 50 }}>
                            <div className="device-selector">
                                <button
                                    className="device-selector-btn"
                                    onClick={() => {
                                        setShowDeviceDropdown(!showDeviceDropdown);
                                        setShowDisplayDropdown(false);
                                        setShowSettingsPanel(false);
                                        setShowMorePanel(false);
                                    }}
                                >
                                    <div className="device-info">
                                        <div
                                            className="device-icon"
                                            style={{ position: 'relative' }}
                                        >
                                            <Smartphone size={14} />
                                            <div
                                                className={`device-status-dot ${statusDotClass}`}
                                                style={{
                                                    position: 'absolute',
                                                    bottom: -2,
                                                    right: -2,
                                                    border: '2px solid var(--vsc-secondary)',
                                                }}
                                            />
                                        </div>
                                        <span className="device-name">
                                            {selectedDevice?.name || t('No Device')}
                                        </span>
                                    </div>
                                    <ChevronDown size={10} />
                                </button>

                                {/* Device Dropdown */}
                                {showDeviceDropdown && (
                                    <div className="toolbar-device-dropdown">
                                        <div className="device-dropdown-header">
                                            <span className="device-dropdown-title">
                                                {t('Devices')}
                                            </span>
                                            <button
                                                className="btn-icon"
                                                style={{ width: 28, height: 28 }}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onRefreshDevices();
                                                }}
                                                title={t('Scan for devices')}
                                            >
                                                <RotateCw size={14} />
                                            </button>
                                        </div>
                                        <div className="device-list">
                                            {devices.length === 0 ? (
                                                <div
                                                    style={{
                                                        padding: '20px',
                                                        textAlign: 'center',
                                                        color: 'var(--vsc-text-muted)',
                                                        fontSize: '12px',
                                                    }}
                                                >
                                                    {t('No devices found')}
                                                </div>
                                            ) : (
                                                devices.map((device) => (
                                                    <button
                                                        key={device.id}
                                                        className={`device-item ${
                                                            device.id === selectedDeviceId
                                                                ? 'selected'
                                                                : ''
                                                        }`}
                                                        onClick={() =>
                                                            handleDeviceSelect(device.id)
                                                        }
                                                    >
                                                        <div
                                                            className={`device-status-dot ${
                                                                device.status === 'device'
                                                                    ? 'connected'
                                                                    : 'disconnected'
                                                            }`}
                                                        />
                                                        <div className="device-item-info">
                                                            <div className="device-item-name">
                                                                {device.name}
                                                            </div>
                                                            <div className="device-item-id">
                                                                {device.id}
                                                            </div>
                                                        </div>
                                                        {device.id === selectedDeviceId && (
                                                            <Check
                                                                size={14}
                                                                color="var(--vsc-green)"
                                                            />
                                                        )}
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                        {onConnectWireless && onWirelessIpChange && (
                                            <div className="device-wireless">
                                                <div className="device-wireless-title">
                                                    {t('Wireless ADB')}
                                                </div>
                                                <div className="device-wireless-row">
                                                    <input
                                                        className="device-wireless-input focus-ring"
                                                        value={wirelessIp}
                                                        onChange={(e) =>
                                                            onWirelessIpChange(e.target.value)
                                                        }
                                                        placeholder={t(
                                                            'IP:port (e.g. 192.168.1.2:5555)'
                                                        )}
                                                        disabled={wirelessBusy}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                                e.preventDefault();
                                                                onConnectWireless(wirelessIp);
                                                            }
                                                        }}
                                                    />
                                                    <button
                                                        className="device-dropdown-refresh focus-ring"
                                                        type="button"
                                                        onClick={() =>
                                                            onConnectWireless(wirelessIp)
                                                        }
                                                        disabled={
                                                            wirelessBusy || !wirelessIp.trim()
                                                        }
                                                        title={t('Connect over Wi-Fi')}
                                                    >
                                                        {wirelessBusy
                                                            ? t('Connecting…')
                                                            : t('Connect')}
                                                    </button>
                                                </div>
                                                {wirelessMessage && (
                                                    <div
                                                        className="device-wireless-message"
                                                        title={wirelessMessage}
                                                    >
                                                        {wirelessMessage}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Displays: next to device selection for quick multi-display setup */}
                        <div className="toolbar-group toolbar-display-group" ref={displayGroupRef}>
                            <div
                                className={`display-selector ${
                                    toolbarPosition === 'top' ? 'open-down' : 'open-up'
                                }`}
                            >
                                <button
                                    className="display-selector-btn"
                                    onClick={() => {
                                        setShowDisplayDropdown(!showDisplayDropdown);
                                        setShowDeviceDropdown(false);
                                        setShowSettingsPanel(false);
                                        setShowMorePanel(false);
                                    }}
                                    title={t('Select displays')}
                                    aria-label={t('Select displays')}
                                >
                                    <Monitor size={14} />
                                    <span className="display-selector-label">{displaySummary}</span>
                                    <ChevronDown
                                        size={10}
                                        className={`device-selector-arrow ${
                                            showDisplayDropdown ? 'open' : ''
                                        }`}
                                    />
                                </button>

                                {showDisplayDropdown && (
                                    <div className="toolbar-display-dropdown">
                                        <div className="device-dropdown-header">
                                            <span className="device-dropdown-title">
                                                {t('Displays')}
                                            </span>
                                            <button
                                                className="btn-icon"
                                                style={{ width: 24, height: 24 }}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onRefreshDisplays?.();
                                                }}
                                                disabled={isLoadingDisplays}
                                                title={t('Refresh displays')}
                                            >
                                                <RotateCcw
                                                    size={13}
                                                    className={isLoadingDisplays ? 'icon-spin' : ''}
                                                />
                                            </button>
                                        </div>
                                        <div className="display-options">
                                            {displays.length === 0 ? (
                                                <div className="display-empty">
                                                    {isLoadingDisplays
                                                        ? t('Detecting displays…')
                                                        : t('No displays detected')}
                                                </div>
                                            ) : (
                                                displays.map((display) => {
                                                    const selected = selectedDisplayIds.includes(
                                                        display.id
                                                    );
                                                    return (
                                                        <button
                                                            key={display.id}
                                                            className={`display-option${
                                                                selected ? ' selected' : ''
                                                            }`}
                                                            onClick={() =>
                                                                onToggleDisplay?.(display.id)
                                                            }
                                                            disabled={!onToggleDisplay}
                                                            title={t('Toggle this display')}
                                                        >
                                                            <span className="display-option-check">
                                                                {selected && <Check size={12} />}
                                                            </span>
                                                            <span className="display-option-name">
                                                                {t('Display {0}', display.id)}
                                                            </span>
                                                            {display.resolution && (
                                                                <span className="display-option-resolution">
                                                                    {display.resolution}
                                                                </span>
                                                            )}
                                                        </button>
                                                    );
                                                })
                                            )}
                                        </div>
                                        <div className="display-section-hint toolbar-display-hint">
                                            {t(
                                                'Selected displays are mirrored together in a grid.'
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Center: Navigation Controls */}
                        <div
                            className="toolbar-group"
                            style={{ padding: '0 4px' }}
                            ref={navGroupRef}
                        >
                            <Tooltip
                                content={t('Back')}
                                description={t('Navigate back on device')}
                                icon={<ChevronLeft size={10} />}
                                iconColor="gray"
                            >
                                <button
                                    className="btn-icon"
                                    onClick={onBack}
                                    disabled={!isConnected}
                                >
                                    <ChevronLeft size={14} />
                                </button>
                            </Tooltip>
                            <Tooltip
                                content={t('Home')}
                                description={t('Go to home screen')}
                                icon={<Circle size={8} />}
                                iconColor="gray"
                            >
                                <button
                                    className="btn-icon"
                                    onClick={onHome}
                                    disabled={!isConnected}
                                >
                                    <Circle size={10} />
                                </button>
                            </Tooltip>
                            <Tooltip
                                content={t('Recent Apps')}
                                description={t('View recent applications')}
                                icon={<Square size={10} />}
                                iconColor="gray"
                            >
                                <button
                                    className="btn-icon"
                                    onClick={onAppView}
                                    disabled={!isConnected}
                                >
                                    <Square size={14} />
                                </button>
                            </Tooltip>
                        </div>

                        {/* Tools: docked by default; only overflow goes into More. */}
                        <div
                            className="toolbar-group toolbar-tools-group"
                            aria-label={t('Additional Tools')}
                        >
                            {toolItems.slice(0, visibleToolCount).map((tool) => (
                                <Tooltip
                                    key={tool.id}
                                    content={tool.label}
                                    description={tool.description}
                                    icon={tool.tooltipIcon}
                                    iconColor={tool.iconColor}
                                    position="top"
                                    align="right"
                                >
                                    <button
                                        className="btn-icon"
                                        onClick={tool.onClick}
                                        aria-label={tool.label}
                                    >
                                        {tool.icon}
                                    </button>
                                </Tooltip>
                            ))}
                        </div>

                        {/* Right: Actions */}
                        <div className="toolbar-group" ref={actionsGroupRef}>
                            <Tooltip
                                content={isConnected ? t('Stop Mirroring') : t('Start Mirroring')}
                                description={
                                    isConnected
                                        ? t('Stop screen mirroring session')
                                        : t('Begin screen mirroring session')
                                }
                                icon={isConnected ? <StopIcon size={10} /> : <Play size={10} />}
                                iconColor={isConnected ? 'red' : 'green'}
                                position="top"
                                align="right"
                            >
                                <button
                                    className="btn-icon"
                                    onClick={isConnected ? onStop : onStart}
                                    disabled={isConnecting}
                                    style={{
                                        color: isConnected ? 'var(--vsc-red)' : 'var(--vsc-green)',
                                    }}
                                >
                                    {isConnected ? <StopIcon size={14} /> : <Play size={14} />}
                                </button>
                            </Tooltip>
                            <Tooltip
                                content={isCapturing ? t('Capturing…') : t('Screenshot')}
                                description={t('Capture device screen to clipboard')}
                                icon={<Camera size={10} />}
                                iconColor="blue"
                                position="top"
                                align="right"
                            >
                                <button
                                    className="btn-icon"
                                    onClick={onScreenshot}
                                    disabled={!isConnected || isCapturing}
                                >
                                    {isCapturing ? (
                                        <Loader2 size={14} className="icon-spin" />
                                    ) : (
                                        <Camera size={14} />
                                    )}
                                </button>
                            </Tooltip>
                            <Tooltip
                                content={t('Open in New Window')}
                                description={t('Move mirror into a separate VS Code window')}
                                icon={<ExternalLink size={10} />}
                                iconColor="blue"
                                position="top"
                                align="right"
                            >
                                <button
                                    className="btn-icon"
                                    onClick={onOpenInNewWindow}
                                    disabled={!onOpenInNewWindow}
                                >
                                    <ExternalLink size={14} />
                                </button>
                            </Tooltip>
                            <Tooltip
                                content={t('More Options')}
                                description={t('APK install & additional tools')}
                                icon={<MoreVertical size={10} />}
                                iconColor="blue"
                                position="top"
                                align="right"
                            >
                                <button
                                    className="btn-icon"
                                    onClick={() => {
                                        setShowMorePanel(!showMorePanel);
                                        setShowSettingsPanel(false);
                                        setShowDeviceDropdown(false);
                                        setShowDisplayDropdown(false);
                                    }}
                                >
                                    <MoreVertical size={14} />
                                </button>
                            </Tooltip>
                            <Tooltip
                                content={t('Settings')}
                                description={t('Configure quality, FPS & audio options')}
                                icon={<Settings size={10} />}
                                iconColor="gray"
                                position="top"
                                align="right"
                            >
                                <button
                                    className="btn-icon"
                                    onClick={() => {
                                        setShowSettingsPanel(!showSettingsPanel);
                                        setShowMorePanel(false);
                                        setShowDeviceDropdown(false);
                                        setShowDisplayDropdown(false);
                                    }}
                                >
                                    <Settings size={14} />
                                </button>
                            </Tooltip>
                        </div>
                    </div>
                </div>
            </div>
        </>
    );
});
