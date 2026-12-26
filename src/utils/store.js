import { Store } from '@tauri-apps/plugin-store';
import { appConfigDir, join } from '@tauri-apps/api/path';
import { watch } from '@tauri-apps/plugin-fs';
import { invoke } from '@tauri-apps/api/core';
import { warn } from '@tauri-apps/plugin-log';

let innerStore = null;

export const store = {
    async get(key) {
        if (!innerStore) return null;
        const val = await innerStore.get(key);
        return val === undefined ? null : val;
    },
    async set(key, value) {
        if (!innerStore) return;
        await innerStore.set(key, value);
    },
    async save() {
        if (!innerStore) return;
        await innerStore.save();
    },
    async load() {
        if (!innerStore) return;
        await innerStore.reload();
    },
    async has(key) {
        if (!innerStore) return false;
        return await innerStore.has(key);
    },
    async delete(key) {
        if (!innerStore) return false;
        return await innerStore.delete(key);
    },
};

export async function initStore() {
    const appConfigDirPath = await appConfigDir();
    const appConfigPath = await join(appConfigDirPath, 'config.json');
    innerStore = await Store.load(appConfigPath);
    try {
        await watch(appConfigPath, async () => {
            await store.load();
            await invoke('reload_store');
        });
    } catch (e) {
        warn(`Failed to watch config.json: ${e}`);
    }
}
