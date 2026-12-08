import type { LogcatEntry } from '../types';

/**
 * Key-value logcat query, modelled on Android Studio's Logcat.
 *
 * Supported keys: tag, package, process, message, line, level, age, is, name.
 * `-key:value` negates, `key~:value` matches a regular expression, `&` / `|`
 * combine filters and parentheses group them. Adjacent terms are an implicit
 * AND; adjacent non-negated terms sharing a key are an implicit OR.
 */
export interface LogcatQueryOptions {
    query: string;
    caseSensitive: boolean;
    useRegex: boolean;
    /** Package picked in the app dropdown; resolves `package:mine`. */
    selectedApp?: string | null;
}

type Predicate = (entry: LogcatEntry) => boolean;

interface TermAtom {
    predicate: Predicate;
    key: string | null;
    negated: boolean;
    value: string;
    /** A parenthesised sub-expression rather than a plain-text term. */
    group?: boolean;
}

type Token =
    | {
          type: 'term';
          key: string | null;
          negated: boolean;
          regex: boolean;
          value: string;
      }
    | { type: 'and' | 'or' | 'lparen' | 'rparen' };

const LEVEL_PRIORITY: Record<string, number> = {
    V: 0,
    VERBOSE: 0,
    D: 1,
    DEBUG: 1,
    I: 2,
    INFO: 2,
    W: 3,
    WARN: 3,
    WARNING: 3,
    E: 4,
    ERROR: 4,
    F: 5,
    ASSERT: 5,
    FATAL: 5,
};

const KNOWN_KEYS = new Set([
    'tag',
    'package',
    'process',
    'message',
    'line',
    'level',
    'age',
    'is',
    'name',
]);

function tokenize(query: string): Token[] {
    const tokens: Token[] = [];
    let index = 0;

    while (index < query.length) {
        const char = query[index];
        if (/\s/.test(char)) {
            index++;
            continue;
        }
        if (char === '(') {
            tokens.push({ type: 'lparen' });
            index++;
            continue;
        }
        if (char === ')') {
            tokens.push({ type: 'rparen' });
            index++;
            continue;
        }
        if (char === '&' || char === '|') {
            tokens.push({ type: char === '&' ? 'and' : 'or' });
            index++;
            continue;
        }

        let raw = '';
        let quoted = false;
        while (index < query.length) {
            const current = query[index];
            if (current === '"') {
                quoted = !quoted;
                index++;
                continue;
            }
            if (!quoted && (/\s/.test(current) || '()&|'.includes(current))) {
                break;
            }
            raw += current;
            index++;
        }
        if (raw) {
            tokens.push(parseTerm(raw));
        }
    }

    return tokens;
}

function parseTerm(raw: string): Token {
    let negated = false;
    let body = raw;
    if (body.startsWith('-') && body.length > 1) {
        negated = true;
        body = body.slice(1);
    }

    const match = /^([a-zA-Z]+)(~)?:([\s\S]+)$/.exec(body);
    if (match && KNOWN_KEYS.has(match[1].toLowerCase())) {
        return {
            type: 'term',
            key: match[1].toLowerCase(),
            negated,
            regex: !!match[2],
            value: match[3],
        };
    }

    return { type: 'term', key: null, negated, regex: false, value: body };
}

function createStringTest(
    options: LogcatQueryOptions
): (value: string, pattern: string, forceRegex: boolean) => boolean {
    return (value, pattern, forceRegex) => {
        if (pattern === '') {
            return true;
        }
        if (forceRegex || options.useRegex) {
            try {
                return new RegExp(pattern, options.caseSensitive ? '' : 'i').test(value);
            } catch {
                // Invalid pattern: fall through to a literal match.
            }
        }
        return options.caseSensitive
            ? value.includes(pattern)
            : value.toLowerCase().includes(pattern.toLowerCase());
    };
}

function packageNameOf(entry: LogcatEntry): string {
    return (entry.processName ?? '').split(':')[0];
}

function selectedPackage(selectedApp: string): string {
    return selectedApp.split(':')[0];
}

function isCrash(entry: LogcatEntry): boolean {
    return (
        entry.level === 'F' ||
        (entry.level === 'E' &&
            (entry.isStackTrace === true ||
                entry.tag === 'AndroidRuntime' ||
                entry.tag === 'DEBUG' ||
                entry.message.includes('FATAL EXCEPTION')))
    );
}

