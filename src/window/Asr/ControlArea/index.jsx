import { Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Button } from '@nextui-org/react';
import { atom, useAtom, useSetAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { GiCycle } from 'react-icons/gi';
import React, { useEffect } from 'react';
import { nanoid } from 'nanoid';
import * as builtinService from '../../../services/asr';
import { languageList } from '../../../utils/language';
import { useConfig } from '../../../hooks';
import { pluginListAtom } from '..';
import { audioMetaAtom } from '..';
import {
    ServiceSourceType,
    getServiceSouceType,
    getServiceName,
    INSTANCE_NAME_CONFIG_KEY,
    getDisplayInstanceName,
} from '../../../utils/service_instance';

export const currentServiceInstanceKeyAtom = atom();
export const languageAtom = atom();
export const recognizeFlagAtom = atom();

export default function ControlArea(props) {
    const { serviceInstanceConfigMap, serviceInstanceList } = props;
    const pluginList = useAtomValue(pluginListAtom);
    const [asrLanguage] = useConfig('asr_language', 'auto');
    const setRecognizeFlag = useSetAtom(recognizeFlagAtom);
    const [currentServiceInstanceKey, setCurrentServiceInstanceKey] = useAtom(currentServiceInstanceKeyAtom);
    const [language, setLanguage] = useAtom(languageAtom);
    const audioMeta = useAtomValue(audioMetaAtom);

    const { t } = useTranslation();

    function getInstanceName(instanceKey, serviceNameSupplier) {
        const instanceConfig = serviceInstanceConfigMap[instanceKey] ?? {};
        return getDisplayInstanceName(instanceConfig[INSTANCE_NAME_CONFIG_KEY], serviceNameSupplier);
    }

    useEffect(() => {
        if (serviceInstanceList) {
            setCurrentServiceInstanceKey(serviceInstanceList[0]);
        }
        if (asrLanguage) {
            setLanguage(asrLanguage);
        }
    }, [serviceInstanceList, asrLanguage]);

    return (
        <div className='flex justify-between px-[12px] h-full'>
            {currentServiceInstanceKey && (
                <Dropdown>
                    <DropdownTrigger>
                        <Button
                            className='my-auto'
                            variant='bordered'
                            size='sm'
                            startContent={
                                <img
                                    className='h-[16px] w-[16px] my-auto'
                                    src={
                                        getServiceSouceType(currentServiceInstanceKey) === ServiceSourceType.PLUGIN
                                            ? pluginList[getServiceName(currentServiceInstanceKey)].icon
                                            : builtinService[getServiceName(currentServiceInstanceKey)].info.icon
                                    }
                                />
                            }
                        >
                            {getServiceSouceType(currentServiceInstanceKey) === ServiceSourceType.PLUGIN
                                ? getInstanceName(
                                      currentServiceInstanceKey,
                                      () => pluginList[getServiceName(currentServiceInstanceKey)].display
                                  )
                                : getInstanceName(currentServiceInstanceKey, () =>
                                      t(`services.asr.${currentServiceInstanceKey.split('@')[0]}.title`)
                                  )}
                        </Button>
                    </DropdownTrigger>
                    <DropdownMenu
                        aria-label='service name'
                        className='max-h-[70vh] overflow-y-auto'
                        onAction={(key) => {
                            setCurrentServiceInstanceKey(key);
                        }}
                    >
                        {serviceInstanceList.map((instanceKey) => {
                            const serviceName = instanceKey.split('@')[0];
                            return (
                                <DropdownItem
                                    key={instanceKey}
                                    startContent={
                                        <img
                                            className='h-[16px] w-[16px] my-auto'
                                            src={
                                                getServiceSouceType(instanceKey) === ServiceSourceType.PLUGIN
                                                    ? pluginList[serviceName].icon
                                                    : builtinService[serviceName].info.icon
                                            }
                                        />
                                    }
                                >
                                    {getServiceSouceType(instanceKey) === ServiceSourceType.PLUGIN
                                        ? getInstanceName(instanceKey, () => pluginList[serviceName].display)
                                        : getInstanceName(instanceKey, () =>
                                              t(`services.asr.${serviceName}.title`)
                                          )}
                                </DropdownItem>
                            );
                        })}
                    </DropdownMenu>
                </Dropdown>
            )}
            {language && (
                <Dropdown>
                    <DropdownTrigger>
                        <Button
                            className='my-auto'
                            variant='bordered'
                            size='sm'
                        >
                            {t(`languages.${language}`)}
                        </Button>
                    </DropdownTrigger>
                    <DropdownMenu
                        aria-label='language'
                        className='max-h-[70vh] overflow-y-auto'
                        onAction={(key) => {
                            setLanguage(key);
                        }}
                    >
                        <DropdownItem key='auto'>{t('languages.auto')}</DropdownItem>
                        {languageList.map((name) => {
                            return (
                                <DropdownItem key={name}>{t(`languages.${name}`)}</DropdownItem>
                            );
                        })}
                    </DropdownMenu>
                </Dropdown>
            )}
            <Button
                variant='flat'
                color='secondary'
                size='sm'
                className='my-auto'
                isDisabled={!audioMeta}
                startContent={<GiCycle className='text-[16px]' />}
                onPress={() => {
                    setRecognizeFlag(nanoid());
                }}
            >
                {t('asr.recognize')}
            </Button>
        </div>
    );
}
