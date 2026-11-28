import { useCallback, useEffect, useRef } from 'react';
import { PhoneFrame } from './DeviceFrames';
import { VideoCanvas, type VideoCanvasHandle } from './VideoCanvas';
import type { VideoPacketBus } from './VideoPacketBus';
import { useVideoDecoder } from '../hooks';

interface MirrorTileProps {
    displayId: number;
    label?: string;
    isConnected: boolean;
    isActive?: boolean;
    /** Grid tiles are fixed-size; the single view keeps its original stretch layout. */
    isGridTile?: boolean;
    bus: VideoPacketBus;
    skinColor?: string;
    skinVisible?: boolean;
    touchEnabled?: boolean;
    onActivate: (displayId: number) => void;
    onRequestKeyFrame: (displayId: number) => void;
    onBackpressureChange: (displayId: number, saturated: boolean) => void;
    onRegisterHandle: (displayId: number, handle: VideoCanvasHandle | null) => void;
    onTouchEvent: (
        displayId: number,
        action: 'down' | 'move' | 'up',
        x: number,
        y: number,
        videoWidth: number,
        videoHeight: number
    ) => void;
    onScrollEvent: (
        displayId: number,
        x: number,
        y: number,
        deltaX: number,
        deltaY: number,
        videoWidth: number,
        videoHeight: number
    ) => void;
    onKeyEvent: (
        displayId: number,
        action: 'down' | 'up',
        keyCode: number,
        metaState: number
    ) => void;
    onPasteText: (displayId: number, text: string) => void;
    rightClickBack?: boolean;
    onRightClickBack?: (displayId: number) => void;
    onLog: (message: string, level?: 'info' | 'warn' | 'error') => void;
    onZoomWheel?: (direction: 1 | -1, clientX: number, clientY: number) => void;
    onPan?: (deltaX: number, deltaY: number) => void;
    onPanStateChange?: (isPanning: boolean) => void;
}

/** One mirrored display: its own decoder, canvas, and input routing. */
export function MirrorTile({
    displayId,
    label,
    isConnected,
    isActive = false,
    isGridTile = true,
    bus,
    skinColor,
    skinVisible = true,
    touchEnabled = true,
    onActivate,
    onRequestKeyFrame,
    onBackpressureChange,
    onRegisterHandle,
    onTouchEvent,
    onScrollEvent,
    onKeyEvent,
    onPasteText,
    rightClickBack = false,
    onRightClickBack,
    onLog,
    onZoomWheel,
    onPan,
    onPanStateChange,
}: MirrorTileProps) {
    const handleRef = useRef<VideoCanvasHandle | null>(null);

    const requestKeyFrame = useCallback(() => {
        onRequestKeyFrame(displayId);
    }, [displayId, onRequestKeyFrame]);

    const reportBackpressure = useCallback(
        (saturated: boolean) => {
            onBackpressureChange(displayId, saturated);
        },
        [displayId, onBackpressureChange]
    );

    const { setCanvas, processVideoConfig, processVideoPacket, reset, getVideoSize } =
        useVideoDecoder({
            onLog,
            onRequestKeyFrame: requestKeyFrame,
            onBackpressureChange: reportBackpressure,
        });

    // Frames arrive on the message bus, outside React's render cycle. A tile only
    // listens to its own display, so decoding one stream cannot disturb another.
    useEffect(
        () =>
            bus.subscribe(displayId, (message) => {
                switch (message.type) {
                    case 'config':
                        processVideoConfig(message.data);
                        break;
                    case 'packet':
                        processVideoPacket(message.data, message.keyframe, message.pts);
                        break;
                    case 'reset':
                        reset();
                        break;
                }
            }),
        [bus, displayId, processVideoConfig, processVideoPacket, reset]
    );

    useEffect(() => {
        onRegisterHandle(displayId, handleRef.current);
        return () => onRegisterHandle(displayId, null);
    }, [displayId, onRegisterHandle]);

    const activate = useCallback(() => {
        onActivate(displayId);
    }, [displayId, onActivate]);

    const handleTouch = useCallback(
        (
            action: 'down' | 'move' | 'up',
            x: number,
            y: number,
            videoWidth: number,
            videoHeight: number
        ) => {
            onTouchEvent(displayId, action, x, y, videoWidth, videoHeight);
        },
        [displayId, onTouchEvent]
    );

    const handleScroll = useCallback(
        (
            x: number,
            y: number,
            deltaX: number,
            deltaY: number,
            videoWidth: number,
            videoHeight: number
        ) => {
            onScrollEvent(displayId, x, y, deltaX, deltaY, videoWidth, videoHeight);
        },
        [displayId, onScrollEvent]
    );

    const handleKey = useCallback(
        (action: 'down' | 'up', keyCode: number, metaState: number) => {
            onKeyEvent(displayId, action, keyCode, metaState);
        },
        [displayId, onKeyEvent]
    );

    const handlePaste = useCallback(
        (text: string) => {
            onPasteText(displayId, text);
        },
        [displayId, onPasteText]
    );

    const handleRightClickBack = useCallback(() => {
        onRightClickBack?.(displayId);
    }, [displayId, onRightClickBack]);

    return (
        <div
            className={`mirror-tile ${isGridTile ? 'grid-tile' : 'single-tile'}${
                isActive ? ' active' : ''
            }`}
        >
            <PhoneFrame skinColor={skinColor} skinVisible={skinVisible}>
                <div className="mirror-stage">
                    {label && <span className="mirror-tile-label">{label}</span>}
                    <VideoCanvas
                        ref={handleRef}
                        isConnected={isConnected}
                        canvasRef={setCanvas}
                        getVideoSize={getVideoSize}
                        onTouchEvent={handleTouch}
                        onScrollEvent={handleScroll}
                        onKeyEvent={handleKey}
                        onPasteText={handlePaste}
                        rightClickBack={rightClickBack}
                        onRightClickBack={handleRightClickBack}
                        onLog={onLog}
                        touchEnabled={touchEnabled}
                        onActivate={activate}
                        onZoomWheel={onZoomWheel}
                        onPan={onPan}
                        onPanStateChange={onPanStateChange}
                    />
                </div>
            </PhoneFrame>
        </div>
    );
}
