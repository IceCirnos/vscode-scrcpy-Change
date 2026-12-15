import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
// Imported by path, not through the barrel: the barrel drags Toolbar, VideoCanvas
// and the rest into this view's chunk and undoes the code split.
import { DeviceSelector } from '../components/DeviceSelector';
import { useVSCodeMessages } from '../hooks';
import type {
    AppProcess,
    DeviceListItem,
    ExtensionMessage,
    LogcatEntry,
    LogcatLevel,
} from '../types';
import { t } from '../i18n';
import { EnhancedLogsPanel } from '../components/logs/EnhancedLogsPanel';
import { LogcatErrorBoundary } from '../components/logs/LogcatErrorBoundary';
import '../styles/logs.css';
import '../styles/logcat.css';

/** One React update per interval keeps a chatty stream from thrashing the view. */
const UI_FLUSH_MS = 250;
const MAX_PENDING_LOGS = 2000;
/** Larger than the old 2000 window so a filter has room to retain its matches. */
const MAX_VISIBLE_LOGS = 5000;

interface LogStats {
    total: number;
    errors: number;
    warnings: number;
    levels: Record<LogcatLevel, number>;
}

function emptyLogStats(): LogStats {
    return {
        total: 0,
        errors: 0,
        warnings: 0,
        levels: { V: 0, D: 0, I: 0, W: 0, E: 0, F: 0 },
    };
}

