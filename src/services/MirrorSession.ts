/**
 * Serializable snapshot passed from a mirror webview to the extension host when
 * the mirror is moved into another VS Code window. Webview state is per-webview,
 * so a new window needs the selection and quality settings handed to it
 * explicitly.
 */
export interface MirrorSessionSnapshot {
    deviceId?: string | null;
    displayIds?: number[];
    settings?: Record<string, unknown>;
    wasStreaming?: boolean;
}

export function normalizeDisplayIds(value: unknown): number[] {
    if (!Array.isArray(value)) {
        return [0];
    }
    const ids = Array.from(
        new Set(
            value.filter(
                (id): id is number => typeof id === 'number' && Number.isInteger(id) && id >= 0
            )
        )
    ).sort((a, b) => a - b);
    return ids.length > 0 ? ids : [0];
}

/** Sanitize an untrusted webview message before it reaches panel construction. */
export function normalizeMirrorSessionSnapshot(value: unknown): MirrorSessionSnapshot {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return { deviceId: null, displayIds: [0], settings: {}, wasStreaming: false };
    }

    const raw = value as Record<string, unknown>;
    const deviceId =
        typeof raw.deviceId === 'string' && raw.deviceId.length > 0 ? raw.deviceId : null;
    const settings =
        raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
            ? (raw.settings as Record<string, unknown>)
            : {};

    return {
        deviceId,
        displayIds: normalizeDisplayIds(raw.displayIds),
        settings,
        wasStreaming: raw.wasStreaming === true,
    };
}
