import {
    Button,
    Chip,
    Dropdown,
    DropdownItem,
    DropdownMenu,
    DropdownTrigger,
    Spinner,
    Tooltip,
} from '@nextui-org/react';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
const appWindow = getCurrentWindow();
import { BaseDirectory, exists, readDir, readTextFile } from '../../utils/tauri_fs';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AiFillCloseCircle } from 'react-icons/ai';
import { BsChevronDown, BsChevronUp, BsPinFill } from 'react-icons/bs';
import { HiOutlineVolumeUp, HiTranslate } from 'react-icons/hi';
import { IoPause, IoPlay, IoRefresh } from 'react-icons/io5';

import * as builtinTtsServices from '../../services/tts';
import { useConfig } from '../../hooks';
import { osType } from '../../utils/env';
import { invoke_plugin } from '../../utils/invoke_plugin';
import detect from '../../utils/lang_detect';
import { languageList } from '../../utils/language';
import { getServiceName, getServiceSouceType, ServiceSourceType } from '../../utils/service_instance';
import { store } from '../../utils/store';
import './style.css';

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];
const COMPACT_HEIGHT = 156;
const EXPANDED_HEIGHT = 260;
const WINDOW_WIDTH = 360;

export default function Tts() {
    const { t } = useTranslation();
    const [ttsServiceList] = useConfig('tts_service_list', ['lingva_tts']);
    const [deleteNewline] = useConfig('translate_delete_newline', false);

    const [pined, setPined] = useState(true);
    const [expanded, setExpanded] = useState(false);
    const [text, setText] = useState('');
    const [lang, setLang] = useState('');
    const [status, setStatus] = useState('idle'); // idle | loading | playing | paused | ended | error
    const [errorMsg, setErrorMsg] = useState('');
    const [speed, setSpeed] = useConfig('tts_window_speed', 1.0);
    const currentSpeed = speed ?? 1.0;
    const [pluginList, setPluginList] = useState(null);
    const [serviceConfigMap, setServiceConfigMap] = useState(null);
    const [textVersion, setTextVersion] = useState(0);

    const requestIdRef = useRef(0);
    const lastSpokenVersionRef = useRef(0);
    const pinedRef = useRef(true);
    const speedRef = useRef(1.0);
    const audioContextRef = useRef(null);
    const bufferSourceRef = useRef(null);
    const streamAudioRef = useRef(null);
    const streamObjectUrlRef = useRef(null);
    const isPlayingBufferRef = useRef(false);

    useEffect(() => {
        void appWindow.setAlwaysOnTop(true);
        return () => {
            stopAudio();
        };
    }, []);

    const stopAudio = useCallback(() => {
        if (bufferSourceRef.current) {
            try {
                bufferSourceRef.current.onended = null;
                bufferSourceRef.current.stop();
                bufferSourceRef.current.disconnect();
            } catch {
                // ignore
            }
            bufferSourceRef.current = null;
        }
        isPlayingBufferRef.current = false;

        if (audioContextRef.current) {
            try {
                if (audioContextRef.current.state === 'suspended') {
                    void audioContextRef.current.resume();
                }
            } catch {
                // ignore
            }
        }

        if (streamAudioRef.current) {
            try {
                streamAudioRef.current.onplaying = null;
                streamAudioRef.current.onpause = null;
                streamAudioRef.current.onended = null;
                streamAudioRef.current.pause();
                streamAudioRef.current.src = '';
            } catch {
                // ignore
            }
            streamAudioRef.current = null;
        }

        if (streamObjectUrlRef.current) {
            try {
                URL.revokeObjectURL(streamObjectUrlRef.current);
            } catch {
                // ignore
            }
            streamObjectUrlRef.current = null;
        }
    }, []);

    const createStreamPlayer = useCallback(
        (reqId) => {
            const supportsMseMp3 =
                typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/mpeg');

            if (!supportsMseMp3) {
                const chunks = [];
                return {
                    append: (chunk) => {
                        if (reqId !== requestIdRef.current) return;
                        chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
                    },
                    end: () => {
                        if (reqId !== requestIdRef.current || chunks.length === 0) return;
                        const blob = new Blob(chunks, { type: 'audio/mpeg' });
                        const objectUrl = URL.createObjectURL(blob);
                        const audio = new Audio(objectUrl);
                        streamAudioRef.current = audio;
                        streamObjectUrlRef.current = objectUrl;
                        audio.playbackRate = speedRef.current;

                        audio.onplaying = () => {
                            if (reqId === requestIdRef.current) {
                                setStatus('playing');
                            }
                        };
                        audio.onpause = () => {
                            if (reqId === requestIdRef.current && !audio.ended) {
                                setStatus('paused');
                            }
                        };
                        audio.onended = () => {
                            if (reqId === requestIdRef.current) {
                                setStatus('ended');
                            }
                        };

                        audio.play().catch((e) => {
                            if (reqId === requestIdRef.current) {
                                setStatus('error');
                                setErrorMsg(e?.message || String(e));
                            }
                        });
                    },
                };
            }

            const mediaSource = new MediaSource();
            const audio = new Audio();
            const objectUrl = URL.createObjectURL(mediaSource);
            streamAudioRef.current = audio;
            streamObjectUrlRef.current = objectUrl;
            audio.src = objectUrl;
            audio.playbackRate = speedRef.current;

            audio.onplaying = () => {
                if (reqId === requestIdRef.current) {
                    setStatus('playing');
                }
            };
            audio.onpause = () => {
                if (reqId === requestIdRef.current && !audio.ended) {
                    setStatus('paused');
                }
            };
            audio.onended = () => {
                if (reqId === requestIdRef.current) {
                    setStatus('ended');
                }
            };

            audio.play().catch((e) => {
                if (reqId === requestIdRef.current) {
                    setStatus('error');
                    setErrorMsg(e?.message || String(e));
                }
            });

            let sourceBuffer = null;
            const queue = [];
            let isAppending = false;

            const processQueue = () => {
                if (queue.length > 0 && sourceBuffer && !isAppending && !sourceBuffer.updating) {
                    isAppending = true;
                    try {
                        const chunk = queue.shift();
                        sourceBuffer.appendBuffer(chunk);
                    } catch {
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
                    if (reqId !== requestIdRef.current) return;
                    queue.push(chunk);
                    if (sourceBuffer && !sourceBuffer.updating) {
                        processQueue();
                    }
                },
                end: () => {
                    const checkEnd = () => {
                        if (reqId !== requestIdRef.current) return;
                        if (!isAppending && queue.length === 0 && mediaSource.readyState === 'open') {
                            try {
                                mediaSource.endOfStream();
                            } catch {
                                // ignore
                            }
                        } else if (mediaSource.readyState === 'open') {
                            setTimeout(checkEnd, 100);
                        }
                    };
                    checkEnd();
                },
            };
        },
        []
    );

    const playBufferData = useCallback((data, reqId) => {
        if (reqId !== requestIdRef.current) return;
        if (!audioContextRef.current) {
            audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
        }
        const ctx = audioContextRef.current;
        if (ctx.state === 'suspended') {
            void ctx.resume();
        }

        ctx.decodeAudioData(
            new Uint8Array(data).buffer,
            (buffer) => {
                if (reqId !== requestIdRef.current) return;
                const source = ctx.createBufferSource();
                source.buffer = buffer;
                source.playbackRate.value = speedRef.current;
                source.connect(ctx.destination);
                bufferSourceRef.current = source;
                isPlayingBufferRef.current = true;
                setStatus('playing');
                source.start();
                source.onended = () => {
                    if (bufferSourceRef.current === source) {
                        bufferSourceRef.current = null;
                        isPlayingBufferRef.current = false;
                        if (reqId === requestIdRef.current) {
                            setStatus('ended');
                        }
                    }
                    try {
                        source.disconnect();
                    } catch {
                        // ignore
                    }
                };
            },
            (err) => {
                if (reqId === requestIdRef.current) {
                    setStatus('error');
                    setErrorMsg(err?.message || 'Audio decode error');
                }
            }
        );
    }, []);

    // Load TTS plugins & service configs
    useEffect(() => {
        const load = async () => {
            const ttsPlugins = {};
            try {
                if (await exists('plugins/tts', { dir: BaseDirectory.AppConfig })) {
                    const plugins = await readDir('plugins/tts', { dir: BaseDirectory.AppConfig });
                    for (const plugin of plugins) {
                        if (!plugin.name) continue;
                        const infoStr = await readTextFile(`plugins/tts/${plugin.name}/info.json`, {
                            dir: BaseDirectory.AppConfig,
                        });
                        ttsPlugins[plugin.name] = JSON.parse(infoStr);
                    }
                }
            } catch (e) {
                console.error('Failed to load TTS plugins:', e);
            } finally {
                setPluginList(ttsPlugins);
            }
        };
        void load();
    }, []);

    useEffect(() => {
        if (ttsServiceList === null) return;
        const loadConfig = async () => {
            const config = {};
            for (const key of ttsServiceList) {
                config[key] = (await store.get(key)) ?? {};
            }
            setServiceConfigMap(config);
        };
        void loadConfig();
    }, [ttsServiceList]);

    const speakText = useCallback(
        async (targetText, overrideLang = null) => {
            const cleanText = targetText.trim();
            const reqId = ++requestIdRef.current;
            stopAudio();

            if (!cleanText) {
                setStatus('idle');
                setErrorMsg('');
                return;
            }
            if (!ttsServiceList || ttsServiceList.length === 0 || !serviceConfigMap || !pluginList) {
                return;
            }

            setStatus('loading');
            setErrorMsg('');

            try {
                let detectedLang = overrideLang;
                if (!detectedLang) {
                    detectedLang = await detect(cleanText);
                    if (reqId !== requestIdRef.current) return;
                    if (!detectedLang) {
                        detectedLang = 'en';
                    }
                    setLang(detectedLang);
                }

                const instanceKey = ttsServiceList[0];
                let player = null;

                if (getServiceSouceType(instanceKey) === ServiceSourceType.PLUGIN) {
                    const pInfo = pluginList[getServiceName(instanceKey)];
                    if (!pInfo || !(detectedLang in pInfo.language)) {
                        throw new Error(`Language "${detectedLang}" not supported`);
                    }
                    const pluginConfig = serviceConfigMap[instanceKey] ?? {};
                    const [func, utils] = await invoke_plugin('tts', getServiceName(instanceKey));
                    if (reqId !== requestIdRef.current) return;

                    const data = await func(cleanText, pInfo.language[detectedLang], {
                        config: pluginConfig,
                        utils,
                        onData: (chunk) => {
                            if (reqId !== requestIdRef.current) return;
                            if (!player) {
                                player = createStreamPlayer(reqId);
                            }
                            player.append(chunk);
                        },
                    });
                    if (reqId !== requestIdRef.current) return;
                    if (player) {
                        player.end();
                    } else if (data) {
                        playBufferData(data, reqId);
                    }
                } else {
                    const service = builtinTtsServices[getServiceName(instanceKey)];
                    if (!service || !(detectedLang in service.Language)) {
                        throw new Error(`Language "${detectedLang}" not supported`);
                    }
                    const instanceConfig = serviceConfigMap[instanceKey] ?? {};
                    const data = await service.tts(cleanText, service.Language[detectedLang], {
                        config: instanceConfig,
                        onData: (chunk) => {
                            if (reqId !== requestIdRef.current) return;
                            if (!player) {
                                player = createStreamPlayer(reqId);
                            }
                            player.append(chunk);
                        },
                    });
                    if (reqId !== requestIdRef.current) return;
                    if (player) {
                        player.end();
                    } else if (data) {
                        playBufferData(data, reqId);
                    }
                }
            } catch (e) {
                if (reqId === requestIdRef.current) {
                    setStatus('error');
                    setErrorMsg(typeof e === 'string' ? e : e?.message || JSON.stringify(e));
                }
            }
        },
        [ttsServiceList, serviceConfigMap, pluginList, stopAudio, createStreamPlayer, playBufferData]
    );

    const handleIncomingText = useCallback(
        (rawText) => {
            void appWindow.show().then(() => appWindow.setAlwaysOnTop(pinedRef.current));
            void appWindow.setFocus();
            let formatted = (rawText || '').trim();
            if (deleteNewline && formatted) {
                formatted = formatted.replace(/\-\s+/g, '').replace(/\s+/g, ' ');
            }
            setText(formatted);
            setLang('');
            setTextVersion((v) => v + 1);
        },
        [deleteNewline]
    );

    // Show window immediately & listen for text updates
    useEffect(() => {
        void appWindow.show().then(() => appWindow.setAlwaysOnTop(pinedRef.current));
        void appWindow.setFocus();

        let unlistenNewText = null;
        void invoke('get_tts_text').then((initialText) => {
            handleIncomingText(initialText);
        });

        unlistenNewText = listen('new_tts_text', (event) => {
            handleIncomingText(event.payload);
        });

        return () => {
            if (unlistenNewText) {
                unlistenNewText.then((f) => f());
            }
        };
    }, [handleIncomingText]);

    useEffect(() => {
        speedRef.current = currentSpeed;
        if (streamAudioRef.current) {
            streamAudioRef.current.playbackRate = currentSpeed;
        }
        if (bufferSourceRef.current) {
            bufferSourceRef.current.playbackRate.value = currentSpeed;
        }
    }, [currentSpeed]);

    // Trigger TTS once both text and service config/plugins are ready
    useEffect(() => {
        if (
            textVersion > 0 &&
            textVersion !== lastSpokenVersionRef.current &&
            serviceConfigMap &&
            pluginList &&
            speed !== null
        ) {
            lastSpokenVersionRef.current = textVersion;
            void speakText(text);
        }
    }, [textVersion, text, serviceConfigMap, pluginList, speed, speakText]);

    const togglePlayPause = () => {
        if (status === 'loading') return;

        if (status === 'playing') {
            if (streamAudioRef.current) {
                streamAudioRef.current.pause();
            } else if (audioContextRef.current && isPlayingBufferRef.current) {
                void audioContextRef.current.suspend();
                setStatus('paused');
            }
        } else if (status === 'paused') {
            if (streamAudioRef.current) {
                void streamAudioRef.current.play();
            } else if (audioContextRef.current && isPlayingBufferRef.current) {
                void audioContextRef.current.resume();
                setStatus('playing');
            }
        } else {
            void speakText(text, lang || null);
        }
    };

    const selectSpeed = (nextSpeed) => {
        setSpeed(nextSpeed);
        speedRef.current = nextSpeed;
        if (streamAudioRef.current) {
            streamAudioRef.current.playbackRate = nextSpeed;
        }
        if (bufferSourceRef.current) {
            bufferSourceRef.current.playbackRate.value = nextSpeed;
        }
    };

    const formatSpeedLabel = (val) => `${Number.isInteger(val) ? val.toFixed(1) : val}x`;

    const toggleExpand = () => {
        const next = !expanded;
        setExpanded(next);
        void appWindow.setSize(new LogicalSize(WINDOW_WIDTH, next ? EXPANDED_HEIGHT : COMPACT_HEIGHT));
    };

    const handleClose = () => {
        requestIdRef.current++;
        stopAudio();
        void appWindow.close();
    };

    const handleOpenTranslate = async () => {
        if (!text.trim()) return;
        requestIdRef.current++;
        stopAudio();
        await invoke('open_translate_with_text', { text });
        if (!pined) {
            await appWindow.close();
        }
    };

    const renderStatusIndicator = () => {
        if (status === 'loading') {
            return (
                <div className='flex items-center gap-1.5 text-xs text-primary'>
                    <Spinner size='sm' classNames={{ wrapper: 'w-3.5 h-3.5' }} />
                    <span>{t('tts.loading')}</span>
                </div>
            );
        }
        if (status === 'playing') {
            return (
                <div className='flex items-center gap-2 text-xs text-primary'>
                    <div className='flex items-center gap-[2px] h-4'>
                        <span className='tts-wave-bar bg-primary' />
                        <span className='tts-wave-bar bg-primary' />
                        <span className='tts-wave-bar bg-primary' />
                        <span className='tts-wave-bar bg-primary' />
                        <span className='tts-wave-bar bg-primary' />
                    </div>
                    <span>{t('tts.playing')}</span>
                </div>
            );
        }
        if (status === 'paused') {
            return <span className='text-xs text-warning'>{t('tts.paused')}</span>;
        }
        if (status === 'ended') {
            return <span className='text-xs text-success'>{t('tts.ended')}</span>;
        }
        if (status === 'error') {
            return (
                <Tooltip content={errorMsg} placement='bottom'>
                    <span className='text-xs text-danger truncate max-w-[160px] cursor-help'>
                        {errorMsg || t('tts.error')}
                    </span>
                </Tooltip>
            );
        }
        return <span className='text-xs text-default-400'>{t('tts.ready')}</span>;
    };

    return (
        <div
            className={`bg-background h-screen w-screen flex flex-col justify-between select-none overflow-hidden ${
                osType === 'Linux' ? 'rounded-[10px] border-1 border-default-100' : ''
            }`}
        >
            {/* Top Bar (with drag region) */}
            <div
                className='h-[32px] px-2 flex items-center justify-between shrink-0'
                data-tauri-drag-region='true'
            >
                <div
                    className='flex items-center gap-1.5'
                    data-tauri-drag-region='true'
                >
                    <HiOutlineVolumeUp className='text-[16px] text-primary ml-1 pointer-events-none' />
                    <span className='text-xs font-semibold text-foreground/80 pointer-events-none'>TTS</span>
                    {lang && (
                        <Dropdown>
                            <DropdownTrigger>
                                <Chip
                                    size='sm'
                                    variant='flat'
                                    className='h-5 text-[11px] cursor-pointer px-1'
                                >
                                    {t(`languages.${lang}`)}
                                </Chip>
                            </DropdownTrigger>
                            <DropdownMenu
                                aria-label='Select Language'
                                className='max-h-[200px] overflow-y-auto'
                                onAction={(key) => {
                                    const newLang = String(key);
                                    setLang(newLang);
                                    void speakText(text, newLang);
                                }}
                            >
                                {languageList.map((item) => (
                                    <DropdownItem key={item}>{t(`languages.${item}`)}</DropdownItem>
                                ))}
                            </DropdownMenu>
                        </Dropdown>
                    )}
                </div>

                <div className='flex-1 h-full' data-tauri-drag-region='true' />

                <div className='flex items-center'>
                    <Button
                        isIconOnly
                        size='sm'
                        variant='flat'
                        disableAnimation
                        className='h-7 w-7 min-w-7 bg-transparent'
                        onPress={() => {
                            const next = !pined;
                            pinedRef.current = next;
                            void appWindow.setAlwaysOnTop(next);
                            setPined(next);
                        }}
                    >
                        <BsPinFill className={`text-[16px] ${pined ? 'text-primary' : 'text-default-400'}`} />
                    </Button>
                    <Button
                        isIconOnly
                        size='sm'
                        variant='flat'
                        disableAnimation
                        className={`h-7 w-7 min-w-7 bg-transparent ${osType === 'Darwin' ? 'hidden' : ''}`}
                        onPress={handleClose}
                    >
                        <AiFillCloseCircle className='text-[17px] text-default-400' />
                    </Button>
                </div>
            </div>

            {/* Text Preview Area */}
            <div className='px-2.5 flex-1 min-h-0 flex flex-col justify-center'>
                <div className='bg-content2/70 rounded-lg px-2.5 py-2 flex items-start justify-between gap-1.5 h-full max-h-full'>
                    <div
                        className={`text-xs leading-relaxed text-foreground/85 select-text flex-1 ${
                            expanded ? 'overflow-y-auto h-full pr-1' : 'line-clamp-2'
                        }`}
                    >
                        {text ? (
                            text
                        ) : (
                            <span className='text-default-400 italic'>{t('tts.empty_text')}</span>
                        )}
                    </div>
                    {text.length > 45 && (
                        <Button
                            isIconOnly
                            size='sm'
                            variant='light'
                            className='h-5 w-5 min-w-5 shrink-0 text-default-400'
                            onPress={toggleExpand}
                        >
                            {expanded ? <BsChevronUp className='text-xs' /> : <BsChevronDown className='text-xs' />}
                        </Button>
                    )}
                </div>
            </div>

            {/* Bottom Control Bar */}
            <div className='h-[46px] px-2.5 pb-1 flex items-center justify-between shrink-0'>
                <div className='flex items-center gap-2.5'>
                    <Button
                        isIconOnly
                        size='sm'
                        color='primary'
                        variant='flat'
                        radius='full'
                        isDisabled={!text}
                        className='h-8 w-8 min-w-8'
                        onPress={togglePlayPause}
                    >
                        {status === 'loading' ? (
                            <Spinner size='sm' color='primary' />
                        ) : status === 'playing' ? (
                            <IoPause className='text-[16px]' />
                        ) : status === 'ended' ? (
                            <IoRefresh className='text-[16px]' />
                        ) : (
                            <IoPlay className='text-[16px] ml-0.5' />
                        )}
                    </Button>
                    {renderStatusIndicator()}
                </div>

                <div className='flex items-center gap-1'>
                    <Dropdown placement='top'>
                        <DropdownTrigger>
                            <Button
                                size='sm'
                                variant='flat'
                                className='h-7 min-w-14 px-2 text-xs font-medium text-default-600 gap-1'
                                endContent={<BsChevronUp className='text-[10px] text-default-400' />}
                            >
                                {formatSpeedLabel(currentSpeed)}
                            </Button>
                        </DropdownTrigger>
                        <DropdownMenu
                            aria-label={t('tts.speed')}
                            selectionMode='single'
                            selectedKeys={[String(currentSpeed)]}
                            className='min-w-[90px]'
                            onAction={(key) => {
                                selectSpeed(parseFloat(String(key)));
                            }}
                        >
                            {SPEED_OPTIONS.map((opt) => (
                                <DropdownItem key={String(opt)}>{formatSpeedLabel(opt)}</DropdownItem>
                            ))}
                        </DropdownMenu>
                    </Dropdown>
                    <Tooltip content={t('tts.translate')} placement='top'>
                        <Button
                            isIconOnly
                            size='sm'
                            variant='light'
                            isDisabled={!text}
                            className='h-7 w-7 min-w-7 text-default-500 hover:text-primary'
                            onPress={handleOpenTranslate}
                        >
                            <HiTranslate className='text-[16px]' />
                        </Button>
                    </Tooltip>
                </div>
            </div>
        </div>
    );
}
