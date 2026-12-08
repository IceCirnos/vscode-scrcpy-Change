import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LogcatEntry, LogcatLevel } from '../types';
import { compileLogcatQuery } from '../utils/logcatQuery';

export const ALL_LOG_LEVELS: LogcatLevel[] = ['V', 'D', 'I', 'W', 'E', 'F'];

const DEFAULT_MAX_ENTRIES = 5000;

export interface LogcatFilterState {
    levels: Set<LogcatLevel>;
    searchQuery: string;
    useRegex: boolean;
    caseSensitive: boolean;
}

export interface FilteredLogBuffer {
    /** The array to render: a separate, capped pool while filters are active. */
    visibleLogs: LogcatEntry[];
    /** Matches seen since the filter changed or logs were cleared, even beyond the cap. */
    matchCount: number;
    isActive: boolean;
}

function getLogId(entry: LogcatEntry): number {
    const match = /^log-(\d+)$/.exec(entry.id);
    return match ? Number(match[1]) : 0;
}

/** Shared by the buffer and any caller that needs the same matching semantics. */
export function matchesLogFilters(
    entry: LogcatEntry,
    filters: LogcatFilterState,
    selectedApp?: string | null
): boolean {
    if (!filters.levels.has(entry.level)) {
        return false;
    }

    return compileLogcatQuery({
        query: filters.searchQuery,
        useRegex: filters.useRegex,
        caseSensitive: filters.caseSensitive,
        selectedApp,
    })(entry);
}

function getFilterKey(filters: LogcatFilterState, selectedApp?: string | null): string {
    return JSON.stringify({
        levels: ALL_LOG_LEVELS.filter((level) => filters.levels.has(level)),
        searchQuery: filters.searchQuery,
        useRegex: filters.useRegex,
        caseSensitive: filters.caseSensitive,
        selectedApp: selectedApp ?? null,
    });
}

function appendCapped(
    previous: LogcatEntry[],
    incoming: LogcatEntry[],
    maxEntries: number
): LogcatEntry[] {
    const next = previous.concat(incoming);
    return next.length > maxEntries ? next.slice(next.length - maxEntries) : next;
}

/**
 * Keeps filtered results in their own buffer. The live log pool rolls over at a
 * fixed size; without this, a rare match at the top of the pool is evicted by a
 * few seconds of unrelated chatter and the user loses the thread they were
 * debugging. New entries are screened incrementally instead of re-filtering the
 * whole pool on every append.
 */
export function useFilteredLogBuffer(
    logs: LogcatEntry[],
    filters: LogcatFilterState,
    selectedApp?: string | null,
    maxEntries = DEFAULT_MAX_ENTRIES
): FilteredLogBuffer {
    const [buffer, setBuffer] = useState<LogcatEntry[]>([]);
    const [matchCount, setMatchCount] = useState(0);

    const key = useMemo(() => getFilterKey(filters, selectedApp), [filters, selectedApp]);
    // Compile once per filter change; screening every appended entry must not
    // re-parse the query.
    const matcher = useMemo(
        () =>
            compileLogcatQuery({
                query: filters.searchQuery,
                useRegex: filters.useRegex,
                caseSensitive: filters.caseSensitive,
                selectedApp,
            }),
        // `key` covers every field of `filters` that affects matching.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [key]
    );
    const isActive =
        filters.levels.size !== ALL_LOG_LEVELS.length || filters.searchQuery.trim().length > 0;

    const logsRef = useRef(logs);
    const filtersRef = useRef(filters);
    const matcherRef = useRef(matcher);
    const lastIdRef = useRef(0);
    const keyRef = useRef('');

    // Keep refs fresh before the two effects below run. Layout effects execute
    // in declaration order, so a filter change always rebuilds from current data.
    useLayoutEffect(() => {
        logsRef.current = logs;
        filtersRef.current = filters;
        matcherRef.current = matcher;
    }, [logs, filters, matcher]);

    useLayoutEffect(() => {
        if (keyRef.current === key) {
            return;
        }
        keyRef.current = key;

        const currentLogs = logsRef.current;
        lastIdRef.current = currentLogs.reduce((max, entry) => Math.max(max, getLogId(entry)), 0);

        if (!isActive) {
            setBuffer([]);
            setMatchCount(currentLogs.length);
            return;
        }

        const matches = currentLogs.filter(
            (entry) => filtersRef.current.levels.has(entry.level) && matcherRef.current(entry)
        );
        setBuffer(matches.slice(-maxEntries));
        setMatchCount(matches.length);
    }, [key, isActive, maxEntries]);

    useLayoutEffect(() => {
        // logcat-cleared resets the webview pool. IDs keep increasing, so without
        // clearing this marker the first entry of the new session would be skipped.
        if (logs.length === 0) {
            lastIdRef.current = 0;
            setBuffer((previous) => (previous.length > 0 ? [] : previous));
            setMatchCount((previous) => (previous > 0 ? 0 : previous));
            return;
        }

        const newEntries = logs.filter((entry) => getLogId(entry) > lastIdRef.current);
        if (newEntries.length === 0) {
            return;
        }
        lastIdRef.current = newEntries.reduce(
            (max, entry) => Math.max(max, getLogId(entry)),
            lastIdRef.current
        );

        if (!isActive) {
            setMatchCount(logs.length);
            return;
        }

        const matches = newEntries.filter(
            (entry) => filtersRef.current.levels.has(entry.level) && matcherRef.current(entry)
        );
        if (matches.length === 0) {
            return;
        }
        setBuffer((previous) => appendCapped(previous, matches, maxEntries));
        setMatchCount((previous) => previous + matches.length);
    }, [logs, isActive, maxEntries]);

    return {
        visibleLogs: isActive ? buffer : logs,
        matchCount: isActive ? matchCount : logs.length,
        isActive,
    };
}
