import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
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
import '../styles/fileManager.css';

type InitialState = {
    view?: string;
    defaultPath?: string;
};

type SortKey = 'name' | 'mtime' | 'size';

function getInitialState(): InitialState {
    return window.__VSCODE_SCRCPY_INITIAL_STATE__ ?? {};
}

function normalizePath(p: string): string {
    const raw = (p || '').trim().replace(/\\/g, '/');
    if (!raw) return '/';
    if (raw === '/') return '/';
    const leading = raw.startsWith('/') ? raw : `/${raw}`;
    const collapsed = leading.replace(/\/{2,}/g, '/');
    return collapsed.length > 1 ? collapsed.replace(/\/+$/g, '') : collapsed;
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
    const initial = getInitialState();
    const defaultPath = normalizePath(initial.defaultPath ?? '/sdcard');

    const [devices, setDevices] = useState<DeviceListItem[]>([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

    const [currentPath, setCurrentPath] = useState<string>(defaultPath);
    const [addressDraft, setAddressDraft] = useState<string>(defaultPath);
    const [entries, setEntries] = useState<DeviceFsEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | undefined>(undefined);
    const [query, setQuery] = useState('');
    const [sortKey, setSortKey] = useState<SortKey>('name');
    const [sortDir, setSortDir] = useState<1 | -1>(1);
    const [openStatus, setOpenStatus] = useState<
        { level: 'info' | 'success' | 'error'; message: string } | undefined
    >(undefined);
    const [deleteConfirmEntry, setDeleteConfirmEntry] = useState<DeviceFsEntry | null>(null);
    const [refreshSeq, setRefreshSeq] = useState(0);
    const [root, setRoot] = useState(false);
    const [rootChecking, setRootChecking] = useState(false);

    const [treeChildren, setTreeChildren] = useState<Record<string, DeviceFsEntry[]>>({});
    const [treeLoading, setTreeLoading] = useState<Record<string, boolean>>({});
    const [treeErrors, setTreeErrors] = useState<Record<string, string>>({});
    const [expanded, setExpanded] = useState<Set<string>>(new Set());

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

    const historyRef = useRef<string[]>([defaultPath]);
    const [historyIndex, setHistoryIndex] = useState(0);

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

    const handleMessage = useCallback(
        (message: ExtensionMessage) => {
            switch (message.type) {
                case 'device-list':
                    setDevices(message.devices);
                    break;
                case 'device-selected':
                    setSelectedDeviceId(message.deviceId);
                    setRoot(false);
                    setRootChecking(false);
                    setExpanded(new Set());
                    clearTree();
                    historyRef.current = [normalizePath(currentPathRef.current)];
                    setHistoryIndex(0);
                    break;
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
        [clearTree, showTempStatus]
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

    // Expand the ancestors of the current path so the tree follows navigation.
    useEffect(() => {
        if (!selectedDeviceId) return;
        const parts = normalizePath(currentPath).split('/').filter(Boolean);
        const ancestors = ['/'];
        let acc = '';
        for (const part of parts) {
            acc += `/${part}`;
            ancestors.push(acc);
        }
        const toExpand = ancestors.slice(0, -1);
        setExpanded((prev) => {
            let changed = false;
            const next = new Set(prev);
            for (const p of toExpand) {
                if (!next.has(p)) {
                    next.add(p);
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [currentPath, selectedDeviceId]);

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

    const handleExportEntry = useCallback(
        (entry: DeviceFsEntry) => {
            if (!selectedDeviceId) {
                showTempStatus({ level: 'error', message: t('Select a device first.') });
                return;
            }
            showPendingStatus(t('Exporting…'));
            postMessage({
                command: 'fm-export',
                path: entry.path,
                isDir: entry.isDir,
                deviceId: selectedDeviceId,
                root,
            });
        },
        [postMessage, root, selectedDeviceId, showPendingStatus, showTempStatus]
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

    const handleImport = useCallback(() => {
        if (!selectedDeviceId) {
            showTempStatus({ level: 'error', message: t('Select a device first.') });
            return;
        }
        showPendingStatus(t('Importing…'));
        postMessage({
            command: 'fm-import',
            path: currentPath,
            deviceId: selectedDeviceId,
            root,
        });
    }, [currentPath, postMessage, root, selectedDeviceId, showPendingStatus, showTempStatus]);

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
        <div className="fm-root">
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

            <div className="fm-topbar">
                <div className="fm-title">
                    <div className="fm-title-badge">
                        <FolderTree size={15} />
                    </div>
                    <div className="fm-title-text">
                        <div className="fm-title-primary">{t('Device File Manager')}</div>
                        <div className="fm-title-secondary">
                            {t('Browse folders on your connected Android device')}
                        </div>
                    </div>
                </div>

                <div className="fm-topbar-right">
                    <DeviceSelector
                        devices={devices}
                        selectedDeviceId={selectedDeviceId}
                        dropdownPlacement="down"
                        onSelectDevice={handleSelectDeviceFromPicker}
                        onRefresh={handleRefreshDeviceList}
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
                <aside className="fm-sidebar">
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
                            title={t('Import files or folder')}
                            onClick={handleImport}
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
                            <span className="fm-cell-actions">{t('Actions')}</span>
                        </div>

                        <div className="fm-list">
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
                                            title={entry.path}
                                            role="row"
                                            tabIndex={0}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    handleOpenEntry(entry);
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

                                            <span className="fm-row-actions">
                                                <button
                                                    className="fm-row-action-btn focus-ring"
                                                    title={t('Copy path')}
                                                    aria-label={t('Copy path')}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        void handleCopyPath(entry.path);
                                                    }}
                                                    type="button"
                                                >
                                                    <Link2 size={13} />
                                                </button>
                                                <button
                                                    className="fm-row-action-btn focus-ring"
                                                    title={t('Duplicate')}
                                                    aria-label={t('Duplicate {0}', entry.name)}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleDuplicateEntry(entry);
                                                    }}
                                                    type="button"
                                                >
                                                    <Copy size={13} />
                                                </button>
                                                <button
                                                    className="fm-row-action-btn focus-ring"
                                                    title={t('Export')}
                                                    aria-label={t('Export {0}', entry.name)}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleExportEntry(entry);
                                                    }}
                                                    type="button"
                                                >
                                                    <Download size={13} />
                                                </button>
                                                <button
                                                    className="fm-row-action-btn danger focus-ring"
                                                    title={t('Delete')}
                                                    aria-label={t('Delete {0}', entry.name)}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleDeleteEntry(entry);
                                                    }}
                                                    type="button"
                                                >
                                                    <Trash2 size={13} />
                                                </button>
                                            </span>
                                        </div>
                                    );
                                })}
                        </div>
                    </div>
                </main>
            </div>
        </div>
    );
}
