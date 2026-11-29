import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { setLocale, t } from './i18n';
import './styles/index.css';

setLocale(window.__VSCODE_SCRCPY_INITIAL_STATE__?.language ?? navigator.language);
document.title = t('Android Screen Mirror (Enhanced)');

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
