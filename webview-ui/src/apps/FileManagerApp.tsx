import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    ChevronUp,
    Copy,
    Download,
    File as FileIcon,
    FileText,
    Film,
    Folder,
    FolderTree,
    HardDrive,
    Image,
    Link2,
    Loader2,
    Music,
    Pencil,
    RefreshCw,
    Search,
    Shield,
    ShieldCheck,
    Trash2,
    Upload,
} from 'lucide-react';
// Imported by path, not through the barrel: the barrel drags Toolbar, VideoCanvas
// and the rest into this view's chunk and undoes the code split.
import { DeviceSelector } from '../components/DeviceSelector';
import { useVSCodeMessages } from '../hooks';
import type { DeviceFsEntry, DeviceListItem, ExtensionMessage, WebviewMessage } from '../types';
import { getLocale, t } from '../i18n';
import { vscode } from '../vscode';
import '../styles/fileManager.css';

type SortKey = 'name' | 'mtime' | 'size';

type SavedLocationState = {
    path: string;
    root: boolean;
    expanded: string[];
    sortKey?: SortKey;
    sortDir?: 1 | -1;
};

type InitialState = {
    view?: string;
    defaultPath?: string;
    lastDeviceId?: string;
    savedLocation?: SavedLocationState;
};

/**
 * UI state persisted through `vscode.getState()` / `setState()`. VS Code
 * destroys a webview's DOM when its tab is hidden unless the panel retains
 * context, so this is what lets the file manager come back on the same path.
 */
type PersistedUiState = {
    deviceId?: string | null;
    currentPath?: string;
    root?: boolean;
    expanded?: string[];
    sortKey?: SortKey;
    sortDir?: 1 | -1;
    history?: string[];
    historyIndex?: number;
};

const SIDEBAR_DEFAULT_WIDTH = 280;
const SIDEBAR_MIN_WIDTH = 180;
const SIDEBAR_MAX_WIDTH = 560;
const QUICK_IMPORT_LOCAL_KEY = 'scrcpyEnhanced.fileManager.quickImportLocal';
const QUICK_EXPORT_TARGET_KEY = 'scrcpyEnhanced.fileManager.quickExportTarget';

function readStoredText(key: string): string {
    try {
        return window.localStorage.getItem(key) ?? '';
    } catch {
        return '';
    }
}

function writeStoredText(key: string, value: string): void {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // localStorage can be unavailable; the inputs still work for this session.
    }
}
const SIDEBAR_STORAGE_KEY = 'scrcpyEnhanced.fileManagerSidebarWidth';

function maxSidebarWidth(): number {
    // Leave the list at least ~320px on narrow panels.
    return Math.max(
        SIDEBAR_MIN_WIDTH,
        Math.min(SIDEBAR_MAX_WIDTH, Math.round(window.innerWidth - 320))
    );
}

function clampSidebarWidth(value: number): number {
    if (!Number.isFinite(value)) return SIDEBAR_DEFAULT_WIDTH;
    return Math.max(SIDEBAR_MIN_WIDTH, Math.min(maxSidebarWidth(), Math.round(value)));
}

function readStoredSidebarWidth(): number {
    try {
        const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
        if (raw === null) return clampSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
        return clampSidebarWidth(Number(raw));
    } catch {
        return clampSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
    }
}

/** Drop cached tree entries for `root` and everything below it. */
function stripTreePaths<T>(record: Record<string, T>, root: string): Record<string, T> {
    const isUnder = (key: string) => key === root || key.startsWith(`${root}/`);
    const next: Record<string, T> = {};
    let changed = false;
    for (const [key, value] of Object.entries(record)) {
        if (isUnder(key)) {
            changed = true;
            continue;
        }
        next[key] = value;
    }
    return changed ? next : record;
}

function getInitialState(): InitialState {
    return window.__VSCODE_SCRCPY_INITIAL_STATE__ ?? {};
}

function isSortKey(value: unknown): value is SortKey {
    return value === 'name' || value === 'mtime' || value === 'size';
}

function readBootState(initial: InitialState): PersistedUiState {
    const stored = vscode.getState() as PersistedUiState | undefined;
    if (stored && typeof stored === 'object' && typeof stored.currentPath === 'string') {
        return {
            ...stored,
            sortKey: isSortKey(stored.sortKey) ? stored.sortKey : 'name',
            sortDir: stored.sortDir === -1 ? -1 : 1,
        };
    }

    const saved = initial.savedLocation;
    const path = saved?.path ?? initial.defaultPath ?? '/sdcard';
    return {
        deviceId: initial.lastDeviceId ?? null,
        currentPath: path,
        root: saved?.root === true,
        expanded: saved?.expanded ?? [],
        sortKey: isSortKey(saved?.sortKey) ? saved.sortKey : 'name',
        sortDir: saved?.sortDir === -1 ? -1 : 1,
        history: [path],
        historyIndex: 0,
    };
}

function normalizePath(p: string): string {
    const raw = stripInvisible(p || '')
        .trim()
        .replace(/\\/g, '/');
    if (!raw) return '/';
    if (raw === '/') return '/';
    const leading = raw.startsWith('/') ? raw : `/${raw}`;
    const collapsed = leading.replace(/\/{2,}/g, '/');
    return collapsed.length > 1 ? collapsed.replace(/\/+$/g, '') : collapsed;
}

/**
 * Strip directional/zero-width marks copied from chat or logs. They are
 * invisible, but they make equality checks and device lookups fail.
 */
