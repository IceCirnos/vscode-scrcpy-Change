/** One decoder message, delivered directly to the tile that owns the display. */
export type DisplayVideoMessage =
    | { type: 'config'; data: ArrayBuffer }
    | { type: 'packet'; data: ArrayBuffer; keyframe: boolean; pts: number }
    | { type: 'reset' };

export type DisplayVideoListener = (message: DisplayVideoMessage) => void;

export interface VideoPacketBus {
    publish: (displayId: number, message: DisplayVideoMessage) => void;
    subscribe: (displayId: number, listener: DisplayVideoListener) => () => void;
}

/**
 *Video frames bypass React state entirely. Publishing to a per-display listener
 * keeps a packet off the render path while still letting each tile own exactly
 * one `useVideoDecoder` instance.
 */
export function createVideoPacketBus(): VideoPacketBus {
    const listeners = new Map<number, Set<DisplayVideoListener>>();
    /**
     * A configuration packet can arrive before React has mounted the tile that
     * owns its decoder. Keep the last one so a late subscriber can still start.
     */
    const pendingConfigs = new Map<number, ArrayBuffer>();

    return {
        publish(displayId, message) {
            const displayListeners = listeners.get(displayId);
            if (!displayListeners || displayListeners.size === 0) {
                if (message.type === 'config') {
                    pendingConfigs.set(displayId, message.data);
                }
                return;
            }

            displayListeners.forEach((listener) => listener(message));
        },
        subscribe(displayId, listener) {
            let displayListeners = listeners.get(displayId);
            if (!displayListeners) {
                displayListeners = new Set();
                listeners.set(displayId, displayListeners);
            }
            displayListeners.add(listener);

            const pendingConfig = pendingConfigs.get(displayId);
            if (pendingConfig) {
                listener({ type: 'config', data: pendingConfig });
            }

            return () => {
                displayListeners?.delete(listener);
                if (displayListeners?.size === 0) {
                    listeners.delete(displayId);
                    // A re-added display will get a fresh config from its new stream.
                    pendingConfigs.delete(displayId);
                }
            };
        },
    };
}
