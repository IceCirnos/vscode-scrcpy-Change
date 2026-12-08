import { memo, useMemo } from 'react';
import type { LogcatEntry } from '../../types';
import { getLocale, t } from '../../i18n';

export interface HighlightMode {
    query: string;
    useRegex: boolean;
    caseSensitive: boolean;
}

interface EnhancedLogEntryRowProps {
    entry: LogcatEntry;
    /**
     * Must be referentially stable across renders - it is a dependency of this
     * component's memoisation. Hoist it into a `useMemo` in the parent.
     */
    highlight: HighlightMode;
    /** Show the exact adb logcat line instead of the parsed/message-only view. */
    showRaw?: boolean;
    isNew: boolean;
    isGroupEnd?: boolean;
    /** Ref callback used by the virtual list to measure this row. */
    rowRef?: (element: HTMLDivElement | null) => void;
}

// Highlight search matches in log messages
function highlightMessage(
    message: string,
    query: string,
    useRegex: boolean,
    caseSensitive: boolean
) {
    // Escape HTML to prevent XSS and display issues
    let html = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // Apply search highlighting only
    if (query.trim()) {
        if (useRegex) {
            try {
                const regex = new RegExp(`(${query})`, caseSensitive ? 'g' : 'gi');
                html = html.replace(regex, '<span class="log-highlight">$1</span>');
            } catch {
                // Invalid regex, skip highlighting
            }
        } else {
            const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regex = new RegExp(`(${escapedQuery})`, caseSensitive ? 'g' : 'gi');
            html = html.replace(regex, '<span class="log-highlight">$1</span>');
        }
    }

    return html;
}

export const EnhancedLogEntryRow = memo(function EnhancedLogEntryRow({
    entry,
    highlight,
    showRaw = false,
    isNew,
    isGroupEnd,
    rowRef,
}: EnhancedLogEntryRowProps) {
    const formattedTime = useMemo(() => {
        const date = new Date(entry.timestamp);
        const time = date.toLocaleTimeString(getLocale() === 'zh-CN' ? 'zh-CN' : 'en-US', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });
        const ms = date.getMilliseconds().toString().padStart(3, '0');
        return `${time}.${ms}`;
    }, [entry.timestamp]);

    const highlightedMessage = useMemo(() => {
        return highlightMessage(
            entry.message,
            highlight.query,
            highlight.useRegex,
            highlight.caseSensitive
        );
    }, [entry.message, highlight.query, highlight.useRegex, highlight.caseSensitive]);

    const highlightedRaw = useMemo(
        () =>
            highlightMessage(
                entry.raw,
                highlight.query,
                highlight.useRegex,
                highlight.caseSensitive
            ),
        [entry.raw, highlight.query, highlight.useRegex, highlight.caseSensitive]
    );

    // Build CSS classes for grouping
    const classNames = [
        'enhanced-log-entry',
        isNew ? 'is-new' : '',
        entry.groupId ? 'is-grouped' : '',
        entry.isGroupStart ? 'is-group-start' : '',
        isGroupEnd ? 'is-group-end' : '',
        entry.isStackTrace ? 'is-stack-trace' : '',
        entry.isMarker ? 'is-marker' : '',
    ]
        .filter(Boolean)
        .join(' ');

    return (
        <div
            ref={rowRef}
            className={classNames}
            data-level={entry.level}
            data-group-id={entry.groupId}
        >
            {entry.isMarker ? (
                <div className="enhanced-log-marker-text">{entry.message}</div>
            ) : (
                <div className="enhanced-log-content">
                    {showRaw ? (
                        <div
                            className="enhanced-log-raw-message"
                            dangerouslySetInnerHTML={{ __html: highlightedRaw }}
                        />
                    ) : (
                        <>
                            {/* Only show meta on group start or non-grouped entries */}
                            {(!entry.groupId || entry.isGroupStart) && (
                                <div className="enhanced-log-meta">
                                    <span className="enhanced-log-time">{formattedTime}</span>
                                    <span className="enhanced-log-tag">{entry.tag}</span>
                                    <span className="enhanced-log-pid">
                                        {t('PID: {0}', entry.pid)}
                                    </span>
                                    {entry.processName && (
                                        <span
                                            className="enhanced-log-package"
                                            title={entry.processName}
                                        >
                                            {entry.processName}
                                        </span>
                                    )}
                                </div>
                            )}

                            <div
                                className={`enhanced-log-message ${
                                    entry.isStackTrace ? 'stack-trace-line' : ''
                                }`}
                                dangerouslySetInnerHTML={{ __html: highlightedMessage }}
                            />
                        </>
                    )}
                </div>
            )}
        </div>
    );
});
