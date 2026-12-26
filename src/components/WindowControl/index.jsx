import { VscChromeClose, VscChromeMinimize, VscChromeMaximize, VscChromeRestore } from 'react-icons/vsc';
import React, { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
const appWindow = getCurrentWindow();
import { listen } from '@tauri-apps/api/event';
import { Button } from '@nextui-org/react';

import './style.css';

export default function WindowControl() {
    const [isMax, setIsMax] = useState(false);

    useEffect(() => {
        const unlisten = listen('tauri://resize', async () => {
            if (await appWindow.isMaximized()) {
                setIsMax(true);
            } else {
                setIsMax(false);
            }
        });
        return () => {
            unlisten.then((f) => f());
        };
    }, []);

    return (
        <div
            className='relative z-10 flex'
            onMouseDown={(e) => e.stopPropagation()}
        >
            <Button
                isIconOnly
                variant='light'
                className='w-[35px] h-[35px] rounded-none'
                onClick={() => {
                    void appWindow.minimize();
                }}
            >
                <VscChromeMinimize className='text-[16px]' />
            </Button>
            <Button
                isIconOnly
                variant='light'
                className='w-[35px] h-[35px] rounded-none'
                onClick={() => {
                    if (isMax) {
                        void appWindow.unmaximize();
                    } else {
                        void appWindow.maximize();
                    }
                }}
            >
                {isMax ? <VscChromeRestore className='text-[16px]' /> : <VscChromeMaximize className='text-[16px]' />}
            </Button>
            <Button
                isIconOnly
                variant='light'
                className='w-[35px] h-[35px] rounded-none close-button'
                onClick={() => {
                    void appWindow.close();
                }}
            >
                <VscChromeClose className='text-[16px]' />
            </Button>
        </div>
    );
}
