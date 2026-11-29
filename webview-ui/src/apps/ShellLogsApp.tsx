import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Terminal } from 'lucide-react';
// Imported by path, not through the barrel: the barrel drags Toolbar, VideoCanvas
// and the rest into this view's chunk and undoes the code split.
import { DeviceSelector } from '../components/DeviceSelector';
import { useVSCodeMessages } from '../hooks';
import type { DeviceListItem, ExtensionMessage, QuickCommand, ShellCommandResult } from '../types';
import { t } from '../i18n';
import '../styles/shellLogs.css';

export default function ShellLogsApp() {
    const [devices, setDevices] = useState<DeviceListItem[]>([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

    const [shellCommand, setShellCommand] = useState<string>('');
    const [shellResult, setShellResult] = useState<ShellCommandResult | null>(null);
    const [shellExecuting, setShellExecuting] = useState(false);
    // Feed the command text to `adb shell` via stdin instead of as an argv element.
    // This avoids cmd/PowerShell rewriting quotes and escape characters.
    const [interactiveShell, setInteractiveShell] = useState(false);
    const [historyIndex, setHistoryIndex] = useState(-1);
    const [quickCommands, setQuickCommands] = useState<QuickCommand[]>([]);
    const [history, setHistory] = useState<string[]>([]);
    const [suggestions, setSuggestions] = useState<string[]>([]);

    const handleMessage = useCallback((message: ExtensionMessage) => {
        switch (message.type) {
            case 'device-list':
                setDevices(message.devices);
                break;
            case 'device-selected':
                setSelectedDeviceId(message.deviceId);
                break;

            case 'shell-quick-commands':
                setQuickCommands(message.commands);
                break;
            case 'shell-history':
                setHistory(message.history);
                break;
            case 'shell-suggestions':
                setSuggestions(message.suggestions);
                break;
            case 'shell-output':
                setShellResult(message.result);
                setShellExecuting(false);
                break;
            default:
                break;
        }
    }, []);

    const { postMessage } = useVSCodeMessages(handleMessage);

    const handleSelectDeviceFromPicker = useCallback(
        (id: string) => postMessage({ command: 'select-device', deviceId: id }),
        [postMessage]
    );

    const handleRefreshDeviceList = useCallback(
        () => postMessage({ command: 'get-device-list' }),
        [postMessage]
    );

    // Initial fetches
    useEffect(() => {
        postMessage({ command: 'get-device-list' });
        postMessage({ command: 'shell-get-quick-commands' });
        postMessage({ command: 'shell-get-history' });
    }, [postMessage]);

    // Suggestions debounce
    useEffect(() => {
        const q = shellCommand.trim();
        if (!q) {
            setSuggestions([]);
            return;
        }
        const timeout = window.setTimeout(() => {
            postMessage({ command: 'shell-get-suggestions', partial: q });
        }, 150);
        return () => window.clearTimeout(timeout);
    }, [postMessage, shellCommand]);

    const runShell = useCallback(
        (cmd?: string) => {
            const c = (cmd ?? shellCommand).trim();
            if (!c) return;
            setShellResult(null);
            setShellExecuting(true);
            postMessage({
                command: 'shell-execute',
                shellCommand: c,
                interactive: interactiveShell,
            });
        },
        [postMessage, shellCommand, interactiveShell]
    );

    const canUseDevice = selectedDeviceId !== null;

    const groupedQuickCommands = useMemo(() => {
        const byCategory = new Map<string, QuickCommand[]>();
        for (const qc of quickCommands) {
            const list = byCategory.get(qc.category) || [];
            list.push(qc);
            byCategory.set(qc.category, list);
        }
        return Array.from(byCategory.entries());
    }, [quickCommands]);

    return (
        <div className="sl-root">
            <div className="sl-topbar">
                <div className="sl-title">
                    <div className="sl-title-badge">
                        <Terminal size={14} />
                    </div>
                    <div className="sl-title-text">
                        <div className="sl-title-primary">{t('ADB Shell')}</div>
                        <div className="sl-title-secondary">
                            {t('Run shell commands, take screenshots, record screen, and more')}
                        </div>
                    </div>
                </div>

                <div className="sl-topbar-right">
                    <DeviceSelector
                        devices={devices}
                        selectedDeviceId={selectedDeviceId}
                        dropdownPlacement="down"
                        onSelectDevice={handleSelectDeviceFromPicker}
                        onRefresh={handleRefreshDeviceList}
                    />
                </div>
            </div>

            <div className="sl-body">
                <section className="sl-card sl-shell-card">
                    <div className="sl-card-header">
                        <div className="sl-card-title">{t('Shell')}</div>
                        <div className="sl-card-actions">
                            <button
                                className="sl-btn focus-ring"
                                onClick={() => postMessage({ command: 'shell-clear-history' })}
                                type="button"
                                title={t('Clear history')}
                            >
                                {t('Clear history')}
                            </button>
                        </div>
                    </div>

                    <label
                        className="sl-shell-mode focus-ring"
                        title={t('Run after entering adb shell (avoids host escaping issues)')}
                    >
                        <input
                            type="checkbox"
                            checked={interactiveShell}
                            onChange={(e) => setInteractiveShell(e.target.checked)}
                            disabled={!canUseDevice || shellExecuting}
                        />
                        <span>{t('Run inside adb shell')}</span>
                    </label>

                    <div className="sl-shell-row">
                        <input
                            className="sl-input focus-ring"
                            placeholder={
                                canUseDevice
                                    ? t('e.g. getprop ro.product.model (Enter to run)')
                                    : t('Select a device to run shell commands')
                            }
                            value={shellCommand}
                            onChange={(e) => {
                                setShellCommand(e.target.value);
                                setHistoryIndex(-1);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    runShell();
                                    setHistoryIndex(-1);
                                    return;
                                }

                                if (e.key === 'ArrowUp') {
                                    if (history.length === 0) return;
                                    e.preventDefault();
                                    const nextIndex = Math.min(
                                        historyIndex + 1,
                                        history.length - 1
                                    );
                                    setHistoryIndex(nextIndex);
                                    setShellCommand(history[nextIndex] ?? '');
                                    return;
                                }

                                if (e.key === 'ArrowDown') {
                                    if (history.length === 0) return;
                                    e.preventDefault();
                                    if (historyIndex <= 0) {
                                        setHistoryIndex(-1);
                                        setShellCommand('');
                                        return;
                                    }
                                    const nextIndex = historyIndex - 1;
                                    setHistoryIndex(nextIndex);
                                    setShellCommand(history[nextIndex] ?? '');
                                    return;
                                }
                            }}
                            disabled={!canUseDevice}
                        />
                        <button
                            className="sl-btn primary focus-ring"
                            onClick={() => runShell()}
                            type="button"
                            title={canUseDevice ? t('Run') : t('Select a device first')}
                            disabled={!canUseDevice || !shellCommand.trim() || shellExecuting}
                        >
                            {shellExecuting ? (
                                <>
                                    <Loader2 size={14} className="icon-spin" />
                                    {t('Running')}
                                </>
                            ) : (
                                t('Run')
                            )}
                        </button>
                    </div>

                    {suggestions.length > 0 && (
                        <div className="sl-suggestions">
                            {suggestions.map((s) => (
                                <button
                                    key={s}
                                    className="sl-suggestion focus-ring"
                                    onClick={() => {
                                        setShellCommand(s);
                                        setHistoryIndex(-1);
                                    }}
                                    type="button"
                                    title={s}
                                    disabled={!canUseDevice}
                                >
                                    {s}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Output stays directly below the input so results are read in place. */}
                    <div className="sl-subtitle">{t('Shell output')}</div>
                    {!shellResult ? (
                        <div className="sl-muted">
                            {shellExecuting
                                ? t('Running…')
                                : t('Run a command to see stdout/stderr here.')}
                        </div>
                    ) : (
                        <div className="sl-output">
                            <div className="sl-output-meta">
                                <span className="sl-mono">{shellResult.command}</span>
                                <span className="sl-muted">
                                    {t(
                                        'exit {0} • {1}ms',
                                        shellResult.exitCode,
                                        shellResult.duration
                                    )}
                                </span>
                            </div>

                            <div className="sl-output-grid">
                                <div>
                                    <div className="sl-output-label">{t('stdout')}</div>
                                    <pre className="sl-pre">
                                        {shellResult.stdout || t('(empty)')}
                                    </pre>
                                </div>
                                <div>
                                    <div className="sl-output-label">{t('stderr')}</div>
                                    <pre className="sl-pre error">
                                        {shellResult.stderr || t('(empty)')}
                                    </pre>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="sl-subtitle">{t('History')}</div>
                    <div className="sl-history">
                        {history.length === 0 ? (
                            <div className="sl-muted">{t('No history yet.')}</div>
                        ) : (
                            history.slice(0, 12).map((h) => (
                                <button
                                    key={h}
                                    className="sl-history-item focus-ring"
                                    onClick={() => {
                                        setShellCommand(h);
                                        setHistoryIndex(-1);
                                    }}
                                    type="button"
                                    title={h}
                                    disabled={!canUseDevice}
                                >
                                    {h}
                                </button>
                            ))
                        )}
                    </div>

                    {/* Quick commands are the last section, always at the bottom. */}
                    <div className="sl-subtitle">{t('Quick commands')}</div>
                    <div className="sl-quick">
                        {groupedQuickCommands.map(([cat, cmds]) => (
                            <div key={cat} className="sl-quick-group">
                                <div className="sl-quick-cat">{t(cat)}</div>
                                <div className="sl-quick-list">
                                    {cmds.map((qc) => (
                                        <button
                                            key={qc.id}
                                            className="sl-quick-btn focus-ring"
                                            onClick={() => runShell(qc.command)}
                                            type="button"
                                            title={qc.description}
                                            disabled={!canUseDevice || shellExecuting}
                                        >
                                            <span className="sl-quick-label">{qc.label}</span>
                                            <span className="sl-quick-desc">{qc.description}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            </div>
        </div>
    );
}
