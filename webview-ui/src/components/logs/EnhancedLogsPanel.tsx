import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowDown,
    ChevronDown,
    Code,
    FileText,
    Info,
    Package,
    Pause,
    Play,
    Search,
    TextAlignJustify,
    Trash2,
    WrapText,
    X,
} from 'lucide-react';
import type { AppProcess, LogcatEntry, LogcatLevel } from '../../types';
import {
    useFilteredLogBuffer,
    useVirtualList,
    ALL_LOG_LEVELS,
    type LogcatFilterState,
} from '../../hooks';
import { t } from '../../i18n';
import { EnhancedLogEntryRow } from './EnhancedLogEntryRow';

type LogFilters = LogcatFilterState;

const LOG_LEVEL_INFO: Record<LogcatLevel, { label: string; color: string; priority: number }> = {
    V: { label: t('Verbose'), color: '#8b949e', priority: 0 },
    D: { label: t('Debug'), color: '#58a6ff', priority: 1 },
    I: { label: t('Info'), color: '#3fb950', priority: 2 },
    W: { label: t('Warn'), color: '#d29922', priority: 3 },
    E: { label: t('Error'), color: '#f85149', priority: 4 },
    F: { label: t('Fatal'), color: '#ff6b6b', priority: 5 },
};

const DEFAULT_LEVELS: LogcatLevel[] = ALL_LOG_LEVELS; // Android Studio starts at Verbose

/** Keystrokes must not re-filter 2000 entries and rebuild every row's highlight. */
const SEARCH_DEBOUNCE_MS = 120;

/** Rough height of one row; the virtual list corrects it once a row is measured. */
const ESTIMATED_ROW_HEIGHT = 56;

export interface EnhancedLogsPanelProps {
    logs: LogcatEntry[];
    /** Entries received since the last clear, independent of the rolling UI pool. */
    totalCount: number;
    /** Per-level totals, counted on arrival rather than derived from `logs`. */
    levelCounts: Record<LogcatLevel, number>;
    apps: AppProcess[];
    packages: string[];
    isStreaming: boolean;
    selectedApp: string | null;
    onAppSelect: (packageName: string | null) => void;
    onStartStreaming: (packageName?: string) => void;
    onStopStreaming: () => void;
    onClearLogs: () => void;
    onRefreshApps: () => void;
}

