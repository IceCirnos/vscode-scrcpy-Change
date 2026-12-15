import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
    Check,
    ChevronDown,
    ChevronUp,
    Copy,
    Loader2,
    Search,
    ShieldCheck,
    Square,
    SquareTerminal,
    Terminal,
} from 'lucide-react';
// Imported by path, not through the barrel: the barrel drags Toolbar, VideoCanvas
// and the rest into this view's chunk and undoes the code split.
import { DeviceSelector } from '../components/DeviceSelector';
import { useVSCodeMessages } from '../hooks';
import type {
    CustomShellCommand,
    DeviceListItem,
    ExtensionMessage,
    ShellCommandResult,
} from '../types';
import { t } from '../i18n';
import '../styles/shellLogs.css';

interface ShellProgress {
    command: string;
    stdout: string;
    stderr: string;
}

function commandTexts(command: CustomShellCommand): string[] {
    const out: string[] = [];
    const push = (v: unknown) => {
        if (typeof v === 'string') out.push(v);
        else if (Array.isArray(v)) out.push(v.filter((x) => typeof x === 'string').join(' '));
    };
    const rec = command as unknown as Record<string, unknown>;
    push(rec.command);
    for (const key of Object.keys(rec)) {
        if (/^command\d+$/.test(key)) push(rec[key]);
    }
    return out;
}

function variableCount(command: CustomShellCommand): number {
    const names = new Set<string>();
    for (const text of commandTexts(command)) {
        for (const match of text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
            const name = match[1].trim();
            if (name) names.add(name);
        }
    }
    return names.size;
}

function commandStepCount(command: CustomShellCommand): number {
    const rec = command as unknown as Record<string, unknown>;
    let n = 0;
    if (rec.command) n++;
    for (const key of Object.keys(rec)) {
        if (/^command\d+$/.test(key) && rec[key]) n++;
    }
    return n || 1;
}

async function copyToClipboard(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            const ok = document.execCommand('copy');
            textarea.remove();
            return ok;
        } catch {
            return false;
        }
    }
}