function stripInvisible(value: string): string {
    return (value || '').replace(
        /[\u0000-\u001F\u007F\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g,
        ''
    );
}

function parentPath(p: string): string {
    const n = normalizePath(p);
    if (n === '/') return '/';
    const parts = n.split('/').filter(Boolean);
    if (parts.length <= 1) return '/';
    return `/${parts.slice(0, -1).join('/')}`;
}

function formatSize(size: number | undefined): string {
    if (size === undefined || !Number.isFinite(size)) return '—';
    if (size < 1024) return `${size} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = size / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

function formatDate(ms: number | undefined): string {
    if (ms === undefined || !Number.isFinite(ms)) return '—';
    const locale = getLocale() === 'zh-CN' ? 'zh-CN' : 'en-US';
    return new Date(ms).toLocaleString(locale, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });
}

function iconForEntry(entry: DeviceFsEntry) {
    if (entry.isDir) return Folder;
    const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic'].includes(ext)) return Image;
    if (['mp4', 'mkv', 'mov', 'avi', 'webm', '3gp'].includes(ext)) return Film;
    if (['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac'].includes(ext)) return Music;
    if (['txt', 'log', 'json', 'xml', 'md', 'properties', 'conf', 'ini'].includes(ext)) {
        return FileText;
    }
    return FileIcon;
}

async function copyToClipboard(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            const ok = document.execCommand('copy');
            textarea.remove();
            return ok;
        } catch {
            return false;
        }
    }
}

interface TreeNodeProps {
    entry: DeviceFsEntry;
    depth: number;
    expanded: Set<string>;
    children: Record<string, DeviceFsEntry[]>;
    loading: Record<string, boolean>;
    errors: Record<string, string>;
    currentPath: string;
    onToggle: (path: string) => void;
    onNavigate: (path: string) => void;
}

function TreeNode({
    entry,
    depth,
    expanded,
    children,
    loading,
    errors,
    currentPath,
    onToggle,
    onNavigate,
}: TreeNodeProps) {
    const open = expanded.has(entry.path);
    const isLoading = loading[entry.path] === true;
    const error = errors[entry.path];
    const kids = children[entry.path];
    const active = normalizePath(currentPath) === normalizePath(entry.path);
    const Icon = depth === 0 ? HardDrive : Folder;

    return (
        <div className="fm-tree-node" role="treeitem" aria-expanded={open}>
            <div
                className={`fm-tree-row ${active ? 'active' : ''}`}
                style={{ paddingLeft: 4 + depth * 14 }}
                onClick={() => onNavigate(entry.path)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onNavigate(entry.path);
                    }
                }}
                tabIndex={0}
                title={entry.path}
            >
                <button
                    type="button"
                    className="fm-tree-toggle focus-ring"
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggle(entry.path);
                    }}
                    title={open ? t('Collapse') : t('Expand')}
                >
                    {isLoading ? (
                        <Loader2 size={12} className="icon-spin" />
                    ) : open ? (
                        <ChevronDown size={12} />
                    ) : (
                        <ChevronRight size={12} />
                    )}
                </button>
                <Icon size={14} className="fm-tree-icon" />
                <span className="fm-tree-label">{entry.name}</span>
            </div>

            {open && (
                <div className="fm-tree-children">
                    {error && <div className="fm-tree-error">{error}</div>}
                    {!error && kids && kids.length === 0 && !isLoading && (
                        <div className="fm-tree-empty">{t('(empty)')}</div>
                    )}
                    {kids?.map((child) => (
                        <TreeNode
                            key={child.path}
                            entry={child}
                            depth={depth + 1}
                            expanded={expanded}
                            children={children}
                            loading={loading}
                            errors={errors}
                            currentPath={currentPath}
                            onToggle={onToggle}
                            onNavigate={onNavigate}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

export default function FileManagerApp() {
    // Resolve once per webview load: either the context-preserved state (hidden
    // tab) or the host-saved location passed in the initial HTML (panel reopen).
    const [boot] = useState(() => readBootState(getInitialState()));
    const defaultPath = normalizePath(boot.currentPath ?? '/sdcard');

    const [devices, setDevices] = useState<DeviceListItem[]>([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
    const [headerCollapsed, setHeaderCollapsed] = useState(false);

    const [currentPath, setCurrentPath] = useState<string>(defaultPath);
    const [addressDraft, setAddressDraft] = useState<string>(defaultPath);
    const [entries, setEntries] = useState<DeviceFsEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [wirelessIp, setWirelessIp] = useState('');
    const [wirelessBusy, setWirelessBusy] = useState(false);
    const [wirelessMessage, setWirelessMessage] = useState('');
    const [error, setError] = useState<string | undefined>(undefined);
    const [query, setQuery] = useState('');
    const [sortKey, setSortKey] = useState<SortKey>(boot.sortKey ?? 'name');
    const [sortDir, setSortDir] = useState<1 | -1>(boot.sortDir ?? 1);
    const [openStatus, setOpenStatus] = useState<
        { level: 'info' | 'success' | 'error'; message: string } | undefined
    >(undefined);
    const [deleteConfirmEntry, setDeleteConfirmEntry] = useState<DeviceFsEntry | null>(null);
    const [renameEntry, setRenameEntry] = useState<DeviceFsEntry | null>(null);
    const [renameDraft, setRenameDraft] = useState('');
    const [renameError, setRenameError] = useState<string | undefined>(undefined);
    const [renaming, setRenaming] = useState(false);
    const [transferMode, setTransferMode] = useState<'import' | 'export' | null>(null);
    const [transferLocalPaths, setTransferLocalPaths] = useState('');
    const [transferRemoteDir, setTransferRemoteDir] = useState('');
    const [transferRemotePaths, setTransferRemotePaths] = useState('');
    const [transferLocalTarget, setTransferLocalTarget] = useState('');
    const [transferError, setTransferError] = useState<string | undefined>(undefined);
    const [refreshSeq, setRefreshSeq] = useState(0);
    const [root, setRoot] = useState(boot.root === true);
    const [rootChecking, setRootChecking] = useState(false);

    const [treeChildren, setTreeChildren] = useState<Record<string, DeviceFsEntry[]>>({});
    const [treeLoading, setTreeLoading] = useState<Record<string, boolean>>({});
    const [treeErrors, setTreeErrors] = useState<Record<string, string>>({});
    const [expanded, setExpanded] = useState<Set<string>>(() => new Set(boot.expanded ?? []));

    const [sidebarWidth, setSidebarWidth] = useState<number>(readStoredSidebarWidth);
    const [resizingSidebar, setResizingSidebar] = useState(false);
    const [rowMenu, setRowMenu] = useState<{
        entry: DeviceFsEntry;
        x: number;
        y: number;
    } | null>(null);
    const rowMenuRef = useRef<HTMLDivElement | null>(null);
    const sidebarWidthRef = useRef(sidebarWidth);
    sidebarWidthRef.current = sidebarWidth;

    const openStatusTimerRef = useRef<number | undefined>(undefined);
    const lastRequestedPathRef = useRef<string>(defaultPath);
    const listRequestIdRef = useRef(0);
    const treeRequestIdRef = useRef(0);
    // `handleMessage` must exist before `useVSCodeMessages`; routing through a ref
    // lets it post responses without referencing the hook result before its
    // declaration.
    const postMessageRef = useRef<(message: WebviewMessage) => void>(() => {});

    const currentPathRef = useRef(currentPath);
    currentPathRef.current = currentPath;
    const selectedDeviceIdRef = useRef<string | null>(selectedDeviceId);
    selectedDeviceIdRef.current = selectedDeviceId;
    const rootRef = useRef(root);
    rootRef.current = root;
    const treeChildrenRef = useRef(treeChildren);
    treeChildrenRef.current = treeChildren;
    const treeLoadingRef = useRef(treeLoading);
    treeLoadingRef.current = treeLoading;
    const expandedRef = useRef(expanded);
    expandedRef.current = expanded;

    // Tracks the device whose location this webview currently represents. A
    // re-created webview keeps it, so the host's `device-selected` does not
    // reset the restored path. Picking another device still resets.
    const bootDeviceIdRef = useRef<string | null>(boot.deviceId ?? null);

    const bootHistory = useMemo(() => {
        const restored = (boot.history ?? []).map(normalizePath).filter(Boolean);
        return restored.length > 0 ? restored : [defaultPath];
    }, [boot, defaultPath]);
    const historyRef = useRef<string[]>(bootHistory);
    const [historyIndex, setHistoryIndex] = useState(() => {
        const savedIndex =
            typeof boot.historyIndex === 'number' ? boot.historyIndex : bootHistory.length - 1;
        return Math.max(0, Math.min(bootHistory.length - 1, savedIndex));
    });

    const showPendingStatus = useCallback((message: string) => {
        if (openStatusTimerRef.current) {
            window.clearTimeout(openStatusTimerRef.current);
            openStatusTimerRef.current = undefined;
        }
        setOpenStatus({ level: 'info', message });
    }, []);

    const showTempStatus = useCallback(
        (status: { level: 'info' | 'success' | 'error'; message: string }) => {
            setOpenStatus(status);
            // Auto-clear after a short delay (avoid stacking timers)
            if (openStatusTimerRef.current) {
                window.clearTimeout(openStatusTimerRef.current);
            }
            openStatusTimerRef.current = window.setTimeout(() => {
                setOpenStatus(undefined);
                openStatusTimerRef.current = undefined;
            }, 2500);
        },
        []
    );

    const clearTree = useCallback(() => {
        treeChildrenRef.current = {};
        treeLoadingRef.current = {};
        setTreeChildren({});
        setTreeLoading({});
        setTreeErrors({});
    }, []);

    const dropTreeSubtree = useCallback((rootPath: string) => {
        const root = normalizePath(rootPath);
        setExpanded((prev) => {
            const next = new Set(prev);
            let changed = false;
            for (const p of next) {
                if (p === root || p.startsWith(`${root}/`)) {
                    next.delete(p);
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
        treeChildrenRef.current = stripTreePaths(treeChildrenRef.current, root);
        setTreeChildren((prev) => stripTreePaths(prev, root));
        treeLoadingRef.current = stripTreePaths(treeLoadingRef.current, root);
        setTreeLoading((prev) => stripTreePaths(prev, root));
        setTreeErrors((prev) => stripTreePaths(prev, root));
    }, []);

    const handleMessage = useCallback(
        (message: ExtensionMessage) => {
            switch (message.type) {
                case 'device-list':
                    setDevices(message.devices);
                    break;
                case 'wireless-connect-result':
                    setWirelessBusy(false);
                    setWirelessMessage(message.message);
                    if (message.success && message.ip) {
                        setWirelessIp(message.ip);
                    }
                    break;
                case 'device-selected': {
                    // The host re-announces the device after a webview reload.
                    // Keep the restored path/tree when it is the same device;
                    // only a real device switch starts over at the default path.
                    const sameDevice =
                        bootDeviceIdRef.current !== null &&
                        bootDeviceIdRef.current === message.deviceId;
                    bootDeviceIdRef.current = message.deviceId;
                    setSelectedDeviceId(message.deviceId);
                    if (sameDevice) {
                        break;
                    }
                    setRoot(false);
                    setRootChecking(false);
                    setExpanded(new Set());
                    clearTree();
                    historyRef.current = [defaultPath];
                    setHistoryIndex(0);
                    setCurrentPath(defaultPath);
                    break;
                }
                case 'fm-dir':
                    if (
                        message.requestId !== undefined &&
                        message.requestId !== listRequestIdRef.current
                    ) {
                        break;
                    }
                    if (message.root !== undefined && message.root !== rootRef.current) {
                        break;
                    }
                    setLoading(false);
                    setError(undefined);
                    setEntries(message.entries);
                    setCurrentPath(normalizePath(message.path));
                    break;
                case 'fm-tree': {
                    if (message.root !== undefined && message.root !== rootRef.current) {
                        break;
                    }
                    if (
                        message.deviceId &&
                        selectedDeviceIdRef.current &&
                        message.deviceId !== selectedDeviceIdRef.current
                    ) {
                        break;
                    }
                    const p = normalizePath(message.path);
                    treeLoadingRef.current = { ...treeLoadingRef.current, [p]: false };
                    setTreeLoading((prev) => ({ ...prev, [p]: false }));
                    setTreeErrors((prev) => {
                        const next = { ...prev };
                        if (message.error) next[p] = message.error;
                        else delete next[p];
                        return next;
                    });
                    if (!message.error) {
                        treeChildrenRef.current = {
                            ...treeChildrenRef.current,
                            [p]: message.entries,
                        };
                        setTreeChildren((prev) => ({ ...prev, [p]: message.entries }));
                    }
                    break;
                }
                case 'fm-root-status':
                    if (
                        message.deviceId &&
                        selectedDeviceIdRef.current &&
                        message.deviceId !== selectedDeviceIdRef.current
                    ) {
                        break;
                    }
                    setRootChecking(false);
                    if (message.available) {
                        clearTree();
                        setRoot(true);
                        showTempStatus({ level: 'success', message: t('Root enabled') });
                    } else {
                        setRoot(false);
                        showTempStatus({
                            level: 'error',
                            message:
                                message.message ??
                                t('Root access is not available on this device.'),
                        });
                    }
                    break;
                case 'fm-operation-started':
                    showPendingStatus(
                        message.operation === 'import' ? t('Importing…') : t('Exporting…')
                    );
                    break;
                case 'error':
                    if (
                        message.requestId !== undefined &&
                        message.requestId !== listRequestIdRef.current
                    ) {
                        break;
                    }
                    setLoading(false);
                    setError(message.message);
                    break;
                case 'fm-open-result':
                    showTempStatus({
                        level: message.success ? 'success' : 'error',
                        message: message.message,
                    });
                    break;
                case 'fm-delete-result':
                    showTempStatus({
                        level: message.success ? 'success' : 'error',
                        message: message.success ? t('Deleted.') : message.message,
                    });
                    if (message.success) {
                        setRefreshSeq((s) => s + 1);
                        const p = normalizePath(currentPathRef.current);
                        if (expandedRef.current.has(p)) {
                            postMessageRef.current({
                                command: 'fm-list-tree',
                                path: p,
                                deviceId: selectedDeviceIdRef.current ?? undefined,
                                root: rootRef.current,
                            });
                        }
                    }
                    break;
                case 'fm-duplicate-result':
                    showTempStatus({
                        level: message.success ? 'success' : 'error',
                        message: message.message,
                    });
                    if (message.success) {
                        setRefreshSeq((s) => s + 1);
                        const p = normalizePath(currentPathRef.current);
                        if (expandedRef.current.has(p)) {
                            postMessageRef.current({
                                command: 'fm-list-tree',
                                path: p,
                                deviceId: selectedDeviceIdRef.current ?? undefined,
                                root: rootRef.current,
                            });
                        }
                    }
                    break;
                case 'fm-rename-result': {
                    setRenaming(false);
                    if (!message.success) {
                        setRenameError(message.message);
                        break;
                    }
                    setRenameEntry(null);
                    setRenameDraft('');
                    setRenameError(undefined);
                    showTempStatus({ level: 'success', message: message.message });

                    const oldPath = message.oldPath ? normalizePath(message.oldPath) : undefined;
                    const newPath = message.path ? normalizePath(message.path) : undefined;
                    if (oldPath) {
                        dropTreeSubtree(oldPath);
                        const cp = normalizePath(currentPathRef.current);
                        if (cp === oldPath || cp.startsWith(`${oldPath}/`)) {
                            setCurrentPath(
                                normalizePath(newPath ? newPath + cp.slice(oldPath.length) : cp)
                            );
                        } else {
                            // Refresh the parent's tree children so the renamed
                            // entry shows up under its new name.
                            const parent = parentPath(oldPath);
                            if (expandedRef.current.has(parent)) {
                                postMessageRef.current({
                                    command: 'fm-list-tree',
                                    path: parent,
                                    deviceId: selectedDeviceIdRef.current ?? undefined,
                                    root: rootRef.current,
                                });
                            }
                        }
                    }
                    setRefreshSeq((s) => s + 1);
                    break;
                }
                case 'fm-export-result':
                    if (message.cancelled) {
                        setOpenStatus(undefined);
                    } else {
                        showTempStatus({
                            level: message.success ? 'success' : 'error',
                            message: message.message,
                        });
                    }
                    break;
                case 'fm-import-result':
                    if (message.cancelled) {
                        setOpenStatus(undefined);
                    } else {
                        showTempStatus({
                            level: message.success ? 'success' : 'error',
                            message: message.message,
                        });
                    }
                    if (message.success) {
                        setRefreshSeq((s) => s + 1);
                        const p = normalizePath(currentPathRef.current);
                        if (expandedRef.current.has(p)) {
                            postMessageRef.current({
                                command: 'fm-list-tree',
                                path: p,
                                deviceId: selectedDeviceIdRef.current ?? undefined,
                                root: rootRef.current,
                            });
                        }
                    }
                    break;
                default:
                    break;
            }
        },
        [clearTree, defaultPath, dropTreeSubtree, showPendingStatus, showTempStatus]
    );

    const { postMessage } = useVSCodeMessages(handleMessage);
    postMessageRef.current = postMessage;

    const handleSelectDeviceFromPicker = useCallback(
        (id: string) => postMessage({ command: 'select-device', deviceId: id }),
        [postMessage]
    );

    const handleRefreshDeviceList = useCallback(
        () => postMessage({ command: 'get-device-list' }),
        [postMessage]
    );

    const handleConnectWireless = useCallback(
        (ip: string) => {
            const value = ip.trim();
            if (!value) return;
            setWirelessBusy(true);
            setWirelessMessage('');
            postMessage({ command: 'connect-wireless', ip: value });
        },
        [postMessage]
    );

    const requestList = useCallback(
        (pathToList: string) => {
            const p = normalizePath(pathToList);
            const requestId = ++listRequestIdRef.current;
            lastRequestedPathRef.current = p;
            setLoading(true);
            setError(undefined);
            postMessage({
                command: 'fm-list-dir',
                path: p,
                deviceId: selectedDeviceId ?? undefined,
                root,
                requestId,
            });
        },
        [postMessage, root, selectedDeviceId]
    );

    const requestTree = useCallback(
        (pathToList: string) => {
            const p = normalizePath(pathToList);
            if (treeLoadingRef.current[p]) return;
            treeLoadingRef.current = { ...treeLoadingRef.current, [p]: true };
            setTreeLoading((prev) => ({ ...prev, [p]: true }));
            setTreeErrors((prev) => {
                if (!(p in prev)) return prev;
                const next = { ...prev };
                delete next[p];
                return next;
            });
            postMessage({
                command: 'fm-list-tree',
                path: p,
                deviceId: selectedDeviceId ?? undefined,
                root,
                requestId: ++treeRequestIdRef.current,
            });
        },
        [postMessage, root, selectedDeviceId]
    );

    useEffect(() => {
        // Trigger a first device list fetch (ready already happens too, but this is cheap and keeps behavior consistent).
        postMessage({ command: 'get-device-list' });
    }, [postMessage]);

    // (Re)load directory when device, path, root mode or refresh counter changes.
    useEffect(() => {
        if (!selectedDeviceId) return;
        requestList(currentPath);
    }, [selectedDeviceId, currentPath, requestList, refreshSeq]);

    // Fetch children for every expanded node that is missing from the cache.
    useEffect(() => {
        if (!selectedDeviceId) return;
        for (const p of expanded) {
            if (!treeChildrenRef.current[p] && !treeLoadingRef.current[p]) {
                requestTree(p);
            }
        }
    }, [expanded, selectedDeviceId, root, requestTree]);

    useEffect(() => {
        setAddressDraft(currentPath);
    }, [currentPath]);

    // Persist the browsing session for both reload paths: `setState` covers a
    // hidden tab whose DOM is destroyed, and `fm-save-state` lets the host
    // restore the same location after the panel is closed and reopened.
    useEffect(() => {
        const path = normalizePath(currentPath);
        const expandedPaths = Array.from(expanded);
        const state: PersistedUiState = {
            deviceId: selectedDeviceId,
            currentPath: path,
            root,
            expanded: expandedPaths,
            sortKey,
            sortDir,
            history: historyRef.current,
            historyIndex,
        };
        try {
            vscode.setState(state);
        } catch {
            // Persistence is best-effort; browsing still works without it.
        }
        if (!selectedDeviceId) return;
        postMessage({
            command: 'fm-save-state',
            deviceId: selectedDeviceId,
            path,
            root,
            expanded: expandedPaths,
            sortKey,
            sortDir,
        });
    }, [
        selectedDeviceId,
        currentPath,
        root,
        expanded,
        sortKey,
        sortDir,
        historyIndex,
        postMessage,
    ]);

    const treeRoots = useMemo<DeviceFsEntry[]>(
        () => [
            { name: t('Root'), path: '/', isDir: true },
            { name: t('Internal storage'), path: '/sdcard', isDir: true },
        ],
        []
    );

    const filteredEntries = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = (
            q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : entries
        ).slice();

        list.sort((a, b) => {
            // Directories always lead the list, matching Explorer's default.
            if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
            let cmp = 0;
            if (sortKey === 'name') {
                cmp = a.name.localeCompare(b.name, undefined, {
                    numeric: true,
                    sensitivity: 'base',
                });
            } else if (sortKey === 'mtime') {
                cmp = (a.mtime ?? 0) - (b.mtime ?? 0);
            } else {
                cmp = (a.size ?? -1) - (b.size ?? -1);
            }
            return cmp * sortDir;
        });
        return list;
    }, [entries, query, sortDir, sortKey]);

    const navigateTo = useCallback(
        (target: string, recordHistory = true) => {
            const next = normalizePath(target);
            if (next === normalizePath(currentPath)) {
                setRefreshSeq((s) => s + 1);
                return;
            }

            if (recordHistory) {
                const list = [...historyRef.current.slice(0, historyIndex + 1), next];
                historyRef.current = list;
                setHistoryIndex(list.length - 1);
            }

            setCurrentPath(next);
            if (!selectedDeviceId) {
                setEntries([]);
                setError(t('Select a device to browse files.'));
            }
        },
        [currentPath, historyIndex, selectedDeviceId]
    );

    const goHistory = useCallback(
        (delta: number) => {
            const nextIndex = historyIndex + delta;
            if (nextIndex < 0 || nextIndex >= historyRef.current.length) return;
            setHistoryIndex(nextIndex);
            setCurrentPath(normalizePath(historyRef.current[nextIndex]));
        },
        [historyIndex]
    );

    const toggleExpand = useCallback((p: string) => {
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(p)) next.delete(p);
            else next.add(p);
            return next;
        });
    }, []);

    const applySidebarWidth = useCallback((value: number) => {
        const next = clampSidebarWidth(value);
        sidebarWidthRef.current = next;
        setSidebarWidth(next);
    }, []);

    const startSidebarResize = useCallback(
        (e: ReactPointerEvent<HTMLDivElement>) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const startX = e.clientX;
            const startWidth = sidebarWidthRef.current;
            setResizingSidebar(true);

            const onMove = (ev: PointerEvent) => {
                applySidebarWidth(startWidth + (ev.clientX - startX));
            };
            const onEnd = () => {
                setResizingSidebar(false);
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onEnd);
                window.removeEventListener('pointercancel', onEnd);
            };

            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onEnd);
            window.addEventListener('pointercancel', onEnd);
        },
        [applySidebarWidth]
    );

    const resetSidebarWidth = useCallback(() => {
        applySidebarWidth(SIDEBAR_DEFAULT_WIDTH);
    }, [applySidebarWidth]);

    // Persist the chosen split width and keep it valid when the panel is resized.
    useEffect(() => {
        try {
            window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarWidth));
        } catch {
            // localStorage can be unavailable; the width still works for this session.
        }
    }, [sidebarWidth]);

    useEffect(() => {
        const onWindowResize = () => applySidebarWidth(sidebarWidthRef.current);
        window.addEventListener('resize', onWindowResize);
        return () => window.removeEventListener('resize', onWindowResize);
    }, [applySidebarWidth]);

    const toggleRoot = useCallback(() => {
        if (!selectedDeviceId) {
            showTempStatus({ level: 'error', message: t('Select a device first.') });
            return;
        }
        if (root) {
            setRoot(false);
            clearTree();
            return;
        }
        if (rootChecking) return;
        setRootChecking(true);
        showPendingStatus(t('Requesting root access…'));
        postMessage({ command: 'fm-check-root', deviceId: selectedDeviceId });
    }, [
        clearTree,
        postMessage,
        root,
        rootChecking,
        selectedDeviceId,
        showPendingStatus,
        showTempStatus,
    ]);

    const handleOpenEntry = useCallback(
        (entry: DeviceFsEntry) => {
            if (entry.isDir) {
                navigateTo(entry.path);
                return;
            }

            if (!selectedDeviceId) {
                showTempStatus({ level: 'error', message: t('Select a device first.') });
                return;
            }

            showPendingStatus(t('Opening…'));
            postMessage({
                command: 'fm-open-file',
                path: entry.path,
                deviceId: selectedDeviceId,
                root,
            });
        },
        [navigateTo, postMessage, root, selectedDeviceId, showPendingStatus, showTempStatus]
    );

    const handleCopyPath = useCallback(
        async (p: string) => {
            const ok = await copyToClipboard(p);
            showTempStatus({
                level: ok ? 'success' : 'error',
                message: ok ? t('Path copied') : t('Copy failed'),
            });
        },
        [showTempStatus]
    );

    const handleDeleteEntry = useCallback(
        (entry: DeviceFsEntry) => {
            if (!selectedDeviceId) {
                showTempStatus({ level: 'error', message: t('Select a device first.') });
                return;
            }
            // VS Code webviews can block/suppress native confirm dialogs; use an in-app confirm instead.
            setDeleteConfirmEntry(entry);
        },
        [selectedDeviceId, showTempStatus]
    );

    const openRenameDialog = useCallback(
        (entry: DeviceFsEntry) => {
            if (!selectedDeviceId) {
                showTempStatus({ level: 'error', message: t('Select a device first.') });
                return;
            }
            setRenameEntry(entry);
            setRenameDraft(entry.name);
            setRenameError(undefined);
            setRenaming(false);
        },
        [selectedDeviceId, showTempStatus]
    );

    const closeRenameDialog = useCallback(() => {
        if (renaming) return;
        setRenameEntry(null);
        setRenameDraft('');
        setRenameError(undefined);
    }, [renaming]);

    const submitRename = useCallback(() => {
        if (!renameEntry || !selectedDeviceId || renaming) return;
        const name = renameDraft.trim();
        if (!name) {
            setRenameError(t('Name cannot be empty.'));
            return;
        }
        if (name === '.' || name === '..' || /[\\/]/.test(name) || name.includes('\0')) {
            setRenameError(t('Invalid file name.'));
            return;
        }
        if (name === renameEntry.name) {
            closeRenameDialog();
            return;
        }
        setRenameError(undefined);
        setRenaming(true);
        postMessage({
            command: 'fm-rename',
            path: renameEntry.path,
            name,
            deviceId: selectedDeviceId,
            root,
        });
    }, [
        closeRenameDialog,
        postMessage,
        renameDraft,
        renameEntry,
        renaming,
        root,
        selectedDeviceId,
    ]);

    const handleExportEntry = useCallback(
        (entry: DeviceFsEntry) => {
            if (!selectedDeviceId) {
                showTempStatus({ level: 'error', message: t('Select a device first.') });
                return;
            }
            postMessage({
                command: 'fm-export',
                path: entry.path,
                isDir: entry.isDir,
                deviceId: selectedDeviceId,
                root,
            });
        },
        [postMessage, root, selectedDeviceId, showTempStatus]
    );

    const handleDuplicateEntry = useCallback(
        (entry: DeviceFsEntry) => {
            if (!selectedDeviceId) {
                showTempStatus({ level: 'error', message: t('Select a device first.') });
                return;
            }
            showPendingStatus(t('Duplicating…'));
            postMessage({
                command: 'fm-duplicate',
                path: entry.path,
                isDir: entry.isDir,
                deviceId: selectedDeviceId,
                root,
            });
        },
        [postMessage, root, selectedDeviceId, showPendingStatus, showTempStatus]
    );

    const closeTransfer = useCallback(() => {
        setTransferMode(null);
        setTransferError(undefined);
    }, []);

    const openTransfer = useCallback(
        (mode: 'import' | 'export') => {
            if (!selectedDeviceId) {
                showTempStatus({ level: 'error', message: t('Select a device first.') });
                return;
            }
            setTransferMode(mode);
            setTransferError(undefined);
            const folder = currentPath.endsWith('/') ? currentPath : `${currentPath}/`;
            setTransferRemoteDir(folder);
            setTransferRemotePaths(currentPath);
            setTransferLocalPaths(readStoredText(QUICK_IMPORT_LOCAL_KEY));
            setTransferLocalTarget(readStoredText(QUICK_EXPORT_TARGET_KEY));
        },
        [currentPath, selectedDeviceId, showTempStatus]
    );

    const submitQuickImport = useCallback(() => {
        if (!selectedDeviceId) return;
        const localPaths = transferLocalPaths
            .split(/\r?\n/)
            .map((line) => stripInvisible(line).trim())
            .filter(Boolean);
        const target = stripInvisible(transferRemoteDir).trim();
        if (localPaths.length === 0) {
            setTransferError(t('Enter at least one local path.'));
            return;
        }
        if (!target.startsWith('/') || /^\/[A-Za-z]:[\\/]/.test(target)) {
            setTransferError(t('Device path must start with "/", e.g. /sdcard/Download.'));
            return;
        }
        writeStoredText(QUICK_IMPORT_LOCAL_KEY, localPaths.join('\n'));
        closeTransfer();
        postMessage({
            command: 'fm-quick-import',
            deviceId: selectedDeviceId,
            root,
            remoteDir: target,
            localPaths,
        });
    }, [closeTransfer, postMessage, root, selectedDeviceId, transferLocalPaths, transferRemoteDir]);

    const submitQuickExport = useCallback(() => {
        if (!selectedDeviceId) return;
        const remotePaths = transferRemotePaths
            .split(/\r?\n/)
            .map((line) => stripInvisible(line).trim())
            .filter(Boolean);
        const localTarget = stripInvisible(transferLocalTarget).trim();
        if (remotePaths.length === 0) {
            setTransferError(t('Enter at least one device path.'));
            return;
        }
        if (
            !remotePaths.every(
                (remotePath) => remotePath.startsWith('/') && !/^\/[A-Za-z]:[\\/]/.test(remotePath)
            )
        ) {
            setTransferError(t('Device path must start with "/", e.g. /sdcard/Download.'));
            return;
        }
        if (!localTarget) {
            setTransferError(t('Enter the local destination path.'));
            return;
        }
        writeStoredText(QUICK_EXPORT_TARGET_KEY, localTarget);
        closeTransfer();
        postMessage({
            command: 'fm-quick-export',
            deviceId: selectedDeviceId,
            root,
            remotePaths,
            localTarget,
        });
    }, [
        closeTransfer,
        postMessage,
        root,
        selectedDeviceId,
        transferLocalTarget,
        transferRemotePaths,
    ]);

    const browseImport = useCallback(
        (mode: 'files' | 'folder') => {
            if (!selectedDeviceId) return;
            const target = stripInvisible(transferRemoteDir).trim();
            if (!target.startsWith('/') || /^\/[A-Za-z]:[\\/]/.test(target)) {
                setTransferError(t('Device path must start with "/", e.g. /sdcard/Download.'));
                return;
            }
            closeTransfer();
            postMessage({
                command: 'fm-import',
                path: target,
                deviceId: selectedDeviceId,
                root,
                mode,
            });
        },
        [closeTransfer, postMessage, root, selectedDeviceId, transferRemoteDir]
    );

    const openRowMenu = useCallback((entry: DeviceFsEntry, clientX: number, clientY: number) => {
        // Estimated menu size is enough to keep it inside the viewport; the real
        // size is close because rows are single-line.
        const menuWidth = 208;
        const menuHeight = 236;
        const x = Math.max(8, Math.min(clientX, window.innerWidth - menuWidth - 8));
        const y = Math.max(8, Math.min(clientY, window.innerHeight - menuHeight - 8));
        setRowMenu({ entry, x, y });
    }, []);

    useEffect(() => {
        if (!rowMenu) return;
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target;
            if (target instanceof Node && rowMenuRef.current?.contains(target)) return;
            setRowMenu(null);
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                setRowMenu(null);
            }
        };
        const onDismiss = () => setRowMenu(null);
        // Capture phase so clicking another row closes the menu before it opens.
        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('resize', onDismiss);
        window.addEventListener('scroll', onDismiss, true);
        return () => {
            window.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('resize', onDismiss);
            window.removeEventListener('scroll', onDismiss, true);
        };
    }, [rowMenu]);

    const runRowMenuAction = useCallback(
        (action: (entry: DeviceFsEntry) => void) => {
            if (!rowMenu) return;
            const entry = rowMenu.entry;
            setRowMenu(null);
            action(entry);
        },
        [rowMenu]
    );

    const canGoUp = normalizePath(currentPath) !== '/';
    const canGoBack = historyIndex > 0;
    const canGoForward = historyIndex < historyRef.current.length - 1;

    const confirmDelete = useCallback(() => {
        if (!deleteConfirmEntry || !selectedDeviceId) return;
        const entry = deleteConfirmEntry;
        setDeleteConfirmEntry(null);
        showPendingStatus(t('Deleting…'));
        postMessage({
            command: 'fm-delete',
            path: entry.path,
            isDir: entry.isDir,
            deviceId: selectedDeviceId,
            root,
        });
    }, [deleteConfirmEntry, postMessage, root, selectedDeviceId, showPendingStatus]);

    const cancelDelete = useCallback(() => {
        setDeleteConfirmEntry(null);
    }, []);

    useEffect(() => {
        if (!deleteConfirmEntry) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                cancelDelete();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [cancelDelete, deleteConfirmEntry]);

    useEffect(() => {
        if (!renameEntry) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeRenameDialog();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [closeRenameDialog, renameEntry]);

    useEffect(() => {
        if (!transferMode) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeTransfer();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [closeTransfer, transferMode]);

    const changeSort = useCallback(
        (key: SortKey) => {
            if (sortKey === key) {
                setSortDir((dir) => (dir === 1 ? -1 : 1));
            } else {
                setSortKey(key);
                setSortDir(1);
            }
        },
        [sortKey]
    );

    return (
        <div className={`fm-root ${resizingSidebar ? 'resizing' : ''}`}>
            {deleteConfirmEntry && (
                <div
                    className="fm-modal-overlay"
                    role="dialog"
                    aria-modal="true"
                    aria-label={t('Confirm delete')}
                    onMouseDown={(e) => {
                        // click outside closes
                        if (e.target === e.currentTarget) cancelDelete();
                    }}
                >
                    <div className="fm-modal" role="document">
                        <div className="fm-modal-title">
                            {deleteConfirmEntry.isDir ? t('Delete folder?') : t('Delete file?')}
                        </div>
                        <div className="fm-modal-body">
                            {deleteConfirmEntry.isDir
                                ? t(
                                      'This will permanently delete folder {0} and all of its contents from the device.',
                                      deleteConfirmEntry.name
                                  )
                                : t(
                                      'This will permanently delete {0} from the device.',
                                      deleteConfirmEntry.name
                                  )}
                        </div>
                        <div className="fm-modal-actions">
                            <button
                                className="fm-btn focus-ring"
                                onClick={cancelDelete}
                                type="button"
                            >
                                {t('Cancel')}
                            </button>
                            <button
                                className="fm-btn danger focus-ring"
                                onClick={confirmDelete}
                                type="button"
                            >
                                {t('Delete')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {renameEntry && (
                <div
                    className="fm-modal-overlay"
                    role="dialog"
                    aria-modal="true"
                    aria-label={t('Rename')}
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget) closeRenameDialog();
                    }}
                >
                    <form
                        className="fm-modal"
                        role="document"
                        onSubmit={(e) => {
                            e.preventDefault();
                            submitRename();
                        }}
                    >
                        <div className="fm-modal-title">
                            {renameEntry.isDir ? t('Rename folder') : t('Rename file')}
                        </div>
                        <div className="fm-modal-body fm-rename-source">{renameEntry.path}</div>
                        <label className="fm-rename-label" htmlFor="fm-rename-input">
                            {t('New name')}
                        </label>
                        <input
                            id="fm-rename-input"
                            className="fm-rename-input focus-ring"
                            value={renameDraft}
                            onChange={(e) => {
                                setRenameDraft(e.target.value);
                                if (renameError) setRenameError(undefined);
                            }}
                            onFocus={(e) => e.currentTarget.select()}
                            spellCheck={false}
                            autoComplete="off"
                            autoFocus
                            aria-label={t('New name')}
                            aria-invalid={renameError ? true : undefined}
                            disabled={renaming}
                        />
                        {renameError && (
                            <div className="fm-modal-error" role="alert">
                                {renameError}
                            </div>
                        )}
                        <div className="fm-modal-actions">
                            <button
                                className="fm-btn focus-ring"
                                onClick={closeRenameDialog}
                                disabled={renaming}
                                type="button"
                            >
                                {t('Cancel')}
                            </button>
                            <button
                                className="fm-btn primary focus-ring"
                                type="submit"
                                disabled={renaming || !renameDraft.trim()}
                            >
                                {renaming ? (
                                    <Loader2 size={13} className="icon-spin" />
                                ) : (
                                    <Pencil size={13} />
                                )}
                                {t('Rename')}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {transferMode && (
                <div
                    className="fm-modal-overlay"
                    role="dialog"
                    aria-modal="true"
                    aria-label={t('Quick import / export')}
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget) closeTransfer();
                    }}
                >
                    <div className="fm-modal fm-transfer-modal" role="document">
                        <div className="fm-modal-title">{t('Quick import / export')}</div>
                        <div className="fm-transfer-tabs" role="tablist">
                            <button
                                type="button"
                                role="tab"
                                aria-selected={transferMode === 'import'}
                                className={`fm-transfer-tab${
                                    transferMode === 'import' ? ' active' : ''
                                }`}
                                onClick={() => {
                                    setTransferMode('import');
                                    setTransferError(undefined);
                                }}
                            >
                                {t('Import to device')}
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={transferMode === 'export'}
                                className={`fm-transfer-tab${
                                    transferMode === 'export' ? ' active' : ''
                                }`}
                                onClick={() => {
                                    setTransferMode('export');
                                    setTransferError(undefined);
                                }}
                            >
                                {t('Export to computer')}
                            </button>
                        </div>

                        {transferMode === 'import' ? (
                            <>
                                <label
                                    className="fm-rename-label"
                                    htmlFor="fm-transfer-local-paths"
                                >
                                    {t('Local paths (one per line)')}
                                </label>
                                <textarea
                                    id="fm-transfer-local-paths"
                                    className="fm-transfer-textarea focus-ring"
                                    value={transferLocalPaths}
                                    onChange={(e) => {
                                        setTransferLocalPaths(e.target.value);
                                        if (transferError) setTransferError(undefined);
                                    }}
                                    placeholder={'D:\\picture\\cat.jpg\nD:\\folder'}
                                    spellCheck={false}
                                    rows={4}
                                />

                                <label className="fm-rename-label" htmlFor="fm-transfer-remote-dir">
                                    {t('Device destination')}
                                </label>
                                <input
                                    id="fm-transfer-remote-dir"
                                    className="fm-rename-input focus-ring"
                                    value={transferRemoteDir}
                                    onChange={(e) => {
                                        setTransferRemoteDir(e.target.value);
                                        if (transferError) setTransferError(undefined);
                                    }}
                                    placeholder="/sdcard/Download/new-name.jpg"
                                    spellCheck={false}
                                    autoComplete="off"
                                />
                                <div className="fm-transfer-hint">
                                    {t(
                                        'A trailing "/" imports into that folder. An existing folder without it also imports into the folder; otherwise the path is the new name (single item).'
                                    )}
                                </div>

                                {transferError && (
                                    <div className="fm-modal-error" role="alert">
                                        {transferError}
                                    </div>
                                )}

                                <div className="fm-modal-actions fm-transfer-actions">
                                    <button
                                        type="button"
                                        className="fm-btn focus-ring"
                                        onClick={() => browseImport('files')}
                                    >
                                        {t('Browse files…')}
                                    </button>
                                    <button
                                        type="button"
                                        className="fm-btn focus-ring"
                                        onClick={() => browseImport('folder')}
                                    >
                                        {t('Browse folder…')}
                                    </button>
                                    <span className="fm-transfer-spacer" />
                                    <button
                                        type="button"
                                        className="fm-btn focus-ring"
                                        onClick={closeTransfer}
                                    >
                                        {t('Cancel')}
                                    </button>
                                    <button
                                        type="button"
                                        className="fm-btn primary focus-ring"
                                        onClick={submitQuickImport}
                                    >
                                        <Upload size={13} />
                                        {t('Import')}
                                    </button>
                                </div>
                            </>
                        ) : (
                            <>
                                <label
                                    className="fm-rename-label"
                                    htmlFor="fm-transfer-remote-paths"
                                >
                                    {t('Device paths (one per line)')}
                                </label>
                                <textarea
                                    id="fm-transfer-remote-paths"
                                    className="fm-transfer-textarea focus-ring"
                                    value={transferRemotePaths}
                                    onChange={(e) => {
                                        setTransferRemotePaths(e.target.value);
                                        if (transferError) setTransferError(undefined);
                                    }}
                                    placeholder={'/sdcard/Download/photo.jpg\n/sdcard/DCIM'}
                                    spellCheck={false}
                                    rows={4}
                                />

                                <label
                                    className="fm-rename-label"
                                    htmlFor="fm-transfer-local-target"
                                >
                                    {t('Local destination (folder or new name)')}
                                </label>
                                <input
                                    id="fm-transfer-local-target"
                                    className="fm-rename-input focus-ring"
                                    value={transferLocalTarget}
                                    onChange={(e) => {
                                        setTransferLocalTarget(e.target.value);
                                        if (transferError) setTransferError(undefined);
                                    }}
                                    placeholder={'D:\\Download\\new-name.jpg'}
                                    spellCheck={false}
                                    autoComplete="off"
                                />
                                <div className="fm-transfer-hint">
                                    {t(
                                        'Absolute path. A trailing separator keeps the original name; otherwise the path is the new name (single item).'
                                    )}
                                </div>

                                {transferError && (
                                    <div className="fm-modal-error" role="alert">
                                        {transferError}
                                    </div>
                                )}

                                <div className="fm-modal-actions">
                                    <button
                                        type="button"
                                        className="fm-btn focus-ring"
                                        onClick={closeTransfer}
                                    >
                                        {t('Cancel')}
                                    </button>
                                    <button
                                        type="button"
                                        className="fm-btn primary focus-ring"
                                        onClick={submitQuickExport}
                                    >
                                        <Download size={13} />
                                        {t('Export')}
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            <div className={`fm-topbar${headerCollapsed ? ' compact' : ''}`}>
                <div className="fm-title">
                    <div className="fm-title-badge">
                        <FolderTree size={15} />
                    </div>
                    {!headerCollapsed && (
                        <div className="fm-title-text">
                            <div className="fm-title-primary">{t('Device File Manager')}</div>
                            <div className="fm-title-secondary">
                                {t('Browse folders on your connected Android device')}
                            </div>
                        </div>
                    )}
                </div>

                <div className="fm-topbar-right">
                    <button
                        className="btn-icon focus-ring"
                        title={headerCollapsed ? t('Expand') : t('Collapse')}
                        aria-expanded={!headerCollapsed}
                        onClick={() => setHeaderCollapsed((value) => !value)}
                        type="button"
                    >
                        {headerCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                    </button>
                    <DeviceSelector
                        devices={devices}
                        selectedDeviceId={selectedDeviceId}
                        dropdownPlacement="down"
                        onSelectDevice={handleSelectDeviceFromPicker}
                        onRefresh={handleRefreshDeviceList}
                        wirelessIp={wirelessIp}
                        onWirelessIpChange={setWirelessIp}
                        onConnectWireless={handleConnectWireless}
                        wirelessBusy={wirelessBusy}
                        wirelessMessage={wirelessMessage}
                    />
                    <button
                        className="fm-icon-btn focus-ring"
                        title={t('Refresh')}
                        onClick={() => requestList(currentPath)}
                        disabled={!selectedDeviceId || loading}
                        type="button"
                    >
                        <RefreshCw size={14} className={loading ? 'icon-spin' : ''} />
                    </button>
                </div>
            </div>

            <div className="fm-body">
                <aside className="fm-sidebar" style={{ width: sidebarWidth }}>
                    <div className="fm-sidebar-header">
                        <span className="fm-sidebar-title">{t('File tree')}</span>
                        <button
                            className="fm-icon-btn fm-icon-btn-sm focus-ring"
                            title={t('Refresh file tree')}
                            onClick={() => {
                                clearTree();
                                setExpanded((prev) => new Set(prev));
                            }}
                            disabled={!selectedDeviceId}
                            type="button"
                        >
                            <RefreshCw size={12} />
                        </button>
                    </div>

                    <div className="fm-tree" role="tree">
                        {treeRoots.map((entry) => (
                            <TreeNode
                                key={entry.path}
                                entry={entry}
                                depth={0}
                                expanded={expanded}
                                children={treeChildren}
                                loading={treeLoading}
                                errors={treeErrors}
                                currentPath={currentPath}
                                onToggle={toggleExpand}
                                onNavigate={navigateTo}
                            />
                        ))}
                    </div>

                    <div className="fm-sidebar-hint">
                        {selectedDeviceId ? (
                            <>
                                <div className="fm-hint-label">{t('Device')}</div>
                                <div className="fm-hint-value">{selectedDeviceId}</div>
                            </>
                        ) : (
                            <>
                                <div className="fm-hint-label">{t('No device selected')}</div>
                                <div className="fm-hint-value">
                                    {t('Connect a device and pick it from the dropdown.')}
                                </div>
                            </>
                        )}
                    </div>
                </aside>

                <div
                    className="fm-splitter focus-ring"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={t('Resize sidebar')}
                    aria-valuenow={sidebarWidth}
                    aria-valuemin={SIDEBAR_MIN_WIDTH}
                    aria-valuemax={maxSidebarWidth()}
                    title={`${t('Resize sidebar')} · ${t('Reset sidebar width')}`}
                    tabIndex={0}
                    onPointerDown={startSidebarResize}
                    onDoubleClick={resetSidebarWidth}
                    onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            applySidebarWidth(sidebarWidthRef.current - (e.shiftKey ? 48 : 16));
                        } else if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            applySidebarWidth(sidebarWidthRef.current + (e.shiftKey ? 48 : 16));
                        } else if (e.key === 'Home') {
                            e.preventDefault();
                            applySidebarWidth(SIDEBAR_MIN_WIDTH);
                        } else if (e.key === 'End') {
                            e.preventDefault();
                            applySidebarWidth(maxSidebarWidth());
                        } else if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            resetSidebarWidth();
                        }
                    }}
                />

                <main className="fm-main">
                    <div className="fm-toolbar">
                        <div className="fm-nav-actions">
                            <button
                                className="fm-icon-btn focus-ring"
                                title={t('Back')}
                                onClick={() => goHistory(-1)}
                                disabled={!canGoBack}
                                type="button"
                            >
                                <ArrowLeft size={14} />
                            </button>
                            <button
                                className="fm-icon-btn focus-ring"
                                title={t('Forward')}
                                onClick={() => goHistory(1)}
                                disabled={!canGoForward}
                                type="button"
                            >
                                <ArrowRight size={14} />
                            </button>
                            <button
                                className="fm-icon-btn focus-ring"
                                title={t('Up')}
                                onClick={() => navigateTo(parentPath(currentPath))}
                                disabled={!selectedDeviceId || !canGoUp || loading}
                                type="button"
                            >
                                <ArrowUp size={14} />
                            </button>
                        </div>

                        <form
                            className="fm-address"
                            onSubmit={(e) => {
                                e.preventDefault();
                                navigateTo(addressDraft);
                            }}
                        >
                            <Folder size={14} className="fm-address-icon" />
                            <input
                                className="fm-address-input focus-ring"
                                value={addressDraft}
                                onChange={(e) => setAddressDraft(e.target.value)}
                                onFocus={(e) => e.currentTarget.select()}
                                spellCheck={false}
                                title={t('Go to path')}
                                aria-label={t('Go to path')}
                                disabled={!selectedDeviceId}
                            />
                            <button
                                className="fm-address-copy focus-ring"
                                type="button"
                                title={t('Copy path')}
                                aria-label={t('Copy path')}
                                onClick={() => void handleCopyPath(addressDraft)}
                                disabled={!selectedDeviceId}
                            >
                                <Link2 size={13} />
                            </button>
                        </form>

                        <div className="fm-search">
                            <Search size={14} />
                            <input
                                className="fm-search-input focus-ring"
                                placeholder={t('Search in folder…')}
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                            />
                        </div>

                        <button
                            className="fm-tool-btn focus-ring"
                            title={t('Quick import / export')}
                            onClick={() => openTransfer('import')}
                            disabled={!selectedDeviceId}
                            type="button"
                        >
                            <Upload size={14} />
                            <span>{t('Import')}</span>
                        </button>

                        <button
                            className={`fm-tool-btn root ${root ? 'active' : ''}`}
                            title={root ? t('Root enabled') : t('Root access')}
                            onClick={toggleRoot}
                            disabled={!selectedDeviceId || rootChecking}
                            type="button"
                        >
                            {rootChecking ? (
                                <Loader2 size={14} className="icon-spin" />
                            ) : root ? (
                                <ShieldCheck size={14} />
                            ) : (
                                <Shield size={14} />
                            )}
                            <span>{t('Root')}</span>
                        </button>
                    </div>

                    {error && (
                        <div className="fm-alert fm-alert-error">
                            <div className="fm-alert-title">{t('Couldn’t load folder')}</div>
                            <div className="fm-alert-body">{error}</div>
                            {!root && /permission denied/i.test(error) && (
                                <button
                                    className="fm-btn fm-alert-action focus-ring"
                                    onClick={toggleRoot}
                                    disabled={rootChecking}
                                    type="button"
                                >
                                    {rootChecking ? (
                                        <Loader2 size={12} className="icon-spin" />
                                    ) : (
                                        <Shield size={12} />
                                    )}
                                    {t('Enable Root access')}
                                </button>
                            )}
                        </div>
                    )}

                    {openStatus && (
                        <div className="fm-toast-overlay" aria-live="polite" aria-atomic="true">
                            <div
                                className={`fm-toast ${
                                    openStatus.level === 'error' ? 'error' : 'info'
                                }`}
                            >
                                <div className="fm-toast-row">
                                    <span className="fm-toast-icon">
                                        {openStatus.level === 'error' ? (
                                            <AlertTriangle size={16} />
                                        ) : openStatus.level === 'success' ? (
                                            <CheckCircle2 size={16} />
                                        ) : (
                                            <Loader2 size={16} className="icon-spin" />
                                        )}
                                    </span>
                                    <span className="fm-toast-text">{openStatus.message}</span>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="fm-table">
                        <div className="fm-table-head" role="row">
                            <span className="fm-cell-icon" />
                            <button
                                className="fm-sort-btn focus-ring"
                                onClick={() => changeSort('name')}
                                type="button"
                            >
                                {t('Name')}
                                {sortKey === 'name' ? (sortDir === 1 ? ' ↑' : ' ↓') : ''}
                            </button>
                            <button
                                className="fm-sort-btn fm-cell-modified focus-ring"
                                onClick={() => changeSort('mtime')}
                                type="button"
                            >
                                {t('Modified')}
                                {sortKey === 'mtime' ? (sortDir === 1 ? ' ↑' : ' ↓') : ''}
                            </button>
                            <button
                                className="fm-sort-btn focus-ring"
                                onClick={() => changeSort('size')}
                                type="button"
                            >
                                {t('Size')}
                                {sortKey === 'size' ? (sortDir === 1 ? ' ↑' : ' ↓') : ''}
                            </button>
                        </div>

                        <div className="fm-list" aria-label={t('Right-click for actions')}>
                            {loading && (
                                <div className="fm-empty">
                                    <div className="fm-empty-title">{t('Loading…')}</div>
                                    <div className="fm-empty-subtitle">
                                        {t('Fetching {0}', lastRequestedPathRef.current)}
                                    </div>
                                </div>
                            )}

                            {!loading && !error && filteredEntries.length === 0 && (
                                <div className="fm-empty">
                                    <div className="fm-empty-title">
                                        {query.trim() ? t('No matching files.') : t('No items')}
                                    </div>
                                    <div className="fm-empty-subtitle">
                                        {query.trim()
                                            ? t('Try a different search term.')
                                            : t('This folder is empty.')}
                                    </div>
                                </div>
                            )}

                            {!loading &&
                                filteredEntries.map((entry) => {
                                    const Icon = iconForEntry(entry);
                                    return (
                                        <div
                                            key={entry.path}
                                            className={`fm-row ${entry.isDir ? 'dir' : 'file'}`}
                                            onClick={() => handleOpenEntry(entry)}
                                            onContextMenu={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                openRowMenu(entry, e.clientX, e.clientY);
                                            }}
                                            title={entry.path}
                                            role="row"
                                            tabIndex={0}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    handleOpenEntry(entry);
                                                } else if (
                                                    e.key === 'ContextMenu' ||
                                                    (e.shiftKey && e.key === 'F10')
                                                ) {
                                                    e.preventDefault();
                                                    const rect =
                                                        e.currentTarget.getBoundingClientRect();
                                                    openRowMenu(
                                                        entry,
                                                        rect.left + 36,
                                                        rect.top + rect.height
                                                    );
                                                }
                                            }}
                                        >
                                            <span className="fm-row-icon">
                                                <Icon size={16} />
                                            </span>
                                            <span className="fm-row-name">{entry.name}</span>
                                            <span className="fm-cell-modified">
                                                {formatDate(entry.mtime)}
                                            </span>
                                            <span className="fm-cell-size">
                                                {entry.isDir ? '—' : formatSize(entry.size)}
                                            </span>
                                        </div>
                                    );
                                })}
                        </div>
                    </div>
                </main>
            </div>

            {rowMenu && (
                <div
                    ref={rowMenuRef}
                    className="fm-context-menu"
                    role="menu"
                    aria-label={rowMenu.entry.name}
                    style={{ left: rowMenu.x, top: rowMenu.y }}
                    onContextMenu={(e) => e.preventDefault()}
                >
                    <button
                        className="fm-context-item focus-ring"
                        role="menuitem"
                        type="button"
                        autoFocus
                        onClick={() => runRowMenuAction(handleOpenEntry)}
                    >
                        {rowMenu.entry.isDir ? <Folder size={14} /> : <FileIcon size={14} />}
                        <span>{rowMenu.entry.isDir ? t('Open folder') : t('Open')}</span>
                    </button>
                    <button
                        className="fm-context-item focus-ring"
                        role="menuitem"
                        type="button"
                        onClick={() => runRowMenuAction((entry) => void handleCopyPath(entry.path))}
                    >
                        <Link2 size={14} />
                        <span>{t('Copy path')}</span>
                    </button>
                    <button
                        className="fm-context-item focus-ring"
                        role="menuitem"
                        type="button"
                        onClick={() => runRowMenuAction(handleDuplicateEntry)}
                    >
                        <Copy size={14} />
                        <span>{t('Duplicate')}</span>
                    </button>
                    <button
                        className="fm-context-item focus-ring"
                        role="menuitem"
                        type="button"
                        onClick={() => runRowMenuAction(openRenameDialog)}
                    >
                        <Pencil size={14} />
                        <span>{t('Rename')}</span>
                    </button>
                    <button
                        className="fm-context-item focus-ring"
                        role="menuitem"
                        type="button"
                        onClick={() => runRowMenuAction(handleExportEntry)}
                    >
                        <Download size={14} />
                        <span>{t('Export')}</span>
                    </button>
                    <div className="fm-context-separator" role="separator" />
                    <button
                        className="fm-context-item danger focus-ring"
                        role="menuitem"
                        type="button"
                        onClick={() => runRowMenuAction(handleDeleteEntry)}
                    >
                        <Trash2 size={14} />
                        <span>{t('Delete')}</span>
                    </button>
                </div>
            )}
        </div>
    );
}