export function EnhancedLogsPanel({
    logs,
    totalCount,
    levelCounts,
    apps,
    packages,
    isStreaming,
    selectedApp,
    onAppSelect,
    onStartStreaming,
    onStopStreaming,
    onClearLogs,
    onRefreshApps,
}: EnhancedLogsPanelProps) {
    // Filter state
    const [filters, setFilters] = useState<LogFilters>({
        levels: new Set(DEFAULT_LEVELS),
        searchQuery: '',
        useRegex: false,
        caseSensitive: false,
    });

    // What the search box shows. Committed into `filters.searchQuery` on a debounce.
    const [searchInput, setSearchInput] = useState('');

    // UI state
    const [showAppDropdown, setShowAppDropdown] = useState(false);
    const [appSearchQuery, setAppSearchQuery] = useState('');
    const [autoScroll, setAutoScroll] = useState(true);
    const [showRaw, setShowRaw] = useState(false);
    const [softWrap, setSoftWrap] = useState(true);
    const [compact, setCompact] = useState(true);
    const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });

    // Refs
    const appSelectorRef = useRef<HTMLDivElement>(null);
    const appSelectorBtnRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (searchInput === filters.searchQuery) {
            return;
        }
        const timeoutId = window.setTimeout(() => {
            setFilters((prev) => ({ ...prev, searchQuery: searchInput }));
        }, SEARCH_DEBOUNCE_MS);
        return () => window.clearTimeout(timeoutId);
    }, [searchInput, filters.searchQuery]);

    // Update dropdown position when opened
    const updateDropdownPosition = useCallback(() => {
        if (appSelectorBtnRef.current) {
            const rect = appSelectorBtnRef.current.getBoundingClientRect();
            setDropdownPosition({
                top: rect.bottom + 6,
                left: rect.left,
            });
        }
    }, []);

    // Close dropdown when clicking outside
    useEffect(() => {
        if (!showAppDropdown) return;

        updateDropdownPosition();

        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            const dropdownEl = document.querySelector('.enhanced-logs-app-selector-dropdown');
            const isInsideButton = appSelectorRef.current?.contains(target);
            const isInsideDropdown = dropdownEl?.contains(target);

            if (!isInsideButton && !isInsideDropdown) {
                setShowAppDropdown(false);
                setAppSearchQuery('');
            }
        };

        // Small delay to avoid immediate close on open click
        const timeoutId = setTimeout(() => {
            document.addEventListener('mousedown', handleClickOutside);
        }, 10);

        return () => {
            clearTimeout(timeoutId);
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [showAppDropdown, updateDropdownPosition]);

    // Filtered hits live in their own capped buffer. A high-volume stream can no
    // longer push the user's matches out of the view just because they are old.
    const {
        visibleLogs: filteredLogs,
        matchCount,
        isActive: isFilterActive,
    } = useFilteredLogBuffer(logs, filters, selectedApp);

    // Reading a search result should not be yanked away by new rows arriving.
    // The user can re-enable auto-scroll from the status bar when done.
    useEffect(() => {
        if (filters.searchQuery.trim()) {
            setAutoScroll(false);
        }
    }, [filters.searchQuery]);

    // One object shared by every row, so `memo` on the row actually holds.
    const highlight = useMemo(
        () => ({
            query: filters.searchQuery,
            useRegex: filters.useRegex,
            caseSensitive: filters.caseSensitive,
        }),
        [filters.searchQuery, filters.useRegex, filters.caseSensitive]
    );

    const getRowKey = useCallback((index: number) => filteredLogs[index].id, [filteredLogs]);

    const {
        scrollRef,
        window: virtualWindow,
        measureRef,
        handleScroll: onVirtualScroll,
        scrollToBottom,
    } = useVirtualList({
        count: filteredLogs.length,
        getKey: getRowKey,
        estimateHeight: ESTIMATED_ROW_HEIGHT,
    });

    const lastVisibleId = filteredLogs.length > 0 ? filteredLogs[filteredLogs.length - 1].id : '';

    // Only user input may turn following on or off. Programmatic pins and row
    // remeasurement also fire scroll events; deriving the state from those made
    // auto-scroll switch itself off mid-stream.
    const userScrolledRef = useRef(false);
    const noteUserScroll = useCallback(() => {
        userScrolledRef.current = true;
    }, []);

    const handleScroll = useCallback(() => {
        // Android Studio: scrolling up stops following the tail; reaching the
        // bottom resumes it. The status-bar button toggles it explicitly.
        const element = scrollRef.current;
        if (element && userScrolledRef.current) {
            userScrolledRef.current = false;
            const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
            setAutoScroll(distance <= 8);
        }
        onVirtualScroll();
    }, [onVirtualScroll, scrollRef]);

    // Re-pin when the tail changes, auto-scroll is toggled, or row layout changes
    // (the Raw switch, soft wrap, compact). Doing it on every render created a
    // scroll/measure feedback loop: scrollToBottom fired a scroll event, the
    // viewport update re-rendered, and the effect scrolled again while
    // ResizeObserver was still measuring.
    useLayoutEffect(() => {
        if (!autoScroll) {
            return;
        }
        const frame = requestAnimationFrame(scrollToBottom);
        return () => cancelAnimationFrame(frame);
    }, [autoScroll, lastVisibleId, showRaw, softWrap, compact, scrollToBottom]);

    const toggleLevel = useCallback((level: LogcatLevel) => {
        setFilters((prev) => {
            const levels = new Set(prev.levels);
            if (levels.has(level)) levels.delete(level);
            else levels.add(level);
            return { ...prev, levels };
        });
    }, []);

    const setErrorsOnly = useCallback(() => {
        setFilters((prev) => ({ ...prev, levels: new Set<LogcatLevel>(['E', 'F']) }));
    }, []);

    const setWarningsAndAbove = useCallback(() => {
        setFilters((prev) => ({ ...prev, levels: new Set<LogcatLevel>(['W', 'E', 'F']) }));
    }, []);

    const clearFilters = useCallback(() => {
        setSearchInput('');
        setFilters({
            levels: new Set(DEFAULT_LEVELS),
            searchQuery: '',
            useRegex: false,
            caseSensitive: false,
        });
    }, []);

    // Android Studio lists running processes, not just installed third-party
    // packages; system processes (system_server, com.android.systemui, ...) are
    // selectable too so their logs can be filtered.
    const availableApps = useMemo(() => {
        const names = new Set(packages);
        for (const app of apps) names.add(app.packageName);
        return Array.from(names).sort((a, b) => a.localeCompare(b));
    }, [packages, apps]);

    const filteredApps = useMemo(() => {
        if (!appSearchQuery.trim()) return availableApps;
        const q = appSearchQuery.toLowerCase();
        return availableApps.filter((pkg) => pkg.toLowerCase().includes(q));
    }, [availableApps, appSearchQuery]);

    const handleAppSelect = useCallback(
        (pkg: string | null, event?: React.MouseEvent) => {
            if (event) {
                event.preventDefault();
                event.stopPropagation();
            }
            onAppSelect(pkg);
            setShowAppDropdown(false);
            setAppSearchQuery('');

            // If currently streaming, restart with the new package filter.
            if (isStreaming) {
                onStopStreaming();
                window.setTimeout(() => onStartStreaming(pkg || undefined), 140);
            }
        },
        [onAppSelect, isStreaming, onStopStreaming, onStartStreaming]
    );

    const handleToggleStreaming = useCallback(() => {
        if (isStreaming) onStopStreaming();
        else onStartStreaming(selectedApp || undefined);
    }, [isStreaming, onStopStreaming, onStartStreaming, selectedApp]);

    const visibleRows = useMemo(() => {
        const rows = [];
        const lastIndex = filteredLogs.length - 1;

        for (let index = virtualWindow.startIndex; index < virtualWindow.endIndex; index++) {
            const log = filteredLogs[index];
            // The viewport/measurement state can lag one render behind a filter
            // change or a clear. Never let a stale index crash the whole tree.
            if (!log) {
                continue;
            }
            const nextLog = filteredLogs[index + 1];
            const isGroupEnd = !!(log.groupId && (!nextLog || nextLog.groupId !== log.groupId));

            rows.push(
                <EnhancedLogEntryRow
                    key={log.id}
                    entry={log}
                    highlight={highlight}
                    showRaw={showRaw}
                    isNew={index === lastIndex}
                    isGroupEnd={isGroupEnd}
                    rowRef={measureRef(log.id)}
                />
            );
        }

        return rows;
    }, [filteredLogs, virtualWindow, highlight, showRaw, measureRef]);

    return (
        <div className="enhanced-logs-panel">
            <div className="enhanced-logs-filter-bar">
                <div className="enhanced-logs-filter-row">
                    <div className="enhanced-logs-app-selector" ref={appSelectorRef}>
                        <button
                            ref={appSelectorBtnRef}
                            className="enhanced-logs-app-selector-btn"
                            onClick={() => {
                                setShowAppDropdown((v) => !v);
                                if (!showAppDropdown) onRefreshApps();
                            }}
                            type="button"
                            title={t('Filter by app package')}
                        >
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    minWidth: 0,
                                }}
                            >
                                <Package size={14} />
                                <span className="enhanced-logs-app-selector-label">
                                    {selectedApp || t('All Apps')}
                                </span>
                            </div>
                            <ChevronDown size={14} />
                        </button>

                        {showAppDropdown &&
                            createPortal(
                                <div
                                    className="enhanced-logs-app-selector-dropdown"
                                    style={{
                                        top: dropdownPosition.top,
                                        left: dropdownPosition.left,
                                    }}
                                    onWheel={(e) => e.stopPropagation()}
                                >
                                    <div className="enhanced-logs-app-selector-search">
                                        <input
                                            type="text"
                                            placeholder={t('Search packages…')}
                                            value={appSearchQuery}
                                            onChange={(e) => setAppSearchQuery(e.target.value)}
                                            autoFocus
                                        />
                                    </div>

                                    <div
                                        className="enhanced-logs-app-selector-list"
                                        onWheel={(e) => e.stopPropagation()}
                                    >
                                        <button
                                            className={`enhanced-logs-app-selector-item enhanced-logs-app-selector-item-all ${
                                                !selectedApp ? 'selected' : ''
                                            }`}
                                            onClick={(e) => handleAppSelect(null, e)}
                                            type="button"
                                        >
                                            <Package size={14} />
                                            <span>{t('All Apps')}</span>
                                        </button>

                                        {filteredApps.map((pkg) => (
                                            <button
                                                key={pkg}
                                                className={`enhanced-logs-app-selector-item ${
                                                    selectedApp === pkg ? 'selected' : ''
                                                }`}
                                                onClick={(e) => handleAppSelect(pkg, e)}
                                                type="button"
                                            >
                                                <Package size={14} />
                                                <div style={{ minWidth: 0 }}>
                                                    <div
                                                        style={{
                                                            overflow: 'hidden',
                                                            textOverflow: 'ellipsis',
                                                            whiteSpace: 'nowrap',
                                                        }}
                                                    >
                                                        {pkg.split('.').pop()}
                                                    </div>
                                                    <div className="enhanced-logs-app-selector-pkg">
                                                        {pkg}
                                                    </div>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>,
                                document.body
                            )}
                    </div>

                    <div style={{ width: 1, height: 24, backgroundColor: 'var(--vsc-border)' }} />

                    <div className="enhanced-logs-level-filters">
                        {ALL_LOG_LEVELS.map((level) => (
                            <button
                                key={level}
                                className={`enhanced-logs-level-btn ${
                                    filters.levels.has(level) ? 'active' : 'inactive'
                                }`}
                                data-level={level}
                                onClick={() => toggleLevel(level)}
                                title={t('Toggle {0} logs', LOG_LEVEL_INFO[level].label)}
                                type="button"
                            >
                                <span className="enhanced-logs-level-label">
                                    {LOG_LEVEL_INFO[level].label}
                                </span>
                                <span className="enhanced-logs-level-count">
                                    {levelCounts[level]}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>

                <div className="enhanced-logs-filter-row">
                    <div className="enhanced-logs-search-wrapper">
                        <Search size={14} />
                        <input
                            type="text"
                            className="enhanced-logs-search-input"
                            placeholder={t('Filter logs…')}
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                        />
                        {searchInput && (
                            <button
                                className="enhanced-logs-search-option"
                                onClick={() => setSearchInput('')}
                                type="button"
                                title={t('Clear search')}
                            >
                                <X size={12} />
                            </button>
                        )}
                        <div className="enhanced-logs-search-options">
                            <button
                                className={`enhanced-logs-search-option ${filters.useRegex ? 'active' : ''}`}
                                onClick={() =>
                                    setFilters((prev) => ({ ...prev, useRegex: !prev.useRegex }))
                                }
                                type="button"
                                title={t('Use regular expression')}
                            >
                                .*
                            </button>
                            <button
                                className={`enhanced-logs-search-option ${
                                    filters.caseSensitive ? 'active' : ''
                                }`}
                                onClick={() =>
                                    setFilters((prev) => ({
                                        ...prev,
                                        caseSensitive: !prev.caseSensitive,
                                    }))
                                }
                                type="button"
                                title={t('Case sensitive')}
                            >
                                Aa
                            </button>
                            <span className="enhanced-logs-search-help">
                                <button
                                    className="enhanced-logs-search-option"
                                    type="button"
                                    aria-label={t('Search syntax')}
                                >
                                    <Info size={12} />
                                </button>
                                <div className="enhanced-logs-search-help-panel" role="tooltip">
                                    <div className="enhanced-logs-search-help-title">
                                        {t('Search syntax')}
                                    </div>
                                    <div>
                                        <code>tag:</code> <code>package:</code>{' '}
                                        <code>process:</code> <code>message:</code>{' '}
                                        <code>line:</code> <code>level:</code> <code>age:</code>{' '}
                                        <code>is:crash</code> <code>is:stacktrace</code>
                                    </div>
                                    <div>
                                        <code>-</code> {t('Exclude (-)')} · <code>~</code>{' '}
                                        {t('Regex (~)')} · <code>&amp;</code> {t('And (&)')} ·{' '}
                                        <code>|</code> {t('Or (|)')} · <code>( )</code>{' '}
                                        {t('Group ( )')}
                                    </div>
                                    <div>
                                        <code>package:mine</code> {t('matches the selected app')}
                                    </div>
                                    <div>
                                        {t(
                                            'Plain text matches the message, tag and process name. Quote values that contain spaces.'
                                        )}
                                    </div>
                                </div>
                            </span>
                        </div>
                    </div>

                    <div className="enhanced-logs-quick-filters">
                        <button
                            className={`enhanced-logs-quick-filter-btn ${softWrap ? 'active' : ''}`}
                            onClick={() => setSoftWrap((value) => !value)}
                            title={t('Wrap long log lines')}
                            type="button"
                        >
                            <WrapText size={12} />
                            {t('Soft wrap')}
                        </button>
                        <button
                            className={`enhanced-logs-quick-filter-btn ${compact ? 'active' : ''}`}
                            onClick={() => setCompact((value) => !value)}
                            title={t('Show only tag and message')}
                            type="button"
                        >
                            <TextAlignJustify size={12} />
                            {t('Compact')}
                        </button>
                        <button
                            className={`enhanced-logs-quick-filter-btn ${
                                filters.levels.size === 2 && filters.levels.has('E') ? 'active' : ''
                            }`}
                            onClick={setErrorsOnly}
                            type="button"
                        >
                            {t('Errors Only')}
                        </button>
                        <button
                            className={`enhanced-logs-quick-filter-btn ${
                                filters.levels.size === 3 && filters.levels.has('W') ? 'active' : ''
                            }`}
                            onClick={setWarningsAndAbove}
                            type="button"
                        >
                            {t('Warnings+')}
                        </button>
                        <button
                            className={`enhanced-logs-quick-filter-btn ${showRaw ? 'active' : ''}`}
                            onClick={() => setShowRaw((value) => !value)}
                            title={
                                showRaw ? t('Show formatted log lines') : t('Show raw log lines')
                            }
                            type="button"
                        >
                            <Code size={12} />
                            {t('Raw')}
                        </button>
                        <button
                            className="enhanced-logs-quick-filter-btn"
                            onClick={clearFilters}
                            type="button"
                        >
                            {t('Clear Filters')}
                        </button>
                    </div>
                </div>
            </div>

            <div className="enhanced-logs-stream-container">
                {logs.length === 0 ? (
                    <div className="enhanced-logs-empty">
                        <FileText size={56} />
                        <div className="enhanced-logs-empty-title">{t('No logs yet')}</div>
                        <div className="enhanced-logs-empty-subtitle">
                            {isStreaming
                                ? t('Waiting for log entries…')
                                : t('Click Start to stream logcat')}
                        </div>
                    </div>
                ) : filteredLogs.length === 0 ? (
                    <div className="enhanced-logs-empty">
                        <Search size={56} />
                        <div className="enhanced-logs-empty-title">{t('No matching logs')}</div>
                        <div className="enhanced-logs-empty-subtitle">
                            {t('Try adjusting your filters')}
                        </div>
                    </div>
                ) : (
                    <div
                        className={`enhanced-logs-stream${softWrap ? ' soft-wrap' : ''}${
                            compact ? ' compact' : ''
                        }`}
                        ref={scrollRef}
                        onScroll={handleScroll}
                        onWheel={noteUserScroll}
                        onTouchMove={noteUserScroll}
                        onPointerDown={noteUserScroll}
                        onKeyDown={noteUserScroll}
                    >
                        <div className="enhanced-logs-stream-inner">
                            <div style={{ height: virtualWindow.paddingTop }} aria-hidden="true" />
                            {visibleRows}
                            <div
                                style={{ height: virtualWindow.paddingBottom }}
                                aria-hidden="true"
                            />
                        </div>
                    </div>
                )}
            </div>

            <div className="enhanced-logs-status-bar">
                <div className="enhanced-logs-status-left">
                    <div
                        className="enhanced-logs-status-item"
                        title={
                            isFilterActive && matchCount > filteredLogs.length
                                ? t('Keeping the latest {0} matches only', filteredLogs.length)
                                : undefined
                        }
                    >
                        <span>
                            {t(
                                'Showing {0} of {1} entries',
                                isFilterActive ? matchCount : logs.length,
                                totalCount
                            )}
                        </span>
                    </div>
                    <div className="enhanced-logs-status-item errors">
                        <span>{t('{0} errors', levelCounts.E + levelCounts.F)}</span>
                    </div>
                    <div className="enhanced-logs-status-item warnings">
                        <span>{t('{0} warnings', levelCounts.W)}</span>
                    </div>
                </div>

                <div className="enhanced-logs-status-right">
                    <button
                        className={`enhanced-logs-status-btn ${autoScroll ? 'active' : ''}`}
                        onClick={() => setAutoScroll((v) => !v)}
                        title={t('Auto-scroll to new logs')}
                        type="button"
                    >
                        <ArrowDown size={12} />
                        <span>{t('Auto-scroll')}</span>
                    </button>

                    <button
                        className="enhanced-logs-status-btn"
                        onClick={onClearLogs}
                        title={t('Clear logs (UI + device buffer)')}
                        type="button"
                    >
                        <Trash2 size={12} />
                        <span>{t('Clear')}</span>
                    </button>

                    <button
                        className={`enhanced-logs-status-btn ${isStreaming ? 'streaming' : ''}`}
                        onClick={handleToggleStreaming}
                        type="button"
                        title={isStreaming ? t('Pause logcat') : t('Start logcat')}
                    >
                        {isStreaming ? (
                            <>
                                <Pause size={12} />
                                <span>{t('Pause')}</span>
                            </>
                        ) : (
                            <>
                                <Play size={12} />
                                <span>{t('Start')}</span>
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}