export default function ShellLogsApp() {
    const [devices, setDevices] = useState<DeviceListItem[]>([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
    const [headerCollapsed, setHeaderCollapsed] = useState(false);
    const [wirelessIp, setWirelessIp] = useState('');
    const [wirelessBusy, setWirelessBusy] = useState(false);
    const [wirelessMessage, setWirelessMessage] = useState('');

    const [shellCommand, setShellCommand] = useState<string>('');
    const [shellResult, setShellResult] = useState<ShellCommandResult | null>(null);
    const [shellProgress, setShellProgress] = useState<ShellProgress | null>(null);
    const [shellExecuting, setShellExecuting] = useState(false);
    const [shellStopping, setShellStopping] = useState(false);
    // Feed the command text to `adb shell` via stdin instead of as an argv element.
    // This avoids cmd/PowerShell rewriting quotes and escape characters.
    const [interactiveShell, setInteractiveShell] = useState(false);
    const [historyIndex, setHistoryIndex] = useState(-1);
    const [customCommands, setCustomCommands] = useState<CustomShellCommand[]>([]);
    const [configError, setConfigError] = useState<string | undefined>(undefined);
    const [history, setHistory] = useState<string[]>([]);
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [commandSearch, setCommandSearch] = useState('');
    const [highlightedCommandId, setHighlightedCommandId] = useState<string | null>(null);
    const commandRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
    const bodyRef = useRef<HTMLDivElement>(null);
    const stickyRef = useRef<HTMLDivElement>(null);
    const [copyState, setCopyState] = useState<'idle' | 'live' | 'final' | 'error'>('idle');
    const copyTimerRef = useRef<number | null>(null);

    const handleMessage = useCallback((message: ExtensionMessage) => {
        switch (message.type) {
            case 'device-list':
                setDevices(message.devices);
                break;
            case 'device-selected':
                setSelectedDeviceId(message.deviceId);
                break;
            case 'wireless-connect-result':
                setWirelessBusy(false);
                setWirelessMessage(message.message);
                if (message.success && message.ip) {
                    setWirelessIp(message.ip);
                }
                break;

            case 'shell-custom-commands':
                setCustomCommands(message.commands);
                setConfigError(message.error);
                break;
            case 'shell-history':
                setHistory(message.history);
                break;
            case 'shell-suggestions':
                setSuggestions(message.suggestions);
                break;
            case 'shell-progress':
                if (message.append) {
                    setShellProgress((previous) => ({
                        command: message.command,
                        stdout: (previous?.stdout ?? '') + message.stdout,
                        stderr: (previous?.stderr ?? '') + message.stderr,
                    }));
                } else {
                    setShellProgress({
                        command: message.command,
                        stdout: message.stdout,
                        stderr: message.stderr,
                    });
                }
                break;
            case 'shell-output':
                setShellResult(message.result);
                setShellProgress(null);
                setShellExecuting(false);
                setShellStopping(false);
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

    // Initial fetches
    useEffect(() => {
        postMessage({ command: 'get-device-list' });
        postMessage({ command: 'shell-get-custom-commands' });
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
            setShellProgress(null);
            setShellStopping(false);
            setShellExecuting(true);
            postMessage({
                command: 'shell-execute',
                shellCommand: c,
                interactive: interactiveShell,
            });
        },
        [postMessage, shellCommand, interactiveShell]
    );

    const stopShell = useCallback(() => {
        if (!shellExecuting || shellStopping) {
            return;
        }
        setShellStopping(true);
        postMessage({ command: 'shell-stop-shell' });
    }, [postMessage, shellExecuting, shellStopping]);

    const canUseDevice = selectedDeviceId !== null;

    const groupedCommands = useMemo(() => {
        const byCategory = new Map<string, CustomShellCommand[]>();
        for (const command of customCommands) {
            const category = command.category || 'other';
            const list = byCategory.get(category) || [];
            list.push(command);
            byCategory.set(category, list);
        }
        return Array.from(byCategory.entries());
    }, [customCommands]);

    const commandSearchQuery = commandSearch.trim().toLowerCase();
    const matchedCommands = useMemo(() => {
        if (!commandSearchQuery) {
            return [] as CustomShellCommand[];
        }
        return customCommands.filter((command) => {
            const haystack =
                `${command.label} ${command.description} ${command.id} ${command.category}`.toLowerCase();
            return haystack.includes(commandSearchQuery);
        });
    }, [customCommands, commandSearchQuery]);
    const matchedCommandIds = useMemo(
        () => new Set(matchedCommands.map((command) => command.id)),
        [matchedCommands]
    );

    const scrollCommandIntoView = useCallback((id: string) => {
        const element = commandRefs.current.get(id);
        const body = bodyRef.current;
        if (!element || !body) {
            return;
        }
        const stickyHeight = stickyRef.current?.getBoundingClientRect().height ?? 0;
        const bodyRect = body.getBoundingClientRect();
        const elementRect = element.getBoundingClientRect();
        const targetTop = body.scrollTop + (elementRect.top - bodyRect.top) - stickyHeight - 12;
        body.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }, []);

    useEffect(() => {
        if (!commandSearchQuery || matchedCommands.length === 0) {
            setHighlightedCommandId(null);
            return;
        }
        setHighlightedCommandId(matchedCommands[0].id);
        scrollCommandIntoView(matchedCommands[0].id);
    }, [commandSearchQuery, matchedCommands, scrollCommandIntoView]);

    /** Enter in the search box walks the matches in order, wrapping at the end. */
    const handleSearchKeyDown = useCallback(
        (event: ReactKeyboardEvent<HTMLInputElement>) => {
            if (event.key !== 'Enter') {
                return;
            }
            event.preventDefault();
            if (matchedCommands.length === 0) {
                return;
            }
            const currentIndex = highlightedCommandId
                ? matchedCommands.findIndex((command) => command.id === highlightedCommandId)
                : -1;
            const next = matchedCommands[(currentIndex + 1) % matchedCommands.length];
            setHighlightedCommandId(next.id);
            scrollCommandIntoView(next.id);
        },
        [highlightedCommandId, matchedCommands, scrollCommandIntoView]
    );

    const formatCopyText = useCallback(
        (command: string, stdout: string, stderr: string, status: string, isError: boolean) => {
            const cleanStdout = stdout.replace(/\s+$/, '');
            const cleanStderr = stderr.replace(/\s+$/, '');
            // Normal success: copy stdout only. Errors/stderr: copy full context.
            if (!isError) {
                return cleanStdout;
            }
            const parts = [`$ ${command}`];
            if (status) {
                parts.push(status);
            }
            if (cleanStdout) {
                parts.push(`${t('stdout')}:\n${cleanStdout}`);
            }
            if (cleanStderr) {
                parts.push(`${t('stderr')}:\n${cleanStderr}`);
            }
            return parts.join('\n\n');
        },
        []
    );

    const copyOutput = useCallback(async (text: string, target: 'live' | 'final') => {
        const ok = await copyToClipboard(text);
        setCopyState(ok ? target : 'error');
        if (copyTimerRef.current !== null) {
            window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
            copyTimerRef.current = null;
            setCopyState('idle');
        }, 1600);
    }, []);

    useEffect(
        () => () => {
            if (copyTimerRef.current !== null) {
                window.clearTimeout(copyTimerRef.current);
            }
        },
        []
    );

    return (
        <div className="sl-root">
            <div className={`sl-topbar${headerCollapsed ? ' compact' : ''}`}>
                <div className="sl-title">
                    <div className="sl-title-badge">
                        <Terminal size={14} />
                    </div>
                    {!headerCollapsed && (
                        <div className="sl-title-text">
                            <div className="sl-title-primary">{t('ADB Shell')}</div>
                            <div className="sl-title-secondary">
                                {t('Run shell commands, take screenshots, record screen, and more')}
                            </div>
                        </div>
                    )}
                </div>

                <div className="sl-topbar-right">
                    <button
                        className="btn-icon focus-ring"
                        title={headerCollapsed ? t('Expand') : t('Collapse')}
                        aria-expanded={!headerCollapsed}
                        onClick={() => setHeaderCollapsed((value) => !value)}
                        type="button"
                    >
                        {headerCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                    </button>
                    <button
                        className="sl-btn sl-terminal-btn focus-ring"
                        onClick={() => postMessage({ command: 'shell-adb-root' })}
                        type="button"
                        title={t('Run adb root once on the selected device (restarts adbd)')}
                        disabled={!canUseDevice || shellExecuting}
                    >
                        <ShieldCheck size={14} />
                        {t('ADB root')}
                    </button>
                    <button
                        className="sl-btn sl-terminal-btn focus-ring"
                        onClick={() => postMessage({ command: 'shell-open-terminal' })}
                        type="button"
                        title={t('Open an interactive terminal bound to the selected device')}
                        disabled={!canUseDevice}
                    >
                        <SquareTerminal size={14} />
                        {t('Terminal')}
                    </button>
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

            <div ref={bodyRef} className="sl-body">
                <div ref={stickyRef} className="sl-sticky-top">
                    <section className="sl-card sl-console-card">
                        <div className="sl-card-header">
                            <div className="sl-card-title">{t('Shell')}</div>
                            <div className="sl-card-actions sl-config-actions">
                                <button
                                    className="sl-btn focus-ring"
                                    onClick={() => postMessage({ command: 'shell-add-custom' })}
                                    type="button"
                                    title={t('Add a custom command and open the JSONC file')}
                                >
                                    {t('+ New')}
                                </button>
                                <button
                                    className="sl-btn focus-ring"
                                    onClick={() =>
                                        postMessage({ command: 'shell-open-custom-config' })
                                    }
                                    type="button"
                                    title={t('Open the JSONC config file')}
                                >
                                    {t('Edit JSONC')}
                                </button>
                                <button
                                    className="sl-btn focus-ring"
                                    onClick={() => postMessage({ command: 'shell-import-custom' })}
                                    type="button"
                                    title={t('Import commands from a JSONC file')}
                                >
                                    {t('Import')}
                                </button>
                                <button
                                    className="sl-btn focus-ring"
                                    onClick={() => postMessage({ command: 'shell-export-custom' })}
                                    type="button"
                                    title={t('Export commands to a JSONC file')}
                                >
                                    {t('Export')}
                                </button>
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
                                disabled={!canUseDevice || shellExecuting}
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
                            {shellExecuting && (
                                <button
                                    className="sl-btn danger focus-ring"
                                    onClick={stopShell}
                                    type="button"
                                    title={t('Stop command')}
                                    disabled={shellStopping}
                                >
                                    <Square size={12} fill="currentColor" />
                                    {shellStopping ? t('Stopping…') : t('Stop')}
                                </button>
                            )}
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

                        <div className="sl-subtitle">{t('Shell output')}</div>
                        {shellExecuting && shellProgress ? (
                            <div className="sl-output live">
                                <div className="sl-output-meta">
                                    <span className="sl-mono sl-output-command">
                                        {shellProgress.command}
                                    </span>
                                    <div className="sl-output-meta-right">
                                        <span className="sl-muted">
                                            {shellStopping ? t('Stopping…') : t('Running…')}
                                        </span>
                                        <button
                                            className="sl-btn sl-copy-btn focus-ring"
                                            onClick={() =>
                                                void copyOutput(
                                                    formatCopyText(
                                                        shellProgress.command,
                                                        shellProgress.stdout,
                                                        shellProgress.stderr,
                                                        shellStopping
                                                            ? t('Stopping…')
                                                            : t('Running…'),
                                                        shellProgress.stderr.trim().length > 0
                                                    ),
                                                    'live'
                                                )
                                            }
                                            type="button"
                                            title={t('Copy stdout (errors include full output)')}
                                        >
                                            {copyState === 'live' ? (
                                                <Check size={12} />
                                            ) : (
                                                <Copy size={12} />
                                            )}
                                            {copyState === 'live'
                                                ? t('Copied')
                                                : copyState === 'error'
                                                  ? t('Copy failed')
                                                  : t('Copy output')}
                                        </button>
                                    </div>
                                </div>

                                <div
                                    className={`sl-output-grid${
                                        shellProgress.stderr.trim() ? '' : ' single'
                                    }`}
                                >
                                    <div>
                                        <div className="sl-output-label">{t('stdout')}</div>
                                        <pre className="sl-pre">
                                            {shellProgress.stdout || t('(empty)')}
                                        </pre>
                                    </div>
                                    {shellProgress.stderr.trim().length > 0 && (
                                        <div>
                                            <div className="sl-output-label">{t('stderr')}</div>
                                            <pre className="sl-pre error">
                                                {shellProgress.stderr}
                                            </pre>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : !shellResult ? (
                            <div className="sl-muted">
                                {shellExecuting
                                    ? t('Running…')
                                    : t('Run a command to see stdout/stderr here.')}
                            </div>
                        ) : (
                            <div className="sl-output">
                                <div className="sl-output-meta">
                                    <span className="sl-mono sl-output-command">
                                        {shellResult.command}
                                    </span>
                                    <div className="sl-output-meta-right">
                                        <span className="sl-muted">
                                            {shellResult.stopped && (
                                                <span className="sl-stopped-badge">
                                                    {t('Stopped')}
                                                </span>
                                            )}
                                            {t(
                                                'exit {0} • {1}ms',
                                                shellResult.exitCode,
                                                shellResult.duration
                                            )}
                                        </span>
                                        <button
                                            className="sl-btn sl-copy-btn focus-ring"
                                            onClick={() =>
                                                void copyOutput(
                                                    formatCopyText(
                                                        shellResult.command,
                                                        shellResult.stdout,
                                                        shellResult.stderr,
                                                        `${
                                                            shellResult.stopped
                                                                ? `${t('Stopped')} • `
                                                                : ''
                                                        }${t(
                                                            'exit {0} • {1}ms',
                                                            shellResult.exitCode,
                                                            shellResult.duration
                                                        )}`,
                                                        shellResult.stderr.trim().length > 0 ||
                                                            shellResult.exitCode !== 0 ||
                                                            shellResult.stopped === true
                                                    ),
                                                    'final'
                                                )
                                            }
                                            type="button"
                                            title={t('Copy stdout (errors include full output)')}
                                        >
                                            {copyState === 'final' ? (
                                                <Check size={12} />
                                            ) : (
                                                <Copy size={12} />
                                            )}
                                            {copyState === 'final'
                                                ? t('Copied')
                                                : copyState === 'error'
                                                  ? t('Copy failed')
                                                  : t('Copy output')}
                                        </button>
                                    </div>
                                </div>

                                <div
                                    className={`sl-output-grid${
                                        shellResult.stderr.trim() ? '' : ' single'
                                    }`}
                                >
                                    <div>
                                        <div className="sl-output-label">{t('stdout')}</div>
                                        <pre className="sl-pre">
                                            {shellResult.stdout || t('(empty)')}
                                        </pre>
                                    </div>
                                    {shellResult.stderr.trim().length > 0 && (
                                        <div>
                                            <div className="sl-output-label">{t('stderr')}</div>
                                            <pre className="sl-pre error">{shellResult.stderr}</pre>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </section>

                    <div className={`sl-command-search${commandSearchQuery ? ' has-query' : ''}`}>
                        <div className="sl-command-search-input-wrap">
                            <Search size={14} className="sl-command-search-icon" />
                            <input
                                className="sl-input sl-command-search-input focus-ring"
                                placeholder={t('Search custom commands...')}
                                value={commandSearch}
                                onChange={(e) => setCommandSearch(e.target.value)}
                                onKeyDown={handleSearchKeyDown}
                                type="search"
                                aria-label={t('Search custom commands...')}
                                title={t('Press Enter to cycle through matches')}
                            />
                        </div>
                        {commandSearchQuery && (
                            <span className="sl-command-search-count">
                                {matchedCommands.length > 0
                                    ? t('Found {0} matches', matchedCommands.length)
                                    : t('No matching commands.')}
                            </span>
                        )}
                    </div>
                </div>

                <section className="sl-card sl-content-card">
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

                    <div className="sl-subtitle">
                        {t('Custom commands')} ({customCommands.length})
                    </div>
                    {configError && <div className="sl-alert">{configError}</div>}
                    <div className="sl-quick">
                        {groupedCommands.length === 0 ? (
                            <div className="sl-muted">{t('No custom commands yet.')}</div>
                        ) : (
                            groupedCommands.map(([cat, cmds]) => (
                                <div key={cat} className="sl-quick-group">
                                    <div className="sl-quick-cat">{t(cat)}</div>
                                    <div className="sl-quick-list">
                                        {cmds.map((command) => {
                                            const count = variableCount(command);
                                            const steps = commandStepCount(command);
                                            const isMatch = matchedCommandIds.has(command.id);
                                            const isLocated = highlightedCommandId === command.id;
                                            return (
                                                <button
                                                    key={command.id}
                                                    ref={(el) => {
                                                        if (el) {
                                                            commandRefs.current.set(command.id, el);
                                                        } else {
                                                            commandRefs.current.delete(command.id);
                                                        }
                                                    }}
                                                    className={`sl-quick-btn focus-ring${
                                                        isMatch ? ' match' : ''
                                                    }${isLocated ? ' located' : ''}`}
                                                    onClick={() =>
                                                        postMessage({
                                                            command: 'shell-run-custom',
                                                            id: command.id,
                                                        })
                                                    }
                                                    type="button"
                                                    title={command.description}
                                                    disabled={!canUseDevice || shellExecuting}
                                                >
                                                    <span className="sl-quick-label">
                                                        {command.label}
                                                        {steps > 1 && (
                                                            <span className="sl-var-badge">
                                                                {steps} {t('steps')}
                                                            </span>
                                                        )}
                                                        {count > 0 && (
                                                            <span className="sl-var-badge">
                                                                {count} {t('var')}
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="sl-quick-desc">
                                                        {command.description || command.id}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
}
