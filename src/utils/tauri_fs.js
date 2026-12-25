import {
    BaseDirectory,
    exists as fsExists,
    mkdir,
    readDir as fsReadDir,
    readFile,
    readTextFile as fsReadTextFile,
    remove,
    watch,
    writeFile,
    writeTextFile as fsWriteTextFile,
} from '@tauri-apps/plugin-fs';

function normalizeOptions(options) {
    if (!options) return undefined;
    if ('dir' in options && !('baseDir' in options)) {
        const { dir, ...rest } = options;
        return { ...rest, baseDir: dir };
    }
    return options;
}

export { BaseDirectory, watch };

export async function readBinaryFile(path, options) {
    return await readFile(path, normalizeOptions(options));
}

export async function writeBinaryFile(path, contents, options) {
    const data = contents instanceof Uint8Array ? contents : new Uint8Array(contents);
    return await writeFile(path, data, normalizeOptions(options));
}

export async function readTextFile(path, options) {
    return await fsReadTextFile(path, normalizeOptions(options));
}

export async function writeTextFile(path, contents, options) {
    return await fsWriteTextFile(path, contents, normalizeOptions(options));
}

export async function readDir(path, options) {
    return await fsReadDir(path, normalizeOptions(options));
}

export async function exists(path, options) {
    return await fsExists(path, normalizeOptions(options));
}

export async function createDir(path, options) {
    return await mkdir(path, normalizeOptions(options));
}

export async function removeDir(path, options) {
    return await remove(path, normalizeOptions(options));
}
