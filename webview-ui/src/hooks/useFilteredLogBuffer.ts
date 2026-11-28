import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LogcatEntry, LogcatLevel } from '../types';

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

function createRegex(filters: LogcatFilterState): RegExp | null {
    const query = filters.searchQuery.trim();
    if (!query || !filters.useRegex) {
        return null;
    }
    try {
        return new RegExp(query, filters.caseSensitive ? 'g' : 'gi');
    } catch {
        return null;
    }
}

function regexMatches(regex: RegExp, value: string): boolean {
    regex.lastIndex = 0;
    return regex.test(value);
}

/** Shared by the buffer and any caller that needs the same matching semantics. */
export function matchesLogFilters(entry: LogcatEntry, filters: LogcatFilterState): boolean {
    if (!filters.levels.has(entry.level)) {
        return false;
    }

    const query = filters.searchQuery.trim();
    if (!query) {
        return true;
    }

    const regex = createRegex(filters);
    if (regex) {
        return regexMatches(regex, entry.message) || regexMatches(regex, entry.tag);
    }

    const normalized = filters.caseSensitive ? query : query.toLowerCase();
    const message = filters.caseSensitive ? entry.message : entry.message.toLowerCase();
    const tag = filters.caseSensitive ? entry.tag : entry.tag.toLowerCase();
    return message.includes(normalized) || tag.includes(normalized);
}

function getFilterKey(filters: LogcatFilterState): string {
    return JSON.stringify({
        levels: ALL_LOG_LEVELS.filter((level) => filters.levels.has(level)),
        searchQuery: filters.searchQuery,
        useRegex: filters.useRegex,
        caseSensitive: filters.caseSensitive,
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
    maxEntries = DEFAULT_MAX_ENTRIES
): FilteredLogBuffer {
    const [buffer, setBuffer] = useState<LogcatEntry[]>([]);
    const [matchCount, setMatchCount] = useState(0);

    const key = useMemo(() => getFilterKey(filters), [filters]);
    const isActive =
        filters.levels.size !== ALL_LOG_LEVELS.length || filters.searchQuery.trim().length > 0;

    const logsRef = useRef(logs);
    const filtersRef = useRef(filters);
    const lastIdRef = useRef(0);
    const keyRef = useRef('');

    // Keep refs fresh before the two effects below run. Layout effects execute
    // in declaration order, so a filter change always rebuilds from current data.
    useLayoutEffect(() => {
        logsRef.current = logs;
        filtersRef.current = filters;
    }, [logs, filters]);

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

        const matches = currentLogs.filter((entry) => matchesLogFilters(entry, filtersRef.current));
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

        const matches = newEntries.filter((entry) => matchesLogFilters(entry, filtersRef.current));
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
