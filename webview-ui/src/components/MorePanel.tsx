import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import {
    X,
    CloudUpload,
    Info,
    FolderOpen,
    Camera,
    Terminal,
    BugPlay,
    ChevronRight,
    Smartphone,
    Loader2,
    Volume2,
    Volume1,
    Lock,
    MonitorOff,
    Hand,
    Coffee,
    Moon,
    Sun,
    Clock,
} from 'lucide-react';
import { vscode } from '../vscode';
import { t } from '../i18n';
import type { MirrorToolId } from '../types';

interface MorePanelProps {
    onClose: () => void;
    toolbarPosition?: 'top' | 'bottom';
    /** Tools that did not fit in the toolbar. APK is always shown here. */
    hiddenTools?: MirrorToolId[];
    // Quick control toggle states (lifted to parent for persistence)
    screenOff: boolean;
    onScreenOffChange: (value: boolean) => void;
    showTouches: boolean;
    onShowTouchesChange: (value: boolean) => void;
    stayAwake: boolean;
    onStayAwakeChange: (value: boolean) => void;
    darkMode: boolean;
    onDarkModeChange: (value: boolean) => void;
    /** Screen-power commands follow the focused display, like keyboard input. */
    activeDisplayId?: number;
    clockEnabled: boolean;
    clockShowSeconds: boolean;
    clockShowDate: boolean;
    clockFontSize: number;
    clockOpacity: number;
    onClockEnabledChange: (value: boolean) => void;
    onClockShowSecondsChange: (value: boolean) => void;
    onClockShowDateChange: (value: boolean) => void;
    onClockFontSizeChange: (value: number) => void;
    onClockOpacityChange: (value: number) => void;
}

