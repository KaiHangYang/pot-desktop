import { useCallback } from 'react';

let audioContext = new (window.AudioContext || window.webkitAudioContext)();
let source = null;
let currentAudio = null;
let currentObjectUrl = null;

function stopCurrentAudio() {
    if (source) {
        try {
            source.stop();
            source.disconnect();
        } catch (e) {
            console.error(e);
        }
        source = null;
    }
    if (currentAudio) {
        try {
            currentAudio.pause();
            currentAudio.src = '';
        } catch (e) {
            console.error(e);
        }
        currentAudio = null;
    }
    if (currentObjectUrl) {
        try {
            URL.revokeObjectURL(currentObjectUrl);
        } catch {
            // ignore
        }
        currentObjectUrl = null;
    }
}

function playViaHtmlAudio(bytes) {
    const blob = new Blob([bytes], { type: 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;
    currentObjectUrl = url;
    audio.onended = () => {
        if (currentAudio === audio) {
            stopCurrentAudio();
        }
    };
    audio.play().catch((e) => console.error('HTML Audio playback failed', e));
}

export const useVoice = () => {
    const playOrStop = useCallback((data) => {
        if (source || currentAudio) {
            stopCurrentAudio();
            return;
        }
        const bytes = new Uint8Array(data);
        if (audioContext.state === 'suspended') {
            audioContext.resume().catch(() => {});
        }
        audioContext.decodeAudioData(
            bytes.buffer.slice(0),
            (buffer) => {
                source = audioContext.createBufferSource();
                source.buffer = buffer;
                source.connect(audioContext.destination);
                source.start();
                source.onended = () => {
                    try {
                        source?.disconnect();
                    } catch {
                        // ignore
                    }
                    source = null;
                };
            },
            () => {
                playViaHtmlAudio(bytes);
            }
        );
    }, []);

    const playStream = useCallback(() => {
        stopCurrentAudio();

        const supportsMseMp3 =
            typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/mpeg');

        if (!supportsMseMp3) {
            const chunks = [];
            return {
                append: (chunk) => {
                    chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
                },
                end: () => {
                    if (chunks.length === 0) return;
                    const blob = new Blob(chunks, { type: 'audio/mpeg' });
                    const url = URL.createObjectURL(blob);
                    const audio = new Audio(url);
                    currentAudio = audio;
                    currentObjectUrl = url;
                    audio.onended = () => {
                        if (currentAudio === audio) {
                            stopCurrentAudio();
                        }
                    };
                    audio.play().catch((e) => {
                        console.error('Fallback Blob Audio playback failed', e);
                    });
                },
            };
        }

        const mediaSource = new MediaSource();
        const audio = new Audio();
        const url = URL.createObjectURL(mediaSource);
        currentAudio = audio;
        currentObjectUrl = url;
        audio.src = url;
        audio.play().catch((e) => console.error('Audio playback failed', e));

        let sourceBuffer = null;
        const queue = [];
        let isAppending = false;

        const processQueue = () => {
            if (queue.length > 0 && sourceBuffer && !isAppending && !sourceBuffer.updating) {
                isAppending = true;
                try {
                    const chunk = queue.shift();
                    sourceBuffer.appendBuffer(chunk);
                } catch (e) {
                    console.error('Append buffer error', e);
                    isAppending = false;
                }
            }
        };

        mediaSource.addEventListener('sourceopen', () => {
            sourceBuffer = mediaSource.addSourceBuffer('audio/mpeg');
            sourceBuffer.addEventListener('updateend', () => {
                isAppending = false;
                processQueue();
            });
            processQueue();
        });

        return {
            append: (chunk) => {
                queue.push(chunk);
                if (sourceBuffer && !sourceBuffer.updating) {
                    processQueue();
                }
            },
            end: () => {
                const checkEnd = () => {
                    if (!isAppending && queue.length === 0 && mediaSource.readyState === 'open') {
                        try {
                            mediaSource.endOfStream();
                        } catch (e) {
                            console.error(e);
                        }
                    } else if (mediaSource.readyState === 'open') {
                        setTimeout(checkEnd, 100);
                    }
                };
                checkEnd();
            },
        };
    }, []);

    return { speak: playOrStop, playStream };
};
