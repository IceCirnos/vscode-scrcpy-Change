import { Component, type ErrorInfo, type ReactNode } from 'react';
import { t } from '../../i18n';

interface Props {
    children: ReactNode;
}

interface State {
    error: Error | null;
}

/** Keeps a render failure from turning the whole Logcat webview into a blank page. */
export class LogcatErrorBoundary extends Component<Props, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo): void {
        // Still logged so the exact stack is available in Webview Developer Tools.
        console.error('[scrcpy-enhanced] Logcat render failed:', error, info.componentStack);
    }

    render() {
        const { error } = this.state;
        if (!error) {
            return this.props.children;
        }

        return (
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    height: '100%',
                    padding: 24,
                    gap: 12,
                    textAlign: 'center',
                    color: 'var(--vsc-text)',
                }}
            >
                <div style={{ fontSize: 16, fontWeight: 600 }}>
                    {t('Logcat view failed to render')}
                </div>
                <div
                    style={{
                        maxWidth: 720,
                        fontFamily: 'monospace',
                        fontSize: 12,
                        opacity: 0.8,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                    }}
                >
                    {error.message}
                </div>
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    style={{
                        padding: '6px 14px',
                        borderRadius: 6,
                        border: '1px solid var(--vsc-border)',
                        background: 'var(--vsc-button-background)',
                        color: 'var(--vsc-button-foreground)',
                        cursor: 'pointer',
                    }}
                >
                    {t('Reload view')}
                </button>
            </div>
        );
    }
}