export function MorePanel({
    onClose,
    hiddenTools = ['files', 'logcat', 'shell'],
    screenOff,
    onScreenOffChange,
    showTouches,
    onShowTouchesChange,
    stayAwake,
    onStayAwakeChange,
    darkMode,
    onDarkModeChange,
    activeDisplayId,
    clockEnabled,
    clockShowSeconds,
    clockShowDate,
    clockFontSize,
    clockOpacity,
    onClockEnabledChange,
    onClockShowSecondsChange,
    onClockShowDateChange,
    onClockFontSizeChange,
    onClockOpacityChange,
}: MorePanelProps) {
    const [selectedApkPaths, setSelectedApkPaths] = useState<string[]>([]);
    // All switches are on by default, matching the previous -r behaviour plus
    // downgrade/test/permission grants the user asked for.
    const [installFlags, setInstallFlags] = useState<string[]>(['-r', '-d', '-t', '-g']);
    const [isDragging, setIsDragging] = useState(false);
    const [installing, setInstalling] = useState(false);
    const [statusMessage, setStatusMessage] = useState<
        { level: 'info' | 'warn' | 'error'; message: string } | undefined
    >(undefined);

    useEffect(() => {
        const handler = (event: MessageEvent<any>) => {
            const msg = event.data;
            if (!msg || typeof msg !== 'object') return;

            if (msg.type === 'apk-files-selected' && Array.isArray(msg.paths)) {
                setSelectedApkPaths(msg.paths);
                setStatusMessage({
                    level: 'info',
                    message: t('Selected {0} APK(s)', msg.paths.length),
                });
            }

            if (msg.type === 'apk-install-status') {
                setInstalling(true);
                setStatusMessage({
                    level: msg.level ?? 'info',
                    message: msg.message ?? t('Installing...'),
                });
            }

            if (msg.type === 'apk-install-result') {
                setInstalling(false);
                setStatusMessage({
                    level: msg.success ? 'info' : 'error',
                    message:
                        msg.message ??
                        (msg.success ? t('Install complete.') : t('Install failed.')),
                });
            }
        };

        window.addEventListener('message', handler);
        return () => window.removeEventListener('message', handler);
    }, []);

    const handleBrowse = () => {
        vscode.postMessage({ command: 'pick-apk-files' });
    };

    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setIsDragging(false);

        const files = Array.from(event.dataTransfer.files).filter((f) =>
            f.name.toLowerCase().endsWith('.apk')
        );

        // VS Code webviews often do NOT provide absolute file paths via drag/drop.
        // Try best-effort (Electron sometimes exposes a non-standard `path` field),
        // otherwise fall back to the VS Code picker.
        const paths = files
            .map((f) => (f as any)?.path as string | undefined)
            .filter((p): p is string => !!p);

        if (paths.length > 0) {
            setSelectedApkPaths(paths);
            setStatusMessage({
                level: 'info',
                message: t('Selected {0} APK(s)', paths.length),
            });
        } else {
            setStatusMessage({
                level: 'warn',
                message: t(
                    "Drag-and-drop doesn't expose file paths here. Click to browse instead."
                ),
            });
            handleBrowse();
        }
    };

    const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setIsDragging(true);
    };

    const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setIsDragging(false);
    };

    const handleInstall = () => {
        setStatusMessage(undefined);
        vscode.postMessage({
            command: 'install-apk',
            files: selectedApkPaths.length > 0 ? selectedApkPaths : undefined,
            flags: installFlags,
        });
    };

    const toggleInstallFlag = (flag: string) => {
        setInstallFlags((previous) =>
            previous.includes(flag) ? previous.filter((item) => item !== flag) : [...previous, flag]
        );
    };

    const removeFile = (index: number) => {
        setSelectedApkPaths((prev) => prev.filter((_, i) => i !== index));
    };

    // Only the tools that were folded out of the bottom bar are listed here.
    // The APK installer stays available because its pick/drop UI lives in this panel.
    const additionalTools: Array<{
        id: MirrorToolId;
        label: string;
        description: string;
        icon: ReactNode;
        gradient: string;
        onClick: () => void;
    }> = [
        {
            id: 'files',
            label: t('File Manager'),
            description: t('Browse device files'),
            icon: <FolderOpen size={14} color="var(--vsc-green)" />,
            gradient:
                'linear-gradient(to bottom right, rgba(63, 185, 80, 0.2), rgba(63, 185, 80, 0.1))',
            onClick: () => {
                vscode.postMessage({ command: 'open-file-manager' });
                onClose();
            },
        },
        {
            id: 'logcat',
            label: t('ADB Logcat'),
            description: t('Real-time Android device logs'),
            icon: <BugPlay size={14} color="var(--vsc-blue)" />,
            gradient:
                'linear-gradient(to bottom right, rgba(88, 166, 255, 0.2), rgba(88, 166, 255, 0.1))',
            onClick: () => {
                vscode.postMessage({ command: 'open-logcat' });
                onClose();
            },
        },
        {
            id: 'shell',
            label: t('ADB Shell'),
            description: t('Run commands, screenshots, and more'),
            icon: <Terminal size={14} color="var(--vsc-yellow)" />,
            gradient:
                'linear-gradient(to bottom right, rgba(210, 153, 34, 0.2), rgba(210, 153, 34, 0.1))',
            onClick: () => {
                vscode.postMessage({ command: 'open-shell-logs' });
                onClose();
            },
        },
    ];
    const foldedTools = additionalTools.filter((tool) => hiddenTools.includes(tool.id));

    // Rendered at call time so t() sees the locale set before React mounts.
    const installFlagOptions = [
        { flag: '-r', label: t('Replace existing app (-r)') },
        { flag: '-d', label: t('Allow version downgrade (-d)') },
        { flag: '-t', label: t('Allow test packages (-t)') },
        { flag: '-g', label: t('Grant all runtime permissions (-g)') },
    ];

    return (
        <div className="panel-overlay">
            <div className="panel-header">
                <span className="panel-title">{t('More Options')}</span>
                <button className="panel-close-btn" onClick={onClose}>
                    <X size={14} />
                </button>
            </div>

            <div className="panel-content">
                {/* APK Installer Section */}
                <div style={{ marginBottom: 16 }}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            marginBottom: 12,
                        }}
                    >
                        <div
                            style={{
                                width: 32,
                                height: 32,
                                borderRadius: 8,
                                background:
                                    'linear-gradient(to bottom right, rgba(88, 166, 255, 0.2), rgba(188, 140, 255, 0.2))',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <Smartphone size={14} color="var(--vsc-blue)" />
                        </div>
                        <div>
                            <div
                                style={{
                                    fontSize: 14,
                                    fontWeight: 500,
                                    color: 'var(--vsc-text)',
                                }}
                            >
                                {t('APK Installer')}
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--vsc-text-muted)' }}>
                                {t('Drop or select APK files to install')}
                            </div>
                        </div>
                    </div>

                    {/* Drop Zone */}
                    <div
                        style={{
                            position: 'relative',
                            border: `2px dashed ${
                                isDragging ? 'var(--vsc-blue)' : 'var(--vsc-border)'
                            }`,
                            borderRadius: 12,
                            padding: 24,
                            background: isDragging
                                ? 'rgba(88, 166, 255, 0.1)'
                                : 'rgba(48, 54, 61, 0.3)',
                            cursor: 'pointer',
                            transition: 'all 0.2s ease',
                        }}
                        onClick={handleBrowse}
                        onDrop={handleDrop}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                    >
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                textAlign: 'center',
                                gap: 12,
                            }}
                        >
                            <div
                                style={{
                                    width: 64,
                                    height: 64,
                                    borderRadius: 16,
                                    background:
                                        'linear-gradient(to bottom right, rgba(88, 166, 255, 0.1), rgba(188, 140, 255, 0.1))',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    transition: 'transform 0.2s ease',
                                    transform: isDragging ? 'scale(1.1)' : 'scale(1)',
                                }}
                            >
                                <CloudUpload size={32} color="var(--vsc-blue)" />
                            </div>
                            <div>
                                <div
                                    style={{
                                        fontSize: 14,
                                        fontWeight: 500,
                                        color: 'var(--vsc-text)',
                                        marginBottom: 4,
                                    }}
                                >
                                    {t('Drop APK files here')}
                                </div>
                                <div style={{ fontSize: 12, color: 'var(--vsc-text-muted)' }}>
                                    {t('or click to browse (recommended)')}
                                </div>
                            </div>
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    fontSize: 10,
                                    color: 'var(--vsc-text-muted)',
                                }}
                            >
                                <Info size={10} />
                                <span>{t('Supports split APKs and multiple files')}</span>
                            </div>
                        </div>
                    </div>

                    {/* Install switches: checked flags are sent to adb install */}
                    <div style={{ marginTop: 12 }}>
                        <div
                            style={{
                                fontSize: 12,
                                fontWeight: 500,
                                color: 'var(--vsc-text-muted)',
                                marginBottom: 8,
                            }}
                        >
                            {t('Install options')}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 12px' }}>
                            {installFlagOptions.map((option) => (
                                <label
                                    key={option.flag}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        fontSize: 11,
                                        color: 'var(--vsc-text)',
                                        cursor: installing ? 'not-allowed' : 'pointer',
                                        opacity: installing ? 0.6 : 1,
                                    }}
                                >
                                    <input
                                        type="checkbox"
                                        checked={installFlags.includes(option.flag)}
                                        onChange={() => toggleInstallFlag(option.flag)}
                                        disabled={installing}
                                        style={{ accentColor: 'var(--vsc-blue)' }}
                                    />
                                    {option.label}
                                </label>
                            ))}
                        </div>
                    </div>

                    {/* Selected Files List */}
                    {statusMessage && (
                        <div
                            style={{
                                marginTop: 12,
                                padding: 10,
                                borderRadius: 10,
                                background:
                                    statusMessage.level === 'error'
                                        ? 'rgba(248, 81, 73, 0.12)'
                                        : statusMessage.level === 'warn'
                                          ? 'rgba(210, 153, 34, 0.12)'
                                          : 'rgba(88, 166, 255, 0.12)',
                                border: `1px solid ${
                                    statusMessage.level === 'error'
                                        ? 'rgba(248, 81, 73, 0.25)'
                                        : statusMessage.level === 'warn'
                                          ? 'rgba(210, 153, 34, 0.25)'
                                          : 'rgba(88, 166, 255, 0.25)'
                                }`,
                                color: 'var(--vsc-text)',
                                fontSize: 12,
                            }}
                        >
                            {statusMessage.message}
                        </div>
                    )}

                    {selectedApkPaths.length > 0 && (
                        <div style={{ marginTop: 12 }}>
                            <div
                                style={{
                                    fontSize: 12,
                                    fontWeight: 500,
                                    color: 'var(--vsc-text-muted)',
                                    marginBottom: 8,
                                }}
                            >
                                {t('Selected Files:')}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {selectedApkPaths.map((apkPath, index) => (
                                    <div
                                        key={index}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 8,
                                            padding: 8,
                                            background: 'rgba(48, 54, 61, 0.5)',
                                            borderRadius: 8,
                                        }}
                                    >
                                        <div
                                            style={{
                                                width: 32,
                                                height: 32,
                                                borderRadius: 8,
                                                background:
                                                    'linear-gradient(to bottom right, rgba(88, 166, 255, 0.2), rgba(188, 140, 255, 0.2))',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                flexShrink: 0,
                                            }}
                                        >
                                            <Smartphone size={14} color="var(--vsc-blue)" />
                                        </div>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div
                                                style={{
                                                    fontSize: 12,
                                                    fontWeight: 500,
                                                    color: 'var(--vsc-text)',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                    whiteSpace: 'nowrap',
                                                }}
                                            >
                                                {apkPath.split(/[/\\]/).pop()}
                                            </div>
                                            <div
                                                style={{
                                                    fontSize: 10,
                                                    color: 'var(--vsc-text-muted)',
                                                }}
                                            >
                                                {apkPath}
                                            </div>
                                        </div>
                                        <button
                                            style={{
                                                padding: 6,
                                                background: 'transparent',
                                                border: 'none',
                                                borderRadius: 4,
                                                color: 'var(--vsc-text-muted)',
                                                cursor: 'pointer',
                                                transition: 'all 0.15s ease',
                                            }}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                removeFile(index);
                                            }}
                                        >
                                            <X size={12} />
                                        </button>
                                    </div>
                                ))}
                            </div>

                            {/* Install Button */}
                            <button
                                style={{
                                    width: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: 8,
                                    padding: '10px 16px',
                                    marginTop: 12,
                                    background:
                                        'linear-gradient(to bottom right, var(--vsc-blue), var(--vsc-purple))',
                                    border: 'none',
                                    borderRadius: 8,
                                    color: 'white',
                                    fontSize: 14,
                                    fontWeight: 600,
                                    cursor: installing ? 'not-allowed' : 'pointer',
                                    transition: 'all 0.2s ease',
                                    boxShadow: '0 4px 12px rgba(88, 166, 255, 0.3)',
                                    opacity: installing ? 0.8 : 1,
                                }}
                                onClick={handleInstall}
                                disabled={installing}
                            >
                                {installing ? (
                                    <Loader2 size={14} className="icon-spin" />
                                ) : (
                                    <CloudUpload size={14} />
                                )}
                                <span>{installing ? t('Installing...') : t('Install APK(s)')}</span>
                            </button>
                        </div>
                    )}
                </div>

                {foldedTools.length > 0 && (
                    <>
                        {/* Divider */}
                        <div
                            style={{
                                height: 1,
                                background: 'var(--vsc-border)',
                                margin: '16px 0',
                            }}
                        />

                        {/* Tools that did not fit in the bottom bar */}
                        <div>
                            <div
                                style={{
                                    fontSize: 12,
                                    fontWeight: 500,
                                    color: 'var(--vsc-text-muted)',
                                    marginBottom: 8,
                                }}
                            >
                                {t('Additional Tools')}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {foldedTools.map((tool) => (
                                    <button
                                        key={tool.id}
                                        style={{
                                            width: '100%',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 12,
                                            padding: 12,
                                            background: 'transparent',
                                            border: 'none',
                                            borderRadius: 12,
                                            cursor: 'pointer',
                                            transition: 'all 0.15s ease',
                                            textAlign: 'left',
                                        }}
                                        className="setting-item"
                                        onClick={tool.onClick}
                                    >
                                        <div
                                            style={{
                                                width: 36,
                                                height: 36,
                                                borderRadius: 8,
                                                background: tool.gradient,
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                flexShrink: 0,
                                            }}
                                        >
                                            {tool.icon}
                                        </div>
                                        <div style={{ flex: 1 }}>
                                            <div
                                                style={{
                                                    fontSize: 14,
                                                    fontWeight: 500,
                                                    color: 'var(--vsc-text)',
                                                }}
                                            >
                                                {tool.label}
                                            </div>
                                            <div
                                                style={{
                                                    fontSize: 10,
                                                    color: 'var(--vsc-text-muted)',
                                                }}
                                            >
                                                {tool.description}
                                            </div>
                                        </div>
                                        <ChevronRight size={10} color="var(--vsc-text-muted)" />
                                    </button>
                                ))}
                            </div>
                        </div>
                    </>
                )}

                {/* Divider */}
                <div
                    style={{
                        height: 1,
                        background: 'var(--vsc-border)',
                        margin: '16px 0',
                    }}
                />

                {/* Quick Controls */}
                <div>
                    <div
                        style={{
                            fontSize: 12,
                            fontWeight: 500,
                            color: 'var(--vsc-text-muted)',
                            marginBottom: 8,
                        }}
                    >
                        {t('Quick Controls')}
                    </div>
                    <div className="settings-quick-actions">
                        <button
                            className="quick-action-btn"
                            onClick={() => vscode.postMessage({ command: 'volume-up' })}
                        >
                            <div className="quick-action-icon">
                                <Volume2 size={16} />
                            </div>
                            <span className="quick-action-label">{t('Vol Up')}</span>
                        </button>
                        <button
                            className="quick-action-btn"
                            onClick={() => vscode.postMessage({ command: 'volume-down' })}
                        >
                            <div className="quick-action-icon">
                                <Volume1 size={16} />
                            </div>
                            <span className="quick-action-label">{t('Vol Down')}</span>
                        </button>
                        <button
                            className="quick-action-btn"
                            onClick={() => vscode.postMessage({ command: 'open-camera' })}
                        >
                            <div className="quick-action-icon">
                                <Camera size={16} />
                            </div>
                            <span className="quick-action-label">{t('Camera')}</span>
                        </button>
                        <button
                            className="quick-action-btn"
                            onClick={() => vscode.postMessage({ command: 'lock-screen' })}
                        >
                            <div className="quick-action-icon">
                                <Lock size={16} />
                            </div>
                            <span className="quick-action-label">{t('Lock')}</span>
                        </button>
                        <button
                            className={`quick-action-btn ${screenOff ? 'active' : ''}`}
                            onClick={() => {
                                const newValue = !screenOff;
                                onScreenOffChange(newValue);
                                vscode.postMessage({
                                    command: 'screen-power-toggle',
                                    screenOff: newValue,
                                    displayId: activeDisplayId,
                                });
                            }}
                            title={t('Toggle device screen on/off while keeping mirror active')}
                        >
                            <div className="quick-action-icon">
                                <MonitorOff size={16} />
                            </div>
                            <span className="quick-action-label">
                                {t('Screen')}{' '}
                                <span style={{ color: 'var(--vsc-green)', fontWeight: 500 }}>
                                    {screenOff ? t('Off') : t('On')}
                                </span>
                            </span>
                        </button>
                        <button
                            className={`quick-action-btn ${showTouches ? 'active' : ''}`}
                            onClick={() => {
                                const newValue = !showTouches;
                                onShowTouchesChange(newValue);
                                vscode.postMessage({ command: 'show-touches', enabled: newValue });
                            }}
                            title={t('Show touch indicators on device screen')}
                        >
                            <div className="quick-action-icon">
                                <Hand size={16} />
                            </div>
                            <span className="quick-action-label">{t('Touches')}</span>
                        </button>
                        <button
                            className={`quick-action-btn ${stayAwake ? 'active' : ''}`}
                            onClick={() => {
                                const newValue = !stayAwake;
                                onStayAwakeChange(newValue);
                                vscode.postMessage({ command: 'stay-awake', enabled: newValue });
                            }}
                            title={t('Keep device awake while plugged in')}
                        >
                            <div className="quick-action-icon">
                                <Coffee size={16} />
                            </div>
                            <span className="quick-action-label">
                                {t('Awake')}{' '}
                                <span style={{ color: 'var(--vsc-green)', fontWeight: 500 }}>
                                    {stayAwake ? t('On') : t('Off')}
                                </span>
                            </span>
                        </button>
                        <button
                            className={`quick-action-btn ${darkMode ? 'active' : ''}`}
                            onClick={() => {
                                const newValue = !darkMode;
                                onDarkModeChange(newValue);
                                vscode.postMessage({ command: 'dark-mode', enabled: newValue });
                            }}
                            title={t('Toggle device dark/light mode')}
                        >
                            <div className="quick-action-icon">
                                {darkMode ? <Moon size={16} /> : <Sun size={16} />}
                            </div>
                            <span className="quick-action-label">
                                <span style={{ color: 'var(--vsc-green)', fontWeight: 500 }}>
                                    {darkMode ? t('Dark') : t('Light')}
                                </span>
                            </span>
                        </button>
                    </div>
                </div>

                {/* Divider */}
                <div
                    style={{
                        height: 1,
                        background: 'var(--vsc-border)',
                        margin: '16px 0',
                    }}
                />

                {/* Floating Clock */}
                <div>
                    <button
                        type="button"
                        className="setting-item"
                        aria-pressed={clockEnabled}
                        onClick={() => onClockEnabledChange(!clockEnabled)}
                    >
                        <span className="setting-info">
                            <Clock size={16} className="setting-icon" />
                            <span>
                                <span className="setting-label">{t('Floating Clock')}</span>
                                <span
                                    style={{
                                        display: 'block',
                                        fontSize: 10,
                                        color: 'var(--vsc-text-muted)',
                                    }}
                                >
                                    {t('Show a draggable clock over the mirror')}
                                </span>
                            </span>
                        </span>
                        <span
                            className={`toggle-switch${clockEnabled ? ' active' : ''}`}
                            aria-hidden="true"
                        >
                            <span className="toggle-knob" />
                        </span>
                    </button>

                    {clockEnabled && (
                        <div className="clock-options">
                            <label className="clock-option-row">
                                <span>{t('Show seconds')}</span>
                                <input
                                    type="checkbox"
                                    checked={clockShowSeconds}
                                    onChange={(event) =>
                                        onClockShowSecondsChange(event.target.checked)
                                    }
                                    style={{ accentColor: 'var(--vsc-blue)' }}
                                />
                            </label>
                            <label className="clock-option-row">
                                <span>{t('Show date')}</span>
                                <input
                                    type="checkbox"
                                    checked={clockShowDate}
                                    onChange={(event) =>
                                        onClockShowDateChange(event.target.checked)
                                    }
                                    style={{ accentColor: 'var(--vsc-blue)' }}
                                />
                            </label>
                            <label className="clock-slider-row">
                                <span className="clock-slider-label">
                                    <span>{t('Font size')}</span>
                                    <span>{t('{0}px', clockFontSize)}</span>
                                </span>
                                <input
                                    type="range"
                                    min={12}
                                    max={48}
                                    step={1}
                                    value={clockFontSize}
                                    onChange={(event) =>
                                        onClockFontSizeChange(Number(event.target.value))
                                    }
                                    style={{ accentColor: 'var(--vsc-blue)' }}
                                />
                            </label>
                            <label className="clock-slider-row">
                                <span className="clock-slider-label">
                                    <span>{t('Background opacity')}</span>
                                    <span>{t('{0}%', Math.round(clockOpacity * 100))}</span>
                                </span>
                                <input
                                    type="range"
                                    min={10}
                                    max={100}
                                    step={5}
                                    value={Math.round(clockOpacity * 100)}
                                    onChange={(event) =>
                                        onClockOpacityChange(Number(event.target.value) / 100)
                                    }
                                    style={{ accentColor: 'var(--vsc-blue)' }}
                                />
                            </label>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
