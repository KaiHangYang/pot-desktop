import { fetch, Body } from '@tauri-apps/api/http';
import { Language } from './info';
import { defaultRequestArguments } from './Config';

export async function translate(text, from, to, options) {
    const { config, setResult, detect } = options;

    const { service, model, apiKey, stream, requestArguments } = config;
    let { requestPath, promptList } = config;

    requestPath = requestPath.trim();
    if (!/^https?:\/\//i.test(requestPath)) {
        requestPath = `https://${requestPath}`;
    }
    const apiUrl = new URL(requestPath);

    if (service === 'openai') {
        const path = apiUrl.pathname.replace(/\/+$/, '');
        if (path.endsWith('/chat/completions')) {
            apiUrl.pathname = path;
        } else if (path.endsWith('/v1')) {
            apiUrl.pathname = `${path}/chat/completions`;
        } else {
            apiUrl.pathname = `${path}/v1/chat/completions`;
        }
    }

    // 兼容旧版
    if (promptList === undefined) {
        promptList = [
            {
                role: 'system',
                content:
                    'You are a professional translation engine, please translate the text into a colloquial, professional, elegant and fluent content, without the style of machine translation. You must only translate the text content, never interpret it.',
            },
            { role: 'user', content: `Translate into $to:\n"""\n$text\n"""` },
        ];
    }

    promptList = promptList.map((item) => {
        return {
            ...item,
            content: item.content
                .replaceAll('$text', text)
                .replaceAll('$from', from)
                .replaceAll('$to', to)
                .replaceAll('$detect', Language[detect]),
        };
    });

    const headers =
        service === 'openai'
            ? {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${apiKey}`,
              }
            : {
                  'Content-Type': 'application/json',
                  'api-key': apiKey,
              };
    const body = {
        ...JSON.parse(requestArguments ?? defaultRequestArguments),
        stream: stream,
        messages: promptList,
    };
    if (service === 'openai') {
        body['model'] = model;
    }
    if (stream) {
        const res = await window.fetch(apiUrl.href, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}\n${await res.text()}`);
        }
        return readTranslationStream(res.body, setResult);
    } else {
        let res = await fetch(apiUrl.href, {
            method: 'POST',
            headers: headers,
            body: Body.json(body),
        });
        if (res.ok) {
            let result = res.data;
            const { choices } = result;
            let target = choices?.[0]?.message?.content?.trim();
            if (target) {
                if (target.startsWith('"')) {
                    target = target.slice(1);
                }
                if (target.endsWith('"')) {
                    target = target.slice(0, -1);
                }
                return target.trim();
            }
            throw JSON.stringify(result);
        } else {
            throw `Http Request Error\nHttp Status: ${res.status}\n${JSON.stringify(res.data)}`;
        }
    }
}

async function readTranslationStream(body, setResult) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let data = [];
    let target = '';
    let finished = false;

    try {
        while (!finished) {
            const { done, value } = await reader.read();
            buffer += done ? decoder.decode() + '\n\n' : decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop();

            for (const line of lines) {
                if (line.startsWith('data:')) {
                    data.push(line.slice(5).replace(/^ /, ''));
                } else if (line === '' && data.length > 0) {
                    const payload = data.join('\n').trim();
                    data = [];
                    if (payload === '[DONE]') {
                        finished = true;
                        break;
                    }
                    if (!payload) {
                        continue;
                    }
                    const event = JSON.parse(payload);
                    if (event.error) {
                        throw new Error(event.error.message ?? JSON.stringify(event.error));
                    }
                    const content = event.choices?.[0]?.delta?.content;
                    if (typeof content === 'string' && content) {
                        target += content;
                        setResult?.(target + '_');
                    }
                }
            }

            if (done) {
                break;
            }
        }
    } finally {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
    }

    target = target.trim();
    if (!target) {
        throw new Error('OpenAI stream returned no translation content.');
    }
    setResult?.(target);
    return target;
}

export * from './Config';
export * from './info';
