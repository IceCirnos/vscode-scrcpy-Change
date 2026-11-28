import * as vscode from 'vscode';

/**
 * Serialize the state injected into every webview. The UI reads `language` to
 * pick its dictionary, so it stays in sync with the extension host's l10n.
 */
export function webviewInitialState(state: Record<string, unknown> = {}): string {
    return JSON.stringify({ ...state, language: vscode.env.language });
}
