import { zhCore } from './zhCore';
import { zhApps } from './zhApps';
import { zhLogs } from './zhLogs';

export type Locale = 'en' | 'zh-CN';

const dictionaries: Record<Locale, Record<string, string>> = {
    en: {},
    'zh-CN': { ...zhCore, ...zhApps, ...zhLogs },
};

declare global {
    interface Window {
        __VSCODE_SCRCPY_INITIAL_STATE__?: {
            language?: string;
            view?: string;
            defaultPath?: string;
        };
    }
}

let locale: Locale = 'en';

/** Set once before React mounts; the webview is recreated when VS Code's locale changes. */
export function setLocale(value: string | undefined): void {
    locale = value?.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
    document.documentElement.lang = locale;
}

export function getLocale(): Locale {
    return locale;
}

/** Translate an English source string; untranslated strings fall back to the source. */
export function t(message: string, ...args: Array<string | number>): string {
    const translated = dictionaries[locale][message] ?? message;
    return translated.replace(/\{(\d+)\}/g, (_match, index: string) => {
        const value = args[Number(index)];
        return value === undefined ? '' : String(value);
    });
}
