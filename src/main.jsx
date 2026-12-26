import { ThemeProvider as NextThemesProvider } from 'next-themes';
import { NextUIProvider } from '@nextui-org/react';
import { error as logError } from '@tauri-apps/plugin-log';
import ReactDOM from 'react-dom/client';
import React from 'react';

import { initStore } from './utils/store';
import { initEnv } from './utils/env';
import App from './App';

if (import.meta.env.PROD) {
    document.addEventListener('contextmenu', (e) => {
        e.preventDefault();
    });
}

window.addEventListener('error', (e) => {
    logError(`Window error: ${e.message} (${e.filename}:${e.lineno})`).catch(() => {});
});
window.addEventListener('unhandledrejection', (e) => {
    logError(`Unhandled rejection: ${e.reason}`).catch(() => {});
});

(async () => {
    try {
        await initStore();
    } catch (e) {
        logError(`initStore failed: ${e}`).catch(() => {});
    }
    try {
        await initEnv();
    } catch (e) {
        logError(`initEnv failed: ${e}`).catch(() => {});
    }
    const rootElement = document.getElementById('root');
    const root = ReactDOM.createRoot(rootElement);
    root.render(
        <NextUIProvider>
            <NextThemesProvider attribute='class'>
                <App />
            </NextThemesProvider>
        </NextUIProvider>
    );
})();
