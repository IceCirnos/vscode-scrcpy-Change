import { useState, useEffect, useCallback } from 'react';
import { vscode } from '../vscode';
import { DEFAULT_ZOOM, clampZoom } from './useZoom';

export interface AppSettings {
    gradientColor1?: string;
    gradientColor2?: string;
    deviceSkinColor?: string;
    showDeviceSkin?: boolean;
    toolbarAtBottom?: boolean;
    autoHide?: boolean;
    touchFeedback?: boolean;
    keyMapping?: boolean;
    audioForward?: boolean;
    quality?: string;
    fps?: string;
    bitrate?: string;
    cursorStyle?: 'crosshair' | 'default';
    zoom?: number;
    persistentMirroring?: boolean;
    /** Right-clicking a mirrored screen sends the Android Back key. */
    rightClickBack?: boolean;
    /** Displays to mirror together. Always contains at least the primary display. */
    displayIds?: number[];
    /** Manual orientation for the multi-display grid. */
    gridLayout?: 'auto' | 'horizontal' | 'vertical';
    /** Floating clock shown over the mirrored screen. */
    clockEnabled?: boolean;
    clockShowSeconds?: boolean;
    /** Show the calendar date above the clock time. */
    clockShowDate?: boolean;
    /** Clock font size in pixels. */
    clockFontSize?: number;
    /** Clock background alpha, from 0.1 to 1. */
    clockOpacity?: number;
    /** Clock position relative to the mirror viewport, in pixels. */
    clockPosition?: { x: number; y: number };
}

const DEFAULT_SETTINGS: AppSettings = {
    gradientColor1: 'rgba(238, 174, 202, 1)',
    gradientColor2: 'rgba(148, 187, 233, 1)',
    deviceSkinColor: '#1a1a1a',
    showDeviceSkin: false,
    toolbarAtBottom: true,
    autoHide: false,
    touchFeedback: true,
    keyMapping: false,
    audioForward: true,
    quality: '0',
    fps: '60',
    bitrate: '8',
    cursorStyle: 'crosshair',
    zoom: DEFAULT_ZOOM,
    persistentMirroring: false,
    rightClickBack: true,
    displayIds: [0],
    gridLayout: 'auto',
    clockEnabled: false,
    clockShowSeconds: true,
    clockShowDate: false,
    clockFontSize: 24,
    clockOpacity: 0.75,
    clockPosition: { x: 12, y: 12 },
};

const STORAGE_KEY = 'scrcpy-app-settings';

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

