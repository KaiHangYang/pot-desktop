import { fetch as tauriFetch } from '@tauri-apps/plugin-http';

export const ResponseType = {
    JSON: 1,
    Text: 2,
    Binary: 3,
};

export const Body = {
    json(payload) {
        return { type: 'Json', payload };
    },
    text(payload) {
        return { type: 'Text', payload };
    },
    bytes(payload) {
        return { type: 'Bytes', payload };
    },
    form(payload) {
        return { type: 'Form', payload };
    },
};

function findHeaderKey(headers, name) {
    const lower = name.toLowerCase();
    return Object.keys(headers).find((k) => k.toLowerCase() === lower);
}

export async function fetch(url, options = {}) {
    let finalUrl = url;
    if (options.query && typeof options.query === 'object') {
        const u = new URL(url);
        for (const [k, v] of Object.entries(options.query)) {
            if (v !== undefined && v !== null) {
                u.searchParams.append(k, String(v));
            }
        }
        finalUrl = u.toString();
    }

    const headers = { ...(options.headers || {}) };
    const init = {
        method: options.method || 'GET',
        headers,
    };

    if (options.timeout !== undefined) {
        init.connectTimeout = options.timeout * 1000;
    }

    if (options.body !== undefined && options.body !== null) {
        const body = options.body;
        if (body && typeof body === 'object' && body.type === 'Json') {
            init.body = JSON.stringify(body.payload);
            if (!findHeaderKey(headers, 'content-type')) {
                headers['Content-Type'] = 'application/json';
            }
        } else if (body && typeof body === 'object' && body.type === 'Text') {
            init.body = String(body.payload);
        } else if (body && typeof body === 'object' && body.type === 'Bytes') {
            init.body = body.payload instanceof Uint8Array ? body.payload : new Uint8Array(body.payload);
        } else if (body && typeof body === 'object' && body.type === 'Form') {
            const ctKey = findHeaderKey(headers, 'content-type');
            const ctVal = ctKey ? String(headers[ctKey]).toLowerCase() : '';
            const payload = body.payload || {};
            const hasFilePart = Object.values(payload).some(
                (v) => v && typeof v === 'object' && ('file' in v || v instanceof Uint8Array || v instanceof Blob)
            );

            if (ctVal.includes('multipart/form-data') || hasFilePart) {
                const formData = new FormData();
                for (const [k, v] of Object.entries(payload)) {
                    if (v === undefined || v === null) continue;
                    if (v && typeof v === 'object' && 'file' in v) {
                        const fileData =
                            v.file instanceof Uint8Array || v.file instanceof Blob
                                ? v.file
                                : new Uint8Array(v.file);
                        const blob =
                            fileData instanceof Blob
                                ? fileData
                                : new Blob([fileData], { type: v.mime || 'application/octet-stream' });
                        formData.append(k, blob, v.fileName || 'file');
                    } else if (v instanceof Uint8Array) {
                        formData.append(k, new Blob([v]));
                    } else {
                        formData.append(k, String(v));
                    }
                }
                if (ctKey) {
                    delete headers[ctKey];
                }
                init.body = formData;
            } else {
                const params = new URLSearchParams();
                for (const [k, v] of Object.entries(payload)) {
                    if (v !== undefined && v !== null) {
                        params.append(k, String(v));
                    }
                }
                if (!ctKey) {
                    headers['Content-Type'] = 'application/x-www-form-urlencoded';
                }
                init.body = params.toString();
            }
        } else {
            init.body = body;
        }
    }

    const res = await tauriFetch(finalUrl, init);

    const resHeaders = {};
    const rawHeaders = {};
    res.headers.forEach((value, key) => {
        resHeaders[key] = value;
        if (!rawHeaders[key]) {
            rawHeaders[key] = [];
        }
        rawHeaders[key].push(value);
    });

    let data;
    const responseType = options.responseType;
    if (responseType === ResponseType.Text) {
        data = await res.text();
    } else if (responseType === ResponseType.Binary) {
        data = Array.from(new Uint8Array(await res.arrayBuffer()));
    } else {
        const text = await res.text();
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = text;
        }
    }

    return {
        url: res.url,
        status: res.status,
        ok: res.ok,
        headers: resHeaders,
        rawHeaders,
        data,
    };
}

export const http = {
    fetch,
    Body,
    ResponseType,
};