function isStackTrace(entry: LogcatEntry): boolean {
    return (
        entry.isStackTrace === true ||
        /^\s*at\s+[\w.$]+\s*\(/.test(entry.message) ||
        entry.message.trim().startsWith('Caused by:') ||
        /^\s*\.\.\.\s*\d+\s+more/.test(entry.message)
    );
}

function termPredicate(
    token: Extract<Token, { type: 'term' }>,
    options: LogcatQueryOptions,
    test: (value: string, pattern: string, forceRegex: boolean) => boolean
): Predicate {
    const { key, value, regex } = token;
    if (!key) {
        return (entry) =>
            test(entry.message, value, false) ||
            test(entry.tag, value, false) ||
            test(entry.processName ?? '', value, false);
    }

    switch (key) {
        case 'tag':
            return (entry) => test(entry.tag, value, regex);
        case 'message':
            return (entry) => test(entry.message, value, regex);
        case 'line':
            return (entry) => test(entry.raw, value, regex);
        case 'process':
            return (entry) => test(entry.processName ?? '', value, regex);
        case 'package': {
            if (value === 'mine') {
                if (!options.selectedApp) {
                    return () => false;
                }
                const mine = selectedPackage(options.selectedApp);
                return (entry) => packageNameOf(entry) === mine;
            }
            return (entry) => test(packageNameOf(entry), value, regex);
        }
        case 'level': {
            const required = LEVEL_PRIORITY[value.toUpperCase()];
            if (required === undefined) {
                return () => false;
            }
            return (entry) => LEVEL_PRIORITY[entry.level] >= required;
        }
        case 'age': {
            const match = /^(\d+)([smhd])$/i.exec(value);
            if (!match) {
                return () => false;
            }
            const unitMs: Record<string, number> = {
                s: 1000,
                m: 60_000,
                h: 3_600_000,
                d: 86_400_000,
            };
            const windowMs = Number(match[1]) * unitMs[match[2].toLowerCase()];
            return (entry) => Date.now() - new Date(entry.timestamp).getTime() <= windowMs;
        }
        case 'is': {
            const kind = value.toLowerCase();
            if (kind === 'crash') return isCrash;
            if (kind === 'stacktrace') return isStackTrace;
            return () => false;
        }
        default:
            // `name:` only labels a saved filter; it matches everything.
            return () => true;
    }
}

function segmentPredicate(
    atoms: TermAtom[],
    test: (value: string, pattern: string, forceRegex: boolean) => boolean
): Predicate | null {
    const predicates: Predicate[] = [];
    const byKey = new Map<string, Predicate[]>();
    let plainPhrase: string[] = [];

    const flushPlain = () => {
        if (plainPhrase.length === 0) {
            return;
        }
        const phrase = plainPhrase.join(' ');
        plainPhrase = [];
        // Backward compatible with the old free-text search, plus the process
        // column so `com.foo` finds its rows.
        predicates.push(
            (entry) =>
                test(entry.message, phrase, false) ||
                test(entry.tag, phrase, false) ||
                test(entry.processName ?? '', phrase, false)
        );
    };

    for (const atom of atoms) {
        if (atom.key === null && !atom.group) {
            if (atom.negated) {
                flushPlain();
                predicates.push((entry) => !atom.predicate(entry));
            } else {
                plainPhrase.push(atom.value);
            }
            continue;
        }

        flushPlain();
        if (atom.key !== null && !atom.negated) {
            const list = byKey.get(atom.key) ?? [];
            list.push(atom.predicate);
            byKey.set(atom.key, list);
        } else {
            predicates.push(atom.negated ? (entry) => !atom.predicate(entry) : atom.predicate);
        }
    }
    flushPlain();

    for (const list of byKey.values()) {
        predicates.push((entry) => list.some((predicate) => predicate(entry)));
    }

    if (predicates.length === 0) {
        return null;
    }
    return (entry) => predicates.every((predicate) => predicate(entry));
}

export function compileLogcatQuery(options: LogcatQueryOptions): Predicate {
    const tokens = tokenize(options.query);
    if (tokens.length === 0) {
        return () => true;
    }

    const test = createStringTest(options);
    let index = 0;

    const parseOr = (): Predicate | null => {
        const predicates: Predicate[] = [];
        const first = parseAnd();
        if (first) predicates.push(first);

        while (tokens[index]?.type === 'or') {
            index++;
            const next = parseAnd();
            if (next) predicates.push(next);
        }

        if (predicates.length === 0) return null;
        return (entry) => predicates.some((predicate) => predicate(entry));
    };

    const parseAnd = (): Predicate | null => {
        // Each `&` starts a new segment; inside a segment adjacency is implicit.
        const segments: TermAtom[][] = [[]];

        while (true) {
            const token = tokens[index];
            if (!token || token.type === 'or' || token.type === 'rparen') {
                break;
            }
            index++;

            if (token.type === 'and') {
                segments.push([]);
                continue;
            }
            if (token.type === 'lparen') {
                const inner = parseOr();
                if (tokens[index]?.type === 'rparen') index++;
                if (inner) {
                    segments[segments.length - 1].push({
                        predicate: inner,
                        key: null,
                        negated: false,
                        value: '',
                        group: true,
                    });
                }
                continue;
            }
            if (token.type !== 'term') {
                continue;
            }

            segments[segments.length - 1].push({
                predicate: termPredicate(token, options, test),
                key: token.key,
                negated: token.negated,
                value: token.value,
            });
        }

        const predicates = segments
            .map((segment) => segmentPredicate(segment, test))
            .filter((predicate): predicate is Predicate => predicate !== null);
        if (predicates.length === 0) return null;
        return (entry) => predicates.every((predicate) => predicate(entry));
    };

    // shortcut: plain text next to `|` follows standard precedence, so
    // `foo tag:a | tag:b` means `(foo & tag:a) | tag:b`; Android groups the
    // same-key terms instead. Quote or parenthesise the rare mixed query.
    return parseOr() ?? (() => true);
}