export function useSettingsStorage() {
    const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
    const [isLoaded, setIsLoaded] = useState(false);

    // Load settings from storage on mount
    useEffect(() => {
        try {
            const stored = vscode.getState() as { [key: string]: unknown } | undefined;
            if (stored && stored[STORAGE_KEY]) {
                const loadedSettings = stored[STORAGE_KEY] as AppSettings;

                // Migrate/validate settings - reset to defaults if values are invalid
                const migratedSettings = { ...DEFAULT_SETTINGS, ...loadedSettings };

                // Validate quality (must be 0 for native resolution, or >= 720)
                const qualityNum = parseInt(migratedSettings.quality || '0', 10);
                if (isNaN(qualityNum) || (qualityNum !== 0 && qualityNum < 720)) {
                    migratedSettings.quality = '0';
                }

                // Validate fps: any whole number in the supported range, since the
                // settings panel also accepts a custom value.
                const fpsNum = parseInt(migratedSettings.fps || '', 10);
                migratedSettings.fps =
                    Number.isFinite(fpsNum) && fpsNum >= 1 && fpsNum <= 240 ? String(fpsNum) : '60';

                // Validate bitrate (must be > 0, default to 8 if invalid)
                const bitrateNum = parseFloat(migratedSettings.bitrate || '8');
                if (isNaN(bitrateNum) || bitrateNum <= 0) {
                    migratedSettings.bitrate = '8';
                }

                // Validate zoom (must be within the supported zoom range)
                migratedSettings.zoom = clampZoom(migratedSettings.zoom ?? DEFAULT_ZOOM);

                // Treat a corrupt value as the default enabled gesture.
                migratedSettings.rightClickBack =
                    typeof migratedSettings.rightClickBack === 'boolean'
                        ? migratedSettings.rightClickBack
                        : true;

                // Validate displays; an empty or corrupt selection must still mirror
                // the primary screen.
                const displayIds = migratedSettings.displayIds;
                migratedSettings.displayIds =
                    Array.isArray(displayIds) && displayIds.length > 0
                        ? Array.from(
                              new Set(
                                  displayIds.filter(
                                      (id): id is number => Number.isInteger(id) && id >= 0
                                  )
                              )
                          )
                        : [];
                if (migratedSettings.displayIds.length === 0) {
                    migratedSettings.displayIds = [0];
                }

                // A corrupt layout value must not produce an undefined grid class.
                if (
                    !['auto', 'horizontal', 'vertical'].includes(migratedSettings.gridLayout || '')
                ) {
                    migratedSettings.gridLayout = 'auto';
                }

                migratedSettings.clockEnabled =
                    typeof migratedSettings.clockEnabled === 'boolean'
                        ? migratedSettings.clockEnabled
                        : false;
                migratedSettings.clockShowSeconds =
                    typeof migratedSettings.clockShowSeconds === 'boolean'
                        ? migratedSettings.clockShowSeconds
                        : true;
                migratedSettings.clockShowDate =
                    typeof migratedSettings.clockShowDate === 'boolean'
                        ? migratedSettings.clockShowDate
                        : false;
                migratedSettings.clockFontSize = Number.isFinite(migratedSettings.clockFontSize)
                    ? Math.round(clamp(migratedSettings.clockFontSize!, 12, 48))
                    : 24;
                migratedSettings.clockOpacity = Number.isFinite(migratedSettings.clockOpacity)
                    ? clamp(migratedSettings.clockOpacity!, 0.1, 1)
                    : 0.75;
                const clockPosition = migratedSettings.clockPosition;
                migratedSettings.clockPosition =
                    clockPosition &&
                    Number.isFinite(clockPosition.x) &&
                    Number.isFinite(clockPosition.y)
                        ? {
                              x: Math.max(0, Math.round(clockPosition.x)),
                              y: Math.max(0, Math.round(clockPosition.y)),
                          }
                        : { x: 12, y: 12 };

                setSettings(migratedSettings);

                // Save migrated settings back to storage
                vscode.setState({
                    ...stored,
                    [STORAGE_KEY]: migratedSettings,
                });
            } else {
                setSettings(DEFAULT_SETTINGS);
            }
        } catch (error) {
            console.error('Failed to load settings:', error);
            setSettings(DEFAULT_SETTINGS);
        } finally {
            setIsLoaded(true);
        }
    }, []);

    // Save settings to storage
    const saveSettings = useCallback((newSettings: Partial<AppSettings>) => {
        setSettings((prevSettings) => {
            const updatedSettings = { ...prevSettings, ...newSettings };

            try {
                const currentState = (vscode.getState() as { [key: string]: unknown }) || {};
                vscode.setState({
                    ...currentState,
                    [STORAGE_KEY]: updatedSettings,
                });
            } catch (error) {
                console.error('Failed to save settings:', error);
            }

            return updatedSettings;
        });
    }, []);

    // Update a specific setting
    const updateSetting = useCallback(
        <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
            saveSettings({ [key]: value });
        },
        [saveSettings]
    );

    // Reset all settings to defaults
    const resetSettings = useCallback(() => {
        setSettings(DEFAULT_SETTINGS);
        try {
            const currentState = (vscode.getState() as { [key: string]: unknown }) || {};
            vscode.setState({
                ...currentState,
                [STORAGE_KEY]: DEFAULT_SETTINGS,
            });
        } catch (error) {
            console.error('Failed to reset settings:', error);
        }
    }, []);

    return {
        settings,
        isLoaded,
        saveSettings,
        updateSetting,
        resetSettings,
    };
}