export default function LogcatApp() {
    const [devices, setDevices] = useState<DeviceListItem[]>([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
    const [headerCollapsed, setHeaderCollapsed] = useState(false);

    const [logcatRunning, setLogcatRunning] = useState(false);
    const [logcatError, setLogcatError] = useState<string | undefined>(undefined);
    const [logEntries, setLogEntries] = useState<LogcatEntry[]>([]);
    const [selectedApp, setSelectedApp] = useState<string | null>(null);
    const [packages, setPackages] = useState<string[]>([]);
    const [apps, setApps] = useState<AppProcess[]>([]);
    const [manuallyStopped, setManuallyStopped] = useState(false);
    const [stats, setStats] = useState<LogStats>(emptyLogStats);
    const [wirelessIp, setWirelessIp] = useState('');
    const [wirelessBusy, setWirelessBusy] = useState(false);
    const [wirelessMessage, setWirelessMessage] = useState('');

    // Extension batches arrive every 100ms. Coalesce the rows once per UI tick,
    // but count every entry on arrival: counters must not depend on either the
    // rolling UI pool or the capped pending buffer.
    const pendingLogsRef = useRef<LogcatEntry[]>([]);
    const statsRef = useRef<LogStats>(emptyLogStats());
    const resetLogData = useCallback(() => {
        pendingLogsRef.current = [];
        statsRef.current = emptyLogStats();
        setLogEntries([]);
        setStats(emptyLogStats());
    }, []);
    const flushPendingLogs = useCallback(() => {
        const pending = pendingLogsRef.current;
        if (pending.length === 0) {
            return;
        }
        pendingLogsRef.current = [];

        setStats({ ...statsRef.current, levels: { ...statsRef.current.levels } });
        setLogEntries((previous) => {
            const next = previous.concat(pending);
            return next.length > MAX_VISIBLE_LOGS
                ? next.slice(next.length - MAX_VISIBLE_LOGS)
                : next;
        });
    }, []);

    const handleMessage = useCallback(
        (message: ExtensionMessage) => {
            switch (message.type) {
                case 'device-list':
                    setDevices(message.devices);
                    break;
                case 'device-selected':
                    setSelectedDeviceId(message.deviceId);
                    setManuallyStopped(false);
                    break;
                case 'wireless-connect-result':
                    setWirelessBusy(false);
                    setWirelessMessage(message.message);
                    if (message.success && message.ip) {
                        setWirelessIp(message.ip);
                    }
                    break;

                case 'logcat-batch': {
                    const incoming = message.entries;
                    if (incoming.length === 0) {
                        break;
                    }

                    const stats = statsRef.current;
                    stats.total += incoming.length;
                    for (const entry of incoming) {
                        stats.levels[entry.level] = (stats.levels[entry.level] ?? 0) + 1;
                        if (entry.level === 'E' || entry.level === 'F') stats.errors++;
                        else if (entry.level === 'W') stats.warnings++;
                    }

                    const pending = pendingLogsRef.current.concat(incoming);
                    pendingLogsRef.current =
                        pending.length > MAX_PENDING_LOGS
                            ? pending.slice(pending.length - MAX_PENDING_LOGS)
                            : pending;
                    break;
                }
                case 'logcat-error':
                    setLogcatError(message.error);
                    break;
                case 'logcat-started':
                    setLogcatRunning(true);
                    setLogcatError(undefined);
                    setManuallyStopped(false);
                    break;
                case 'logcat-stopped':
                    setLogcatRunning(false);
                    flushPendingLogs();
                    break;
                case 'logcat-cleared':
                    resetLogData();
                    break;
                case 'logcat-apps':
                    setApps(message.apps);
                    break;
                case 'logcat-packages':
                    setPackages(message.packages);
                    break;
                default:
                    break;
            }
        },
        [flushPendingLogs, resetLogData]
    );

    const { postMessage } = useVSCodeMessages(handleMessage);

    const handleSelectDeviceFromPicker = useCallback(
        (id: string) => postMessage({ command: 'select-device', deviceId: id }),
        [postMessage]
    );

    const handleRefreshDeviceList = useCallback(
        () => postMessage({ command: 'get-device-list' }),
        [postMessage]
    );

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

    const handleStartStreaming = useCallback(
        (packageName?: string) => {
            setLogcatError(undefined);
            postMessage({
                command: 'logcat-start',
                packageName,
                logLevel: 'V',
                // Android Studio's default buffer set. Without `system`, logs from
                // system apps/services (ActivityManager, PackageManager, ...) never
                // reach the view even though they are readable.
                buffers: ['main', 'system', 'crash'],
                clear: true,
            });
        },
        [postMessage]
    );

    const handleStopStreaming = useCallback(() => {
        setManuallyStopped(true);
        postMessage({ command: 'logcat-stop' });
    }, [postMessage]);

    const handleClearLogs = useCallback(() => {
        resetLogData();
        postMessage({ command: 'logcat-clear' });
    }, [postMessage, resetLogData]);

    const handleRefreshApps = useCallback(() => {
        postMessage({ command: 'logcat-get-packages' });
        postMessage({ command: 'logcat-get-apps' });
    }, [postMessage]);

    // Initial fetches
    useEffect(() => {
        postMessage({ command: 'get-device-list' });
        postMessage({ command: 'ready' });
    }, [postMessage]);

    // Render at a fixed cadence instead of once per 100ms extension batch. With
    // ~10MB/min the old rate kept React and the virtual list permanently busy.
    useEffect(() => {
        const timer = window.setInterval(flushPendingLogs, UI_FLUSH_MS);
        return () => window.clearInterval(timer);
    }, [flushPendingLogs]);

    // Auto-start logcat when device is selected (but not if manually stopped)
    useEffect(() => {
        if (selectedDeviceId && !logcatRunning && !manuallyStopped) {
            handleStartStreaming();
        }
    }, [selectedDeviceId, logcatRunning, manuallyStopped, handleStartStreaming]);

    return (
        <div className="logcat-root">
            <div className={`logcat-header${headerCollapsed ? ' compact' : ''}`}>
                <div className="logcat-title-section">
                    <div className="logcat-icon-badge">
                        <Activity size={18} />
                    </div>
                    {!headerCollapsed && (
                        <div className="logcat-title-content">
                            <h1 className="logcat-title">{t('ADB Logcat')}</h1>
                            <p className="logcat-subtitle">
                                {t('Real-time Android device logs with filtering and search')}
                            </p>
                        </div>
                    )}
                </div>

                <div className="logcat-header-actions">
                    <button
                        className="btn-icon focus-ring"
                        title={headerCollapsed ? t('Expand') : t('Collapse')}
                        aria-expanded={!headerCollapsed}
                        onClick={() => setHeaderCollapsed((value) => !value)}
                        type="button"
                    >
                        {headerCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                    </button>
                    {logcatRunning && (
                        <div className="logcat-stats">
                            {stats.errors > 0 && (
                                <div className="logcat-stat logcat-stat-error">
                                    <AlertTriangle size={14} />
                                    <span>{stats.errors}</span>
                                </div>
                            )}
                            {stats.warnings > 0 && (
                                <div className="logcat-stat logcat-stat-warning">
                                    <AlertTriangle size={14} />
                                    <span>{stats.warnings}</span>
                                </div>
                            )}
                        </div>
                    )}

                    <DeviceSelector
                        devices={devices}
                        selectedDeviceId={selectedDeviceId}
                        dropdownPlacement="down"
                        onSelectDevice={handleSelectDeviceFromPicker}
                        onRefresh={handleRefreshDeviceList}
                        wirelessIp={wirelessIp}
                        onWirelessIpChange={setWirelessIp}
                        onConnectWireless={handleConnectWireless}
                        wirelessBusy={wirelessBusy}
                        wirelessMessage={wirelessMessage}
                    />
                </div>
            </div>

            <div className="logcat-body">
                {logcatError && (
                    <div className="logcat-error-banner">
                        <AlertTriangle size={16} />
                        <span>{logcatError}</span>
                    </div>
                )}

                <LogcatErrorBoundary>
                    <EnhancedLogsPanel
                        logs={logEntries}
                        totalCount={stats.total}
                        levelCounts={stats.levels}
                        apps={apps}
                        packages={packages}
                        isStreaming={logcatRunning}
                        selectedApp={selectedApp}
                        onAppSelect={setSelectedApp}
                        onStartStreaming={handleStartStreaming}
                        onStopStreaming={handleStopStreaming}
                        onClearLogs={handleClearLogs}
                        onRefreshApps={handleRefreshApps}
                    />
                </LogcatErrorBoundary>
            </div>
        </div>
    );
}
