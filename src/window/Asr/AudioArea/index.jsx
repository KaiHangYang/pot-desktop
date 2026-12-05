import { Card, CardBody, Button, Spinner } from '@nextui-org/react';
import { writeFile, BaseDirectory } from '@tauri-apps/api/fs';
import { atom, useAtom } from 'jotai';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MdFiberManualRecord } from 'react-icons/md';
import { MdStop } from 'react-icons/md';
import { FiUploadCloud } from 'react-icons/fi';
import { BsMicFill } from 'react-icons/bs';
import toast, { Toaster } from 'react-hot-toast';
import { useToastStyle } from '../../../hooks';

import { audioMetaAtom } from '..';

const MODES = {
    IDLE: 'idle',
    RECORDING: 'recording',
    RECORDED: 'recorded',
    PROCESSING: 'processing',
};

function inferExt(mime, fallback = 'webm') {
    if (!mime) return fallback;
    const map = {
        'audio/webm': 'webm',
        'audio/ogg': 'ogg',
        'audio/mp4': 'm4a',
        'audio/m4a': 'm4a',
        'audio/mpeg': 'mp3',
        'audio/mp3': 'mp3',
        'audio/wav': 'wav',
        'audio/x-wav': 'wav',
        'audio/flac': 'flac',
        'audio/x-m4a': 'm4a',
    };
    return map[mime] || (mime.split('/')[1] || fallback);
}

function pickMime() {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')) {
        return 'audio/webm';
    }
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')) {
        return 'audio/mp4';
    }
    return 'audio/webm';
}

