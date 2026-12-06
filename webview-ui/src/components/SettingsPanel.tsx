import { useState, useEffect } from 'react';
import {
    X,
    Monitor,
    Gauge,
    Minimize2,
    Hand,
    Keyboard,
    Check,
    Battery,
    Zap,
    Signal,
    TrendingUp,
    Flame,
    Edit3,
    Smartphone,
    Pin,
    ChevronLeft,
    ChevronDown,
    Crosshair,
    MousePointer,
    RotateCcw,
    AlertTriangle,
    LayoutGrid,
    Columns2,
    Rows2,
    type LucideIcon,
} from 'lucide-react';
import type { GridLayout } from '../types';
import { t } from '../i18n';

interface SettingsPanelProps {
    onClose: () => void;
    toolbarPosition?: 'top' | 'bottom';
    showDeviceSkin?: boolean;
    onShowDeviceSkinChange?: (show: boolean) => void;
    gradientColor1?: string;
    gradientColor2?: string;
    onGradientColor1Change?: (color1: string) => void;
    onGradientColor2Change?: (color2: string) => void;
    deviceSkinColor?: string;
    onDeviceSkinColorChange?: (color: string) => void;
    touchFeedback?: boolean;
    onTouchFeedbackChange?: (enabled: boolean) => void;
    quality?: string;
    onQualityChange?: (quality: string) => void;
    fps?: string;
    onFpsChange?: (fps: string) => void;
    bitrate?: string;
    onBitrateChange?: (bitrate: string) => void;
    cursorStyle?: 'crosshair' | 'default';
    onCursorStyleChange?: (style: 'crosshair' | 'default') => void;
    persistentMirroring?: boolean;
    onPersistentMirroringChange?: (enabled: boolean) => void;
    rightClickBack?: boolean;
    onRightClickBackChange?: (enabled: boolean) => void;
    gridLayout?: GridLayout;
    onGridLayoutChange?: (layout: GridLayout) => void;
    onResetSettings?: () => void;
}

