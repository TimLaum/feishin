import { useEffect } from 'react';

import { isIOS } from '/@/renderer/utils/is-ios';

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

// iOS ne déclenche jamais `contextmenu` sur un appui long (Android et le bureau, si) : on le
// simule pour ouvrir les mêmes menus que le clic droit, puis on avale le toucher qui suit.
export const useLongPressContextMenu = () => {
    useEffect(() => {
        if (!isIOS) return undefined;

        let timer: ReturnType<typeof setTimeout> | undefined;
        let startX = 0;
        let startY = 0;
        let fired = false;

        const cancel = () => {
            clearTimeout(timer);
            timer = undefined;
        };

        const onTouchStart = (e: TouchEvent) => {
            cancel();
            fired = false;
            if (e.touches.length !== 1) return;

            const { clientX, clientY } = e.touches[0];
            const { target } = e;
            startX = clientX;
            startY = clientY;
            timer = setTimeout(() => {
                fired = true;
                target?.dispatchEvent(
                    new MouseEvent('contextmenu', {
                        bubbles: true,
                        cancelable: true,
                        clientX,
                        clientY,
                    }),
                );
            }, LONG_PRESS_MS);
        };

        const onTouchMove = (e: TouchEvent) => {
            const touch = e.touches[0];
            if (Math.hypot(touch.clientX - startX, touch.clientY - startY) > MOVE_TOLERANCE_PX) {
                cancel();
            }
        };

        const onTouchEnd = (e: TouchEvent) => {
            cancel();
            // Pas de clic (lecture, navigation) après l'ouverture du menu
            if (fired) e.preventDefault();
        };

        document.addEventListener('touchstart', onTouchStart, { passive: true });
        document.addEventListener('touchmove', onTouchMove, { passive: true });
        document.addEventListener('touchend', onTouchEnd);
        document.addEventListener('touchcancel', cancel);

        return () => {
            cancel();
            document.removeEventListener('touchstart', onTouchStart);
            document.removeEventListener('touchmove', onTouchMove);
            document.removeEventListener('touchend', onTouchEnd);
            document.removeEventListener('touchcancel', cancel);
        };
    }, []);
};
