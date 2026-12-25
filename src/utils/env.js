import { type, arch as archFn, version } from '@tauri-apps/plugin-os';
import { getVersion } from '@tauri-apps/api/app';

export let osType = '';
export let arch = '';
export let osVersion = '';
export let appVersion = '';

export async function initEnv() {
    const rawType = type();
    if (rawType === 'windows') {
        osType = 'Windows_NT';
    } else if (rawType === 'macos') {
        osType = 'Darwin';
    } else if (rawType === 'linux') {
        osType = 'Linux';
    } else {
        osType = rawType;
    }
    arch = archFn();
    osVersion = version();
    appVersion = await getVersion();
}
