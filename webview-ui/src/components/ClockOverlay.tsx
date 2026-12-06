import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
    type PointerEvent as ReactPointerEvent,
} from 'react';
import { GripVertical, X } from 'lucide-react';
import { getLocale, t } from '../i18n';

export interface ClockPosition {
    x: number;
    y: number;
}

interface ClockOverlayProps {
    position: ClockPosition;
    showSeconds: boolean;
    showDate: boolean;
    fontSize: number;
    opacity: number;
    onPositionChange: (position: ClockPosition) => void;
    onClose: () => void;
}

interface DragState {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origin: ClockPosition;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function pad(value: number): string {
    return String(value).padStart(2, '0');
}

/** A small draggable clock that floats above the mirrored device screen. */
export function ClockOverlay({
    position,
    showSeconds,
    showDate,
    fontSize,
    opacity,
    onPositionChange,
    onClose,
}: ClockOverlayProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<DragState | null>(null);
    const [now, setNow] = useState(() => new Date());
    const [dragging, setDragging] = useState(false);
    const [currentPosition, setCurrentPosition] = useState<ClockPosition>(() => ({
        x: Number.isFinite(position.x) ? Math.max(0, position.x) : 12,
        y: Number.isFinite(position.y) ? Math.max(0, position.y) : 12,
    }));
    const positionRef = useRef(currentPosition);
    positionRef.current = currentPosition;

    // 250ms keeps the displayed second accurate after a suspended webview wakes up,
    // while still being negligible next to the decoder's frame rate.
    useEffect(() => {
        const timer = window.setInterval(() => setNow(new Date()), 250);
        return () => window.clearInterval(timer);
    }, []);

    const clampPosition = useCallback((next: ClockPosition): ClockPosition => {
        const root = rootRef.current;
        const viewport = root?.parentElement;
        if (!root || !viewport) {
            return { x: Math.max(0, next.x), y: Math.max(0, next.y) };
        }
        return {
            x: Math.round(clamp(next.x, 0, Math.max(0, viewport.clientWidth - root.offsetWidth))),
            y: Math.round(clamp(next.y, 0, Math.max(0, viewport.clientHeight - root.offsetHeight))),
        };
    }, []);

    const commitPosition = useCallback(
        (next: ClockPosition): ClockPosition => {
            const clamped = clampPosition(next);
            positionRef.current = clamped;
            setCurrentPosition((previous) =>
                previous.x === clamped.x && previous.y === clamped.y ? previous : clamped
            );
            return clamped;
        },
        [clampPosition]
    );

    // Keep a saved position on screen when the panel is resized or the font grows.
    useLayoutEffect(() => {
        commitPosition(positionRef.current);

        const root = rootRef.current;
        const viewport = root?.parentElement;
        if (!root || !viewport) {
            return;
        }

        const reclamp = () => commitPosition(positionRef.current);
        if (typeof ResizeObserver !== 'undefined') {
            const observer = new ResizeObserver(reclamp);
            observer.observe(viewport);
            observer.observe(root);
            return () => observer.disconnect();
        }

        window.addEventListener('resize', reclamp);
        return () => window.removeEventListener('resize', reclamp);
    }, [commitPosition, fontSize, showDate, showSeconds]);

    // Re-adopt persisted positions (e.g. after a settings reset) while not dragging.
    useEffect(() => {
        if (!dragRef.current) {
            commitPosition(position);
        }
    }, [position, commitPosition]);

    const handleDragStart = (event: ReactPointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        dragRef.current = {
            pointerId: event.pointerId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            origin: positionRef.current,
        };
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // Pointer capture is best-effort; the window still receives moves here.
        }
        setDragging(true);
    };

    const handleDragMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        commitPosition({
            x: drag.origin.x + event.clientX - drag.startClientX,
            y: drag.origin.y + event.clientY - drag.startClientY,
        });
    };

    const handleDragEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        dragRef.current = null;
        try {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
            }
        } catch {
            // The browser may already have released capture.
        }
        setDragging(false);
        onPositionChange(positionRef.current);
    };

    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}${
        showSeconds ? `:${pad(now.getSeconds())}` : ''
    }`;
    const date = showDate
        ? now.toLocaleDateString(getLocale() === 'zh-CN' ? 'zh-CN' : 'en-US', {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
          })
        : '';

    return (
        <div
            ref={rootRef}
            className={`clock-overlay${dragging ? ' dragging' : ''}`}
            style={
                {
                    left: currentPosition.x,
                    top: currentPosition.y,
                    '--clock-font-size': `${fontSize}px`,
                    '--clock-opacity': opacity,
                } as CSSProperties
            }
            role="timer"
            aria-label={t('Floating Clock')}
            // The overlay sits above the canvas; never let a click or wheel on it
            // reach the touch/pan handlers underneath.
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
        >
            <div className="clock-readout">
                {showDate && <span className="clock-date">{date}</span>}
                <span className="clock-time">{time}</span>
            </div>
            <button
                type="button"
                className="clock-handle"
                title={t('Hold to drag clock')}
                aria-label={t('Hold to drag clock')}
                onPointerDown={handleDragStart}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onPointerCancel={handleDragEnd}
                onLostPointerCapture={handleDragEnd}
                onClick={(event) => event.stopPropagation()}
            >
                <GripVertical size={12} />
            </button>
            <button
                type="button"
                className="clock-close"
                title={t('Close clock')}
                aria-label={t('Close clock')}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                    event.stopPropagation();
                    onClose();
                }}
            >
                <X size={12} />
            </button>
        </div>
    );
}
