import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { DeviceListItem } from '../types';
import { t } from '../i18n';

type DropdownPlacement = 'auto' | 'up' | 'down';

interface DeviceSelectorProps {
    devices: DeviceListItem[];
    selectedDeviceId: string | null;
    onSelectDevice: (deviceId: string) => void;
    onRefresh: () => void;
    isLoading?: boolean;
    dropdownPlacement?: DropdownPlacement;
    wirelessIp?: string;
    onWirelessIpChange?: (value: string) => void;
    onConnectWireless?: (ip: string) => void;
    wirelessBusy?: boolean;
    wirelessMessage?: string;
}

function statusToDotClass(status: DeviceListItem['status'] | undefined) {
    switch (status) {
        case 'device':
            return 'connected';
        case 'unauthorized':
            return 'connecting';
        case 'offline':
            return 'disconnected';
        default:
            return 'disconnected';
    }
}

function statusToLabel(status: DeviceListItem['status']) {
    switch (status) {
        case 'device':
            return t('Connected');
        case 'unauthorized':
            return t('Unauthorized');
        case 'offline':
            return t('Offline');
        default:
            return t('Unknown');
    }
}

export const DeviceSelector = memo(function DeviceSelector({
    devices,
    selectedDeviceId,
    onSelectDevice,
    onRefresh,
    isLoading = false,
    dropdownPlacement = 'auto',
    wirelessIp = '',
    onWirelessIpChange,
    onConnectWireless,
    wirelessBusy = false,
    wirelessMessage,
}: DeviceSelectorProps) {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    const selectedDevice = useMemo(
        () => devices.find((d) => d.id === selectedDeviceId),
        [devices, selectedDeviceId]
    );

    // Refresh once per open. Held in a ref so an unstable `onRefresh` from the
    // parent cannot re-fire the effect and re-post `get-device-list`.
    const onRefreshRef = useRef(onRefresh);
    onRefreshRef.current = onRefresh;

    useEffect(() => {
        if (!isOpen) return;
        onRefreshRef.current();
    }, [isOpen]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
            return () => document.removeEventListener('mousedown', handleClickOutside);
        }
    }, [isOpen]);

    const rootClass =
        dropdownPlacement === 'down'
            ? 'device-selector open-down'
            : dropdownPlacement === 'up'
              ? 'device-selector open-up'
              : 'device-selector';

    const buttonTitle = selectedDevice
        ? `${selectedDevice.name} (${selectedDevice.id})`
        : t('Select device');

    return (
        <div className={rootClass} ref={dropdownRef}>
            <button
                className="device-selector-btn focus-ring"
                onClick={() => setIsOpen((v) => !v)}
                disabled={isLoading}
                title={buttonTitle}
                type="button"
            >
                <span className="device-info">
                    <span
                        className={`device-status-dot ${statusToDotClass(selectedDevice?.status)}`}
                        aria-hidden="true"
                    />
                    <span className="device-name">
                        {selectedDevice ? selectedDevice.name : t('Select device')}
                    </span>
                </span>

                <svg
                    className={`device-selector-arrow ${isOpen ? 'open' : ''}`}
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                >
                    <path
                        d="M3 4.5 L6 7.5 L9 4.5"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </svg>
            </button>

            {isOpen && (
                <div className="device-dropdown" role="menu">
                    <div className="device-dropdown-header">
                        <span className="device-dropdown-title">{t('Devices')}</span>
                        <button
                            className="device-dropdown-refresh focus-ring"
                            onClick={(e) => {
                                e.stopPropagation();
                                onRefresh();
                            }}
                            title={t('Refresh device list')}
                            type="button"
                        >
                            {t('Refresh')}
                        </button>
                    </div>

                    {devices.length === 0 ? (
                        <div className="device-dropdown-empty">
                            <div className="device-dropdown-empty-title">
                                {t('No devices found')}
                            </div>
                            <div className="device-dropdown-empty-hint">
                                {t('Connect an Android device via USB and enable USB debugging.')}
                            </div>
                        </div>
                    ) : (
                        <div className="device-list">
                            {devices.map((device) => {
                                const isSelected = device.id === selectedDeviceId;
                                const disabled = device.status !== 'device';
                                return (
                                    <button
                                        key={device.id}
                                        className={`device-item ${isSelected ? 'selected' : ''} ${
                                            disabled ? 'disabled' : ''
                                        }`}
                                        onClick={() => {
                                            if (disabled) return;
                                            onSelectDevice(device.id);
                                            setIsOpen(false);
                                        }}
                                        disabled={disabled}
                                        title={`${device.name} • ${statusToLabel(device.status)} • ${device.id}`}
                                        type="button"
                                        role="menuitem"
                                    >
                                        <span className="device-item-info">
                                            <span className="device-item-name">{device.name}</span>
                                            <span className="device-item-id">{device.id}</span>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    {onConnectWireless && onWirelessIpChange && (
                        <div className="device-wireless">
                            <div className="device-wireless-title">{t('Wireless ADB')}</div>
                            <div className="device-wireless-row">
                                <input
                                    className="device-wireless-input focus-ring"
                                    value={wirelessIp}
                                    onChange={(e) => onWirelessIpChange(e.target.value)}
                                    placeholder={t('IP:port (e.g. 192.168.1.2:5555)')}
                                    disabled={wirelessBusy}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            onConnectWireless(wirelessIp);
                                        }
                                    }}
                                />
                                <button
                                    className="device-dropdown-refresh focus-ring"
                                    type="button"
                                    onClick={() => onConnectWireless(wirelessIp)}
                                    disabled={wirelessBusy || !wirelessIp.trim()}
                                    title={t('Connect over Wi-Fi')}
                                >
                                    {wirelessBusy ? t('Connecting…') : t('Connect')}
                                </button>
                            </div>
                            {wirelessMessage && (
                                <div className="device-wireless-message" title={wirelessMessage}>
                                    {wirelessMessage}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
});
