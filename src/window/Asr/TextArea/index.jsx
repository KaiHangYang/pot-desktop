import { Card, CardBody, CardFooter, Button, Skeleton, ButtonGroup, Tooltip } from '@nextui-org/react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { atom, useAtom, useAtomValue } from 'jotai';
import React, { useEffect, useState } from 'react';
import { MdContentCopy } from 'react-icons/md';
import { useTranslation } from 'react-i18next';
import { nanoid } from 'nanoid';

import { getServiceName, getServiceSouceType, ServiceSourceType } from '../../../utils/service_instance';
import { currentServiceInstanceKeyAtom, languageAtom, recognizeFlagAtom } from '../ControlArea';
import { invoke_plugin } from '../../../utils/invoke_plugin';
import * as builtinServices from '../../../services/asr';
import { useConfig } from '../../../hooks';
import { audioMetaAtom } from '..';
import { pluginListAtom } from '..';

export const textAtom = atom();
let recognizeId = 0;

export default function TextArea(props) {
    const { serviceInstanceConfigMap } = props;
    const [autoCopy] = useConfig('asr_auto_copy', false);
    const [closeOnBlur] = useConfig('asr_close_on_blur', false);
    const recognizeFlag = useAtomValue(recognizeFlagAtom);
    const currentServiceInstanceKey = useAtomValue(currentServiceInstanceKeyAtom);
    const language = useAtomValue(languageAtom);
    const audioMeta = useAtomValue(audioMetaAtom);
    const pluginList = useAtomValue(pluginListAtom);
    const [loading, setLoading] = useState(false);
    const [text, setText] = useAtom(textAtom);
    const [error, setError] = useState('');
    const { t } = useTranslation();

    useEffect(() => {
        setText('');
        setError('');
        if (
            audioMeta &&
            currentServiceInstanceKey &&
            autoCopy !== null &&
            closeOnBlur !== null
        ) {
            setLoading(true);
            const pluginServiceFlag = getServiceSouceType(currentServiceInstanceKey) === ServiceSourceType.PLUGIN;
            const serviceName = getServiceName(currentServiceInstanceKey);
            const id = nanoid();
            recognizeId = id;
            const instanceConfig = serviceInstanceConfigMap[currentServiceInstanceKey] ?? {};
            const targetLang =
                pluginServiceFlag
                    ? pluginList?.[serviceName]?.language?.[language] || 'auto'
                    : builtinServices[serviceName].Language[language] || 'auto';

            const onOk = (v) => {
                if (recognizeId !== id) return;
                setText(String(v || '').trim());
                setError('');
                setLoading(false);
                if (autoCopy) writeText(String(v || '').trim());
            };
            const onErr = (e) => {
                if (recognizeId !== id) return;
                setError(e?.toString ? e.toString() : String(e));
                setLoading(false);
            };

            if (pluginServiceFlag) {
                if (serviceName in (pluginList || {})) {
                    invoke_plugin('asr', serviceName).then(([func, utils]) => {
                        func(
                            audioMeta,
                            pluginList[serviceName].language?.[language] || 'auto',
                            { config: instanceConfig, utils }
                        ).then(onOk, onErr);
                    });
                } else {
                    setError('Plugin not loaded');
                    setLoading(false);
                }
            } else {
                if (language in builtinServices[serviceName].Language) {
                    builtinServices[serviceName]
                        .recognize(audioMeta, targetLang, { config: instanceConfig })
                        .then(onOk, onErr);
                } else {
                    setError('Language not supported');
                    setLoading(false);
                }
            }
        }
    }, [audioMeta, currentServiceInstanceKey, language, recognizeFlag, autoCopy, closeOnBlur]);

    return (
        <Card
            shadow='none'
            className='bg-content1 h-full ml-[6px] mr-[12px]'
            radius='10'
        >
            <CardBody className='bg-content1 p-0 h-full'>
                {loading ? (
                    <div className='space-y-3 m-[12px]'>
                        <Skeleton className='w-3/5 rounded-lg'>
                            <div className='h-3 w-3/5 rounded-lg bg-default-200'></div>
                        </Skeleton>
                        <Skeleton className='w-4/5 rounded-lg'>
                            <div className='h-3 w-4/5 rounded-lg bg-default-200'></div>
                        </Skeleton>
                        <Skeleton className='w-2/5 rounded-lg'>
                            <div className='h-3 w-2/5 rounded-lg bg-default-300'></div>
                        </Skeleton>
                    </div>
                ) : (
                    <>
                        {text && (
                            <textarea
                                value={text}
                                className='bg-content1 h-full m-[12px] mb-0 resize-none focus:outline-none'
                                onChange={(e) => {
                                    setText(e.target.value);
                                }}
                            />
                        )}
                        {error && (
                            <textarea
                                value={error}
                                readOnly
                                className='bg-content1 h-full m-[12px] mb-0 resize-none focus:outline-none text-red-500'
                            />
                        )}
                    </>
                )}
            </CardBody>
            <CardFooter className='bg-content1 flex justify-start px-[12px]'>
                <ButtonGroup>
                    <Tooltip content={t('asr.copy_text')}>
                        <Button
                            isIconOnly
                            size='sm'
                            variant='light'
                            onPress={() => {
                                writeText(text);
                            }}
                        >
                            <MdContentCopy className='text-[16px]' />
                        </Button>
                    </Tooltip>
                </ButtonGroup>
            </CardFooter>
        </Card>
    );
}