export default function AudioArea() {
    const [mode, setMode] = useState(MODES.IDLE);
    const [audioMeta, setAudioMeta] = useAtom(audioMetaAtom);
    const [elapsedMs, setElapsedMs] = useState(0);
    const mediaRecorderRef = useRef(null);
    const streamRef = useRef(null);
    const analyserRef = useRef(null);
    const audioCtxRef = useRef(null);
    const canvasRef = useRef(null);
    const rafRef = useRef(null);
    const startTsRef = useRef(0);
    const tickTimerRef = useRef(null);

    const { t } = useTranslation();
    const toastStyle = useToastStyle();

    useEffect(() => {
        return () => {
            try {
                if (
                    mediaRecorderRef.current &&
                    mediaRecorderRef.current.state !== 'inactive'
                )
                    mediaRecorderRef.current.stop();
            } catch {}
            streamRef.current?.getTracks().forEach((tr) => tr.stop());
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            if (tickTimerRef.current) clearInterval(tickTimerRef.current);
            audioCtxRef.current?.close?.();
            if (audioMeta?.url) URL.revokeObjectURL(audioMeta.url);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function persistBlob(blob, suggestedExt, mime) {
        const ext = inferExt(mime, suggestedExt);
        const filename = `pot_asr_${Date.now()}.${ext}`;
        const buf = new Uint8Array(await blob.arrayBuffer());
        await writeFile(filename, buf, { dir: BaseDirectory.AppCache });
        return { path: filename, mime: mime || blob.type || `audio/${ext}`, filename };
    }

    function drawWave() {
        const canvas = canvasRef.current;
        const analyser = analyserRef.current;
        if (!canvas || !analyser) return;
        const ctx = canvas.getContext('2d');
        const bufLen = analyser.frequencyBinCount;
        const data = new Uint8Array(bufLen);
        const dpr = window.devicePixelRatio || 1;
        const cw = canvas.clientWidth || 600;
        const ch = canvas.clientHeight || 80;
        canvas.width = cw * dpr;
        canvas.height = ch * dpr;
        ctx.scale(dpr, dpr);
        const draw = () => {
            analyser.getByteTimeDomainData(data);
            ctx.clearRect(0, 0, cw, ch);
            ctx.lineWidth = 2;
            ctx.strokeStyle =
                getComputedStyle(document.documentElement).getPropertyValue('--nextui-primary') || '#006FEE';
            ctx.beginPath();
            const sliceWidth = cw / bufLen;
            let x = 0;
            for (let i = 0; i < bufLen; i++) {
                const v = data[i] / 128.0;
                const y = (v * ch) / 2;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
                x += sliceWidth;
            }
            ctx.lineTo(cw, ch / 2);
            ctx.stroke();
            rafRef.current = requestAnimationFrame(draw);
        };
        draw();
    }

    async function startRecord() {
        try {
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error('NotSupported');
            }
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamRef.current = stream;
            const mime = pickMime();
            const mr = new MediaRecorder(stream, { mimeType: mime });
            mediaRecorderRef.current = mr;
            const chunks = [];
            mr.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) chunks.push(e.data);
            };
            mr.onstop = async () => {
                try {
                    const blob = new Blob(chunks, { type: mime });
                    const url = URL.createObjectURL(blob);
                    const persisted = await persistBlob(blob, inferExt(mime), mime);
                    setAudioMeta({ ...persisted, blob, url });
                    setMode(MODES.RECORDED);
                } catch (e) {
                    toast.error(String(e), { style: toastStyle });
                } finally {
                    streamRef.current?.getTracks().forEach((tr) => tr.stop());
                    streamRef.current = null;
                    if (rafRef.current) cancelAnimationFrame(rafRef.current);
                    if (tickTimerRef.current) clearInterval(tickTimerRef.current);
                    audioCtxRef.current?.close?.();
                    audioCtxRef.current = null;
                }
            };
            mr.start();
            startTsRef.current = Date.now();
            setElapsedMs(0);
            tickTimerRef.current = setInterval(() => {
                setElapsedMs(Date.now() - startTsRef.current);
            }, 100);
            const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            audioCtxRef.current = audioCtx;
            const src = audioCtx.createMediaStreamSource(stream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 1024;
            src.connect(analyser);
            analyserRef.current = analyser;
            drawWave();
            setMode(MODES.RECORDING);
        } catch (e) {
            const msg = String(e?.message || e);
            toast.error(
                msg.includes('Permission') || msg.includes('NotAllowed')
                    ? t('asr.permission_denied')
                    : msg,
                { style: toastStyle }
            );
        }
    }

    function stopRecord() {
        try {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                mediaRecorderRef.current.stop();
            }
        } catch (e) {
            toast.error(String(e), { style: toastStyle });
        }
    }

    function pickFileBrowser() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'audio/*';
        input.onchange = async () => {
            try {
                const file = input.files?.[0];
                if (!file) return;
                const ext = inferExt(
                    '',
                    (file.name.split('.').pop() || '').toLowerCase()
                );
                const mime = file.type || `audio/${ext}`;
                const buf = new Uint8Array(await file.arrayBuffer());
                const filename = `pot_asr_upload_${Date.now()}.${ext}`;
                await writeFile(filename, buf, { dir: BaseDirectory.AppCache });
                const url = URL.createObjectURL(file);
                setAudioMeta({ path: filename, mime, filename: file.name, blob: file, url });
                setMode(MODES.RECORDED);
            } catch (e) {
                toast.error(String(e), { style: toastStyle });
            }
        };
        input.click();
    }

    function reset() {
        if (audioMeta?.url) URL.revokeObjectURL(audioMeta.url);
        setAudioMeta(null);
        setMode(MODES.IDLE);
        setElapsedMs(0);
    }

    const elapsedStr = (() => {
        const s = Math.floor(elapsedMs / 1000);
        const mm = String(Math.floor(s / 60)).padStart(2, '0');
        const ss = String(s % 60).padStart(2, '0');
        return `${mm}:${ss}`;
    })();

    return (
        <Card
            shadow='none'
            className='bg-content1 h-full ml-[12px] mr-[6px]'
            radius='10'
        >
            <Toaster />
            <CardBody className='bg-content1 h-full p-[12px] flex flex-col gap-3 overflow-hidden'>
                {mode === MODES.IDLE && (
                    <div className='flex flex-col items-center justify-center gap-4 h-full'>
                        <Button
                            color='primary'
                            size='lg'
                            className='w-[60%]'
                            startContent={<BsMicFill className='text-[20px]' />}
                            onPress={startRecord}
                        >
                            {t('asr.start')}
                        </Button>
                        <Button
                            variant='flat'
                            size='lg'
                            className='w-[60%]'
                            startContent={<FiUploadCloud className='text-[20px]' />}
                            onPress={pickFileBrowser}
                        >
                            {t('asr.upload')}
                        </Button>
                        <p className='text-default-500 text-small'>{t('asr.upload_hint')}</p>
                    </div>
                )}

                {mode === MODES.RECORDING && (
                    <div className='flex flex-col items-center justify-center gap-3 h-full'>
                        <div className='flex items-center gap-2'>
                            <MdFiberManualRecord className='text-red-500 animate-pulse text-[20px]' />
                            <span className='text-default-700 font-mono'>{elapsedStr}</span>
                        </div>
                        <canvas
                            ref={canvasRef}
                            className='w-full h-[80px]'
                        />
                        <Button
                            color='danger'
                            size='lg'
                            className='w-[60%]'
                            startContent={<MdStop className='text-[20px]' />}
                            onPress={stopRecord}
                        >
                            {t('asr.stop')}
                        </Button>
                    </div>
                )}

                {mode === MODES.RECORDED && audioMeta && (
                    <div className='flex flex-col items-center justify-center gap-3 h-full'>
                        <audio
                            src={audioMeta.url}
                            controls
                            className='w-full'
                        />
                        <p className='text-default-500 text-tiny break-all'>{audioMeta.filename}</p>
                        <div className='flex gap-2'>
                            <Button
                                variant='flat'
                                onPress={reset}
                            >
                                {t('common.cancel')}
                            </Button>
                        </div>
                    </div>
                )}

                {mode === MODES.PROCESSING && (
                    <div className='flex flex-col items-center justify-center gap-3 h-full'>
                        <Spinner
                            size='lg'
                            color='primary'
                        />
                        <p>{t('asr.processing')}</p>
                    </div>
                )}
            </CardBody>
        </Card>
    );
}