export function SettingsPanel({
    onClose,
    showDeviceSkin = true,
    onShowDeviceSkinChange,
    gradientColor1 = 'rgba(238, 174, 202, 1)',
    gradientColor2 = 'rgba(148, 187, 233, 1)',
    onGradientColor1Change,
    onGradientColor2Change,
    deviceSkinColor = '#1a1a1a',
    onDeviceSkinColorChange,
    touchFeedback = true,
    onTouchFeedbackChange,
    quality = '0',
    onQualityChange,
    fps = '60',
    onFpsChange,
    bitrate = '8',
    onBitrateChange,
    cursorStyle = 'crosshair',
    onCursorStyleChange,
    persistentMirroring = false,
    onPersistentMirroringChange,
    rightClickBack = true,
    onRightClickBackChange,
    gridLayout = 'auto',
    onGridLayoutChange,
    onResetSettings,
}: SettingsPanelProps) {
    const [localQuality, setLocalQuality] = useState(quality);
    const [localBitrate, setLocalBitrate] = useState(bitrate);
    const [localFps, setLocalFps] = useState(fps);
    const [showQualityDropdown, setShowQualityDropdown] = useState(false);
    const [showFPSDropdown, setShowFPSDropdown] = useState(false);
    const [showBitrateDropdown, setShowBitrateDropdown] = useState(false);
    const [keyMapping, setKeyMapping] = useState(false);
    const [showGradientPicker, setShowGradientPicker] = useState(false);
    const [showSkinColorPicker, setShowSkinColorPicker] = useState(false);
    const [showCursorDropdown, setShowCursorDropdown] = useState(false);
    const [showLayoutDropdown, setShowLayoutDropdown] = useState(false);
    const [showResetConfirm, setShowResetConfirm] = useState(false);

    // Sync local state with props
    useEffect(() => {
        setLocalQuality(quality);
    }, [quality]);

    useEffect(() => {
        setLocalBitrate(bitrate);
    }, [bitrate]);

    useEffect(() => {
        setLocalFps(fps);
    }, [fps]);

    const handleQualitySave = () => {
        let value = parseInt(localQuality, 10);
        if (isNaN(value) || value < 0) {
            value = 0;
        }
        const qualityStr = value.toString();
        setLocalQuality(qualityStr);
        onQualityChange?.(qualityStr);
        setShowQualityDropdown(false);
    };

    const handleBitrateSave = () => {
        if (localBitrate && parseFloat(localBitrate) > 0) {
            onBitrateChange?.(localBitrate);
            setShowBitrateDropdown(false);
        }
    };

    const handleFpsChange = (newFps: string) => {
        setLocalFps(newFps);
        onFpsChange?.(newFps);
        setShowFPSDropdown(false);
    };

    const handleFpsSave = () => {
        let value = parseInt(localFps, 10);
        if (isNaN(value) || value < 1) {
            value = 60;
        }
        if (value > 240) {
            value = 240;
        }
        const fpsStr = String(value);
        setLocalFps(fpsStr);
        onFpsChange?.(fpsStr);
        setShowFPSDropdown(false);
    };

    const fpsOptions = [
        {
            value: '30',
            label: t('30 FPS'),
            desc: t('Power saving'),
            icon: Battery,
            color: 'var(--vsc-yellow)',
        },
        {
            value: '60',
            label: t('60 FPS'),
            desc: t('Standard'),
            icon: Gauge,
            color: 'var(--vsc-green)',
        },
        {
            value: '90',
            label: t('90 FPS'),
            desc: t('High refresh'),
            icon: Zap,
            color: 'var(--vsc-blue)',
        },
    ];

    const bitrateOptions = [
        {
            value: '8',
            label: t('8 Mbps'),
            desc: t('Standard quality'),
            icon: Signal,
            color: 'var(--vsc-green)',
        },
        {
            value: '20',
            label: t('20 Mbps'),
            desc: t('High quality'),
            icon: TrendingUp,
            color: 'var(--vsc-blue)',
        },
        {
            value: '40',
            label: t('40 Mbps'),
            desc: t('Ultra quality'),
            icon: Flame,
            color: 'var(--vsc-purple)',
        },
    ];

    const cursorOptions = [
        {
            value: 'crosshair' as const,
            label: t('Crosshair'),
            desc: t('Precise targeting'),
            icon: Crosshair,
            color: 'var(--vsc-blue)',
        },
        {
            value: 'default' as const,
            label: t('Default'),
            desc: t('Normal pointer'),
            icon: MousePointer,
            color: 'var(--vsc-green)',
        },
    ];

    const layoutOptions = [
        {
            value: 'auto' as const,
            label: t('Auto'),
            desc: t('Fit to panel'),
            icon: LayoutGrid,
            color: 'var(--vsc-purple)',
        },
        {
            value: 'horizontal' as const,
            label: t('Horizontal'),
            desc: t('Side by side'),
            icon: Columns2,
            color: 'var(--vsc-blue)',
        },
        {
            value: 'vertical' as const,
            label: t('Vertical'),
            desc: t('Stacked top and bottom'),
            icon: Rows2,
            color: 'var(--vsc-green)',
        },
    ] satisfies Array<{
        value: GridLayout;
        label: string;
        desc: string;
        icon: LucideIcon;
        color: string;
    }>;

    return (
        <div className="panel-overlay">
            <div className="panel-header">
                <span className="panel-title">{t('Settings')}</span>
                <button className="panel-close-btn" onClick={onClose}>
                    <X size={14} />
                </button>
            </div>

            <div className="panel-content">
                {/* Settings Section */}
                <div className="settings-section">
                    {/* Quality Input */}
                    <div style={{ position: 'relative' }}>
                        <button
                            className="setting-item"
                            onClick={() => {
                                setShowQualityDropdown(!showQualityDropdown);
                                setShowFPSDropdown(false);
                                setShowBitrateDropdown(false);
                                setShowLayoutDropdown(false);
                            }}
                        >
                            <div className="setting-info">
                                <Monitor className="setting-icon" size={16} />
                                <span className="setting-label">{t('Quality (Max Size)')}</span>
                            </div>
                            <div className="setting-value">
                                <span>{quality === '0' ? t('Default') : `${quality}p`}</span>
                            </div>
                        </button>

                        {showQualityDropdown && (
                            <div className="dropdown-menu">
                                <div className="custom-input-section">
                                    <div className="custom-input-row">
                                        <div
                                            className="dropdown-item-icon"
                                            style={{
                                                background: 'rgba(75, 156, 75, 0.2)',
                                                width: 32,
                                                height: 32,
                                                color: 'var(--vsc-green)',
                                            }}
                                        >
                                            <Monitor size={12} />
                                        </div>
                                        <input
                                            type="number"
                                            className="custom-input"
                                            placeholder="0"
                                            min={0}
                                            value={localQuality}
                                            onChange={(e) => setLocalQuality(e.target.value)}
                                            onKeyDown={(e) =>
                                                e.key === 'Enter' && handleQualitySave()
                                            }
                                        />
                                        <button
                                            className="btn"
                                            style={{ padding: '6px 12px', fontSize: '10px' }}
                                            onClick={handleQualitySave}
                                        >
                                            <Check size={8} />
                                            {t('Save')}
                                        </button>
                                    </div>
                                    <div
                                        style={{
                                            fontSize: 9,
                                            color: 'var(--vsc-text-muted)',
                                            marginTop: 6,
                                            marginLeft: 40,
                                        }}
                                    >
                                        {t('Max resolution (0 = native resolution)')}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* FPS Dropdown */}
                    <div style={{ position: 'relative' }}>
                        <button
                            className="setting-item"
                            onClick={() => {
                                setShowFPSDropdown(!showFPSDropdown);
                                setShowQualityDropdown(false);
                                setShowBitrateDropdown(false);
                                setShowLayoutDropdown(false);
                            }}
                        >
                            <div className="setting-info">
                                <Gauge className="setting-icon" size={16} />
                                <span className="setting-label">{t('Frame Rate')}</span>
                            </div>
                            <div className="setting-value">
                                <span>
                                    {fpsOptions.find((f) => f.value === fps)?.label ??
                                        t('{0} FPS', fps)}
                                </span>
                            </div>
                        </button>

                        {showFPSDropdown && (
                            <div className="dropdown-menu">
                                {fpsOptions.map((opt) => (
                                    <button
                                        key={opt.value}
                                        className="dropdown-item"
                                        onClick={() => handleFpsChange(opt.value)}
                                    >
                                        <div
                                            className="dropdown-item-icon"
                                            style={{
                                                background: `${opt.color}33`,
                                                color: opt.color,
                                            }}
                                        >
                                            <opt.icon size={12} />
                                        </div>
                                        <div className="dropdown-item-info">
                                            <div className="dropdown-item-label">{opt.label}</div>
                                            <div className="dropdown-item-desc">{opt.desc}</div>
                                        </div>
                                        {fps === opt.value && (
                                            <Check
                                                className="dropdown-item-check"
                                                size={12}
                                                style={{ color: opt.color }}
                                            />
                                        )}
                                    </button>
                                ))}

                                {/* Custom frame rate */}
                                <div className="custom-input-section">
                                    <div className="custom-input-row">
                                        <div
                                            className="dropdown-item-icon"
                                            style={{
                                                background: 'rgba(210, 153, 34, 0.2)',
                                                width: 32,
                                                height: 32,
                                                color: 'var(--vsc-yellow)',
                                            }}
                                        >
                                            <Edit3 size={12} />
                                        </div>
                                        <input
                                            type="number"
                                            className="custom-input"
                                            placeholder={t('Custom')}
                                            min={1}
                                            max={240}
                                            step={1}
                                            value={localFps}
                                            onChange={(e) => setLocalFps(e.target.value)}
                                            onKeyDown={(e) => e.key === 'Enter' && handleFpsSave()}
                                        />
                                        <button
                                            className="btn"
                                            style={{ padding: '6px 12px', fontSize: '10px' }}
                                            onClick={handleFpsSave}
                                        >
                                            <Check size={8} />
                                            {t('Save')}
                                        </button>
                                    </div>
                                    <div
                                        style={{
                                            fontSize: 9,
                                            color: 'var(--vsc-text-muted)',
                                            marginTop: 6,
                                            marginLeft: 40,
                                        }}
                                    >
                                        {t('1-240 FPS (device limit applies)')}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Bitrate Dropdown */}
                    <div style={{ position: 'relative' }}>
                        <button
                            className="setting-item"
                            onClick={() => {
                                setShowBitrateDropdown(!showBitrateDropdown);
                                setShowQualityDropdown(false);
                                setShowFPSDropdown(false);
                                setShowLayoutDropdown(false);
                            }}
                        >
                            <div className="setting-info">
                                <Minimize2 className="setting-icon" size={16} />
                                <span className="setting-label">{t('Bit Rate')}</span>
                            </div>
                            <div className="setting-value">
                                <span>{t('{0} Mbps', bitrate)}</span>
                            </div>
                        </button>

                        {showBitrateDropdown && (
                            <div className="dropdown-menu">
                                {bitrateOptions.map((opt) => (
                                    <button
                                        key={opt.value}
                                        className="dropdown-item"
                                        onClick={() => {
                                            setLocalBitrate(opt.value);
                                            onBitrateChange?.(opt.value);
                                            setShowBitrateDropdown(false);
                                        }}
                                    >
                                        <div
                                            className="dropdown-item-icon"
                                            style={{
                                                background: `${opt.color}33`,
                                                color: opt.color,
                                            }}
                                        >
                                            <opt.icon size={12} />
                                        </div>
                                        <div className="dropdown-item-info">
                                            <div className="dropdown-item-label">{opt.label}</div>
                                            <div className="dropdown-item-desc">{opt.desc}</div>
                                        </div>
                                        {bitrate === opt.value && (
                                            <Check
                                                className="dropdown-item-check"
                                                size={12}
                                                style={{ color: opt.color }}
                                            />
                                        )}
                                    </button>
                                ))}

                                {/* Custom Input */}
                                <div className="custom-input-section">
                                    <div className="custom-input-row">
                                        <div
                                            className="dropdown-item-icon"
                                            style={{
                                                background: 'rgba(210, 153, 34, 0.2)',
                                                width: 32,
                                                height: 32,
                                                color: 'var(--vsc-yellow)',
                                            }}
                                        >
                                            <Edit3 size={12} />
                                        </div>
                                        <input
                                            type="number"
                                            className="custom-input"
                                            placeholder={t('Custom')}
                                            value={localBitrate}
                                            onChange={(e) => setLocalBitrate(e.target.value)}
                                            onKeyDown={(e) =>
                                                e.key === 'Enter' && handleBitrateSave()
                                            }
                                        />
                                        <button
                                            className="btn"
                                            style={{ padding: '6px 12px', fontSize: '10px' }}
                                            onClick={handleBitrateSave}
                                        >
                                            <Check size={8} />
                                            {t('Save')}
                                        </button>
                                    </div>
                                    <div
                                        style={{
                                            fontSize: 9,
                                            color: 'var(--vsc-text-muted)',
                                            marginTop: 6,
                                            marginLeft: 40,
                                        }}
                                    >
                                        {t('Enter value in Mbps')}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Cursor Style Dropdown */}
                    <div style={{ position: 'relative' }}>
                        <button
                            className="setting-item"
                            onClick={() => {
                                setShowCursorDropdown(!showCursorDropdown);
                                setShowQualityDropdown(false);
                                setShowFPSDropdown(false);
                                setShowBitrateDropdown(false);
                                setShowLayoutDropdown(false);
                            }}
                        >
                            <div className="setting-info">
                                {cursorStyle === 'crosshair' ? (
                                    <Crosshair className="setting-icon" size={16} />
                                ) : (
                                    <MousePointer className="setting-icon" size={16} />
                                )}
                                <span className="setting-label">{t('Cursor Style')}</span>
                            </div>
                            <div className="setting-value">
                                <span>
                                    {cursorOptions.find((c) => c.value === cursorStyle)?.label}
                                </span>
                            </div>
                        </button>

                        {showCursorDropdown && (
                            <div className="dropdown-menu">
                                {cursorOptions.map((opt) => (
                                    <button
                                        key={opt.value}
                                        className="dropdown-item"
                                        onClick={() => {
                                            onCursorStyleChange?.(opt.value);
                                            setShowCursorDropdown(false);
                                        }}
                                    >
                                        <div
                                            className="dropdown-item-icon"
                                            style={{
                                                background: `${opt.color}33`,
                                                color: opt.color,
                                            }}
                                        >
                                            <opt.icon size={12} />
                                        </div>
                                        <div className="dropdown-item-info">
                                            <div className="dropdown-item-label">{opt.label}</div>
                                            <div className="dropdown-item-desc">{opt.desc}</div>
                                        </div>
                                        {cursorStyle === opt.value && (
                                            <Check
                                                className="dropdown-item-check"
                                                size={12}
                                                style={{ color: opt.color }}
                                            />
                                        )}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Multi-display layout */}
                    <div style={{ position: 'relative' }}>
                        <button
                            className="setting-item"
                            onClick={() => {
                                setShowLayoutDropdown(!showLayoutDropdown);
                                setShowQualityDropdown(false);
                                setShowFPSDropdown(false);
                                setShowBitrateDropdown(false);
                                setShowCursorDropdown(false);
                            }}
                        >
                            <div className="setting-info">
                                <LayoutGrid className="setting-icon" size={16} />
                                <span className="setting-label">{t('Layout')}</span>
                            </div>
                            <div className="setting-value">
                                <span>
                                    {
                                        layoutOptions.find((option) => option.value === gridLayout)
                                            ?.label
                                    }
                                </span>
                            </div>
                        </button>

                        {showLayoutDropdown && (
                            <div className="dropdown-menu">
                                {layoutOptions.map((opt) => (
                                    <button
                                        key={opt.value}
                                        className="dropdown-item"
                                        onClick={() => {
                                            onGridLayoutChange?.(opt.value);
                                            setShowLayoutDropdown(false);
                                        }}
                                    >
                                        <div
                                            className="dropdown-item-icon"
                                            style={{
                                                background: `${opt.color}33`,
                                                color: opt.color,
                                            }}
                                        >
                                            <opt.icon size={12} />
                                        </div>
                                        <div className="dropdown-item-info">
                                            <div className="dropdown-item-label">{opt.label}</div>
                                            <div className="dropdown-item-desc">{opt.desc}</div>
                                        </div>
                                        {gridLayout === opt.value && (
                                            <Check
                                                className="dropdown-item-check"
                                                size={12}
                                                style={{ color: opt.color }}
                                            />
                                        )}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Toggle Options */}
                    <button
                        className="setting-item"
                        onClick={() => onTouchFeedbackChange?.(!touchFeedback)}
                    >
                        <div className="setting-info">
                            <Hand className="setting-icon" size={16} />
                            <span className="setting-label">{t('Touch Input')}</span>
                        </div>
                        <div
                            className={`toggle-switch ${touchFeedback ? 'active' : ''}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                onTouchFeedbackChange?.(!touchFeedback);
                            }}
                        >
                            <div className="toggle-knob" />
                        </div>
                    </button>

                    <button
                        className="setting-item"
                        onClick={() => onRightClickBackChange?.(!rightClickBack)}
                    >
                        <div className="setting-info">
                            <ChevronLeft className="setting-icon" size={16} />
                            <span className="setting-label">{t('Right-click Back')}</span>
                        </div>
                        <div
                            className={`toggle-switch ${rightClickBack ? 'active' : ''}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                onRightClickBackChange?.(!rightClickBack);
                            }}
                        >
                            <div className="toggle-knob" />
                        </div>
                    </button>

                    <button
                        className="setting-item"
                        onClick={() => onPersistentMirroringChange?.(!persistentMirroring)}
                    >
                        <div className="setting-info">
                            <Pin className="setting-icon" size={16} />
                            <span className="setting-label">{t('Persistent Mirroring')}</span>
                        </div>
                        <div
                            className={`toggle-switch ${persistentMirroring ? 'active' : ''}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                onPersistentMirroringChange?.(!persistentMirroring);
                            }}
                        >
                            <div className="toggle-knob" />
                        </div>
                    </button>

                    <button className="setting-item" onClick={() => setKeyMapping(!keyMapping)}>
                        <div className="setting-info">
                            <Keyboard className="setting-icon" size={16} />
                            <span className="setting-label">{t('Key Mapping')}</span>
                        </div>
                        <div
                            className={`toggle-switch ${keyMapping ? 'active' : ''}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                setKeyMapping(!keyMapping);
                            }}
                        >
                            <div className="toggle-knob" />
                        </div>
                    </button>

                    {/* Audio forward toggle is disabled until implementation */}
                    {/*
          <button
            className="setting-item"
            onClick={() => setAudioForward(!audioForward)}
          >
            <div className="setting-info">
              <Volume2 className="setting-icon" size={16} />
              <span className="setting-label">Audio Forward</span>
            </div>
            <div
              className={`toggle-switch ${audioForward ? "active" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setAudioForward(!audioForward);
              }}
            >
              <div className="toggle-knob" />
            </div>
          </button>
          */}

                    <button
                        className="setting-item"
                        onClick={() => {
                            const newValue = !showDeviceSkin;
                            onShowDeviceSkinChange?.(newValue);
                        }}
                    >
                        <div className="setting-info">
                            <Smartphone className="setting-icon" size={16} />
                            <span className="setting-label">{t('Show Device Skin')}</span>
                        </div>
                        <div
                            className={`toggle-switch ${showDeviceSkin ? 'active' : ''}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                const newValue = !showDeviceSkin;
                                onShowDeviceSkinChange?.(newValue);
                            }}
                        >
                            <div className="toggle-knob" />
                        </div>
                    </button>

                    {/* Gradient Color Pickers */}
                    <button
                        className="setting-item"
                        onClick={() => setShowGradientPicker(!showGradientPicker)}
                    >
                        <div className="setting-info">
                            <Monitor className="setting-icon" size={16} />
                            <span className="setting-label">{t('Change Background Gradient')}</span>
                        </div>
                        <ChevronDown
                            size={14}
                            style={{
                                transition: 'transform 0.2s ease',
                                transform: showGradientPicker ? 'rotate(180deg)' : 'rotate(0deg)',
                                color: 'var(--vsc-text-muted)',
                            }}
                        />
                    </button>

                    {showGradientPicker && (
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '12px',
                                width: '100%',
                                alignItems: 'stretch',
                                padding: '8px 12px',
                                background: 'var(--vsc-bg)',
                                borderRadius: '8px',
                                marginTop: '-4px',
                            }}
                        >
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                    width: '100%',
                                }}
                            >
                                <label
                                    style={{
                                        fontSize: '11px',
                                        color: 'var(--vsc-text-muted)',
                                        marginBottom: '4px',
                                    }}
                                >
                                    {t('Color 1')}
                                </label>
                                <div
                                    style={{
                                        display: 'flex',
                                        gap: '8px',
                                        alignItems: 'center',
                                        width: '100%',
                                        padding: '6px',
                                        background: 'var(--vsc-bg)',
                                        border: '1px solid var(--vsc-border)',
                                        borderRadius: '10px',
                                    }}
                                >
                                    <input
                                        type="color"
                                        value={(() => {
                                            // Convert rgba to hex for color input
                                            const match = gradientColor1.match(
                                                /rgba?\((\d+),\s*(\d+),\s*(\d+)/
                                            );
                                            if (match) {
                                                const r = parseInt(match[1])
                                                    .toString(16)
                                                    .padStart(2, '0');
                                                const g = parseInt(match[2])
                                                    .toString(16)
                                                    .padStart(2, '0');
                                                const b = parseInt(match[3])
                                                    .toString(16)
                                                    .padStart(2, '0');
                                                return `#${r}${g}${b}`;
                                            }
                                            return '#eeaeca';
                                        })()}
                                        onChange={(e) => {
                                            const newColor = e.target.value;
                                            // Convert hex to rgba
                                            const r = parseInt(newColor.slice(1, 3), 16);
                                            const g = parseInt(newColor.slice(3, 5), 16);
                                            const b = parseInt(newColor.slice(5, 7), 16);
                                            const rgbaColor = `rgba(${r}, ${g}, ${b}, 1)`;
                                            onGradientColor1Change?.(rgbaColor);
                                        }}
                                        style={{
                                            width: '40px',
                                            height: '32px',
                                            border: 'none',
                                            borderRadius: '8px',
                                            cursor: 'pointer',
                                            backgroundColor: 'transparent',
                                            padding: 0,
                                            outline: 'none',
                                            boxShadow: 'none',
                                        }}
                                    />
                                    <div
                                        style={{
                                            width: 1,
                                            alignSelf: 'stretch',
                                            background: 'var(--vsc-border)',
                                            borderRadius: 1,
                                        }}
                                    />
                                    <input
                                        type="text"
                                        value={gradientColor1}
                                        onChange={(e) => {
                                            onGradientColor1Change?.(e.target.value);
                                        }}
                                        style={{
                                            flex: 1,
                                            padding: '6px 10px',
                                            background: 'transparent',
                                            border: 'none',
                                            borderRadius: '8px',
                                            color: 'var(--vsc-text)',
                                            fontSize: '11px',
                                        }}
                                        placeholder="rgba(238, 174, 202, 1)"
                                    />
                                </div>
                            </div>
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                    width: '100%',
                                }}
                            >
                                <label
                                    style={{
                                        fontSize: '11px',
                                        color: 'var(--vsc-text-muted)',
                                        marginBottom: '4px',
                                    }}
                                >
                                    {t('Color 2')}
                                </label>
                                <div
                                    style={{
                                        display: 'flex',
                                        gap: '8px',
                                        alignItems: 'center',
                                        width: '100%',
                                        padding: '6px',
                                        background: 'var(--vsc-bg)',
                                        border: '1px solid var(--vsc-border)',
                                        borderRadius: '10px',
                                    }}
                                >
                                    <input
                                        type="color"
                                        value={(() => {
                                            // Convert rgba to hex for color input
                                            const match = gradientColor2.match(
                                                /rgba?\((\d+),\s*(\d+),\s*(\d+)/
                                            );
                                            if (match) {
                                                const r = parseInt(match[1])
                                                    .toString(16)
                                                    .padStart(2, '0');
                                                const g = parseInt(match[2])
                                                    .toString(16)
                                                    .padStart(2, '0');
                                                const b = parseInt(match[3])
                                                    .toString(16)
                                                    .padStart(2, '0');
                                                return `#${r}${g}${b}`;
                                            }
                                            return '#94bbe9';
                                        })()}
                                        onChange={(e) => {
                                            const newColor = e.target.value;
                                            // Convert hex to rgba
                                            const r = parseInt(newColor.slice(1, 3), 16);
                                            const g = parseInt(newColor.slice(3, 5), 16);
                                            const b = parseInt(newColor.slice(5, 7), 16);
                                            const rgbaColor = `rgba(${r}, ${g}, ${b}, 1)`;
                                            onGradientColor2Change?.(rgbaColor);
                                        }}
                                        style={{
                                            width: '40px',
                                            height: '32px',
                                            border: 'none',
                                            borderRadius: '8px',
                                            cursor: 'pointer',
                                            backgroundColor: 'transparent',
                                            padding: 0,
                                            outline: 'none',
                                            boxShadow: 'none',
                                        }}
                                    />
                                    <div
                                        style={{
                                            width: 1,
                                            alignSelf: 'stretch',
                                            background: 'var(--vsc-border)',
                                            borderRadius: 1,
                                        }}
                                    />
                                    <input
                                        type="text"
                                        value={gradientColor2}
                                        onChange={(e) => {
                                            onGradientColor2Change?.(e.target.value);
                                        }}
                                        style={{
                                            flex: 1,
                                            padding: '6px 10px',
                                            background: 'transparent',
                                            border: 'none',
                                            borderRadius: '8px',
                                            color: 'var(--vsc-text)',
                                            fontSize: '11px',
                                        }}
                                        placeholder="rgba(148, 187, 233, 1)"
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Device Skin Color Picker */}
                    <button
                        className="setting-item"
                        onClick={() => setShowSkinColorPicker(!showSkinColorPicker)}
                    >
                        <div className="setting-info">
                            <Smartphone className="setting-icon" size={16} />
                            <span className="setting-label">{t('Change Device Skin Color')}</span>
                        </div>
                        <ChevronDown
                            size={14}
                            style={{
                                transition: 'transform 0.2s ease',
                                transform: showSkinColorPicker ? 'rotate(180deg)' : 'rotate(0deg)',
                                color: 'var(--vsc-text-muted)',
                            }}
                        />
                    </button>

                    {showSkinColorPicker && (
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px',
                                width: '100%',
                                padding: '8px 12px',
                                background: 'var(--vsc-bg)',
                                borderRadius: '8px',
                                marginTop: '-4px',
                            }}
                        >
                            <div
                                style={{
                                    display: 'flex',
                                    gap: '8px',
                                    alignItems: 'center',
                                    width: '100%',
                                }}
                            >
                                <input
                                    type="color"
                                    value={(() => {
                                        // Convert hex to hex for color input (already hex)
                                        if (deviceSkinColor?.startsWith('#')) {
                                            return deviceSkinColor;
                                        }
                                        // Try to convert rgba to hex if needed
                                        const match = deviceSkinColor?.match(
                                            /rgba?\((\d+),\s*(\d+),\s*(\d+)/
                                        );
                                        if (match) {
                                            const r = parseInt(match[1])
                                                .toString(16)
                                                .padStart(2, '0');
                                            const g = parseInt(match[2])
                                                .toString(16)
                                                .padStart(2, '0');
                                            const b = parseInt(match[3])
                                                .toString(16)
                                                .padStart(2, '0');
                                            return `#${r}${g}${b}`;
                                        }
                                        return '#1a1a1a';
                                    })()}
                                    onChange={(e) => {
                                        const newColor = e.target.value;
                                        onDeviceSkinColorChange?.(newColor);
                                    }}
                                    style={{
                                        width: '40px',
                                        height: '32px',
                                        border: '1px solid var(--vsc-border)',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                        backgroundColor: 'transparent',
                                        outline: 'none',
                                        boxShadow: 'none',
                                    }}
                                />
                                <input
                                    type="text"
                                    value={deviceSkinColor}
                                    onChange={(e) => {
                                        onDeviceSkinColorChange?.(e.target.value);
                                    }}
                                    style={{
                                        flex: 1,
                                        padding: '6px 10px',
                                        background: 'var(--vsc-bg)',
                                        border: '1px solid var(--vsc-border)',
                                        borderRadius: '4px',
                                        color: 'var(--vsc-text)',
                                        fontSize: '11px',
                                    }}
                                    placeholder="#1a1a1a"
                                />
                            </div>
                            <div
                                style={{
                                    fontSize: '10px',
                                    color: 'var(--vsc-text-muted)',
                                }}
                            >
                                {t('Second color is automatically generated (darker)')}
                            </div>
                        </div>
                    )}

                    {/* Divider */}
                    <div
                        style={{
                            height: '1px',
                            background: 'var(--vsc-border)',
                            margin: '8px 0',
                        }}
                    />

                    {/* Reset Settings Button */}
                    <button
                        className="setting-item"
                        onClick={() => setShowResetConfirm(true)}
                        style={{ color: 'var(--vsc-red)' }}
                    >
                        <div className="setting-info">
                            <RotateCcw
                                className="setting-icon"
                                size={16}
                                style={{ color: 'var(--vsc-red)' }}
                            />
                            <span className="setting-label" style={{ color: 'var(--vsc-red)' }}>
                                {t('Reset All Settings')}
                            </span>
                        </div>
                    </button>

                    {/* Reset Confirmation Dialog */}
                    {showResetConfirm && (
                        <div
                            style={{
                                position: 'fixed',
                                top: 0,
                                left: 0,
                                right: 0,
                                bottom: 0,
                                background: 'rgba(0, 0, 0, 0.6)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                zIndex: 1000,
                            }}
                            onClick={() => setShowResetConfirm(false)}
                        >
                            <div
                                style={{
                                    background: 'var(--vsc-secondary)',
                                    borderRadius: '12px',
                                    padding: '20px',
                                    maxWidth: '320px',
                                    width: '90%',
                                    boxShadow: '0 8px 32px rgba(0, 0, 0, 0.3)',
                                    border: '1px solid var(--vsc-border)',
                                }}
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '12px',
                                        marginBottom: '16px',
                                    }}
                                >
                                    <div
                                        style={{
                                            width: '40px',
                                            height: '40px',
                                            borderRadius: '10px',
                                            background: 'rgba(255, 100, 100, 0.15)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                        }}
                                    >
                                        <AlertTriangle
                                            size={20}
                                            style={{ color: 'var(--vsc-red)' }}
                                        />
                                    </div>
                                    <div>
                                        <div
                                            style={{
                                                fontSize: '14px',
                                                fontWeight: 600,
                                                color: 'var(--vsc-text)',
                                            }}
                                        >
                                            {t('Reset All Settings?')}
                                        </div>
                                        <div
                                            style={{
                                                fontSize: '11px',
                                                color: 'var(--vsc-text-muted)',
                                                marginTop: '2px',
                                            }}
                                        >
                                            {t('This cannot be undone')}
                                        </div>
                                    </div>
                                </div>
                                <div
                                    style={{
                                        fontSize: '12px',
                                        color: 'var(--vsc-text-muted)',
                                        marginBottom: '20px',
                                        lineHeight: '1.5',
                                    }}
                                >
                                    {t(
                                        'All your customizations will be lost, including gradient colors, device skin settings, quality preferences, and cursor style.'
                                    )}
                                </div>
                                <div
                                    style={{
                                        display: 'flex',
                                        gap: '10px',
                                        justifyContent: 'flex-end',
                                    }}
                                >
                                    <button
                                        className="btn"
                                        onClick={() => setShowResetConfirm(false)}
                                        style={{
                                            padding: '8px 16px',
                                            background: 'var(--vsc-bg)',
                                            border: '1px solid var(--vsc-border)',
                                            borderRadius: '8px',
                                            color: 'var(--vsc-text)',
                                            fontSize: '12px',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        {t('Cancel')}
                                    </button>
                                    <button
                                        className="btn"
                                        onClick={() => {
                                            onResetSettings?.();
                                            setShowResetConfirm(false);
                                            onClose();
                                        }}
                                        style={{
                                            padding: '8px 16px',
                                            background: 'var(--vsc-red)',
                                            border: 'none',
                                            borderRadius: '8px',
                                            color: 'white',
                                            fontSize: '12px',
                                            cursor: 'pointer',
                                            fontWeight: 500,
                                        }}
                                    >
                                        {t('Reset Settings')}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
