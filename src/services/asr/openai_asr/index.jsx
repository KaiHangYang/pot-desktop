import { fetch, Body } from '../../../utils/tauri_http';
import { readBinaryFile, BaseDirectory } from '../../../utils/tauri_fs';

export async function recognize(audioMeta, language, options = {}) {
    const { config } = options;
    let { model = 'whisper-1', apiKey, requestPath } = config;

    if (!requestPath) {
        requestPath = 'https://api.openai.com';
    }
    if (!/https?:\/\/.+/.test(requestPath)) {
        requestPath = `https://${requestPath}`;
    }
    if (requestPath.endsWith('/')) {
        requestPath = requestPath.slice(0, -1);
    }
    if (!requestPath.endsWith('/audio/transcriptions')) {
        requestPath += '/v1/audio/transcriptions';
    }

    // audioMeta = { path, mime, filename } —— path 是写入 BaseDirectory.AppCache 的相对路径
    const file = await readBinaryFile(audioMeta.path, { dir: BaseDirectory.AppCache });

    const form = {
        file: { file, mime: audioMeta.mime, fileName: audioMeta.filename },
        model,
    };
    if (language && language !== 'auto') {
        form.language = language;
    }

    const res = await fetch(requestPath, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            // Tauri's Body.form defaults to URL encoding without this header.
            'Content-Type': 'multipart/form-data',
        },
        body: Body.form(form),
    });

    if (res.ok) {
        return res.data.text ?? '';
    }
    throw `Http Request Error\nHttp Status: ${res.status}\n${JSON.stringify(res.data)}`;
}

export * from './Config';
export * from './info';
