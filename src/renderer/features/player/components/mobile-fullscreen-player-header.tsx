import { memo } from 'react';

import styles from './mobile-fullscreen-player.module.css';

import { JamButton } from '/@/renderer/features/jam/components/jam-button';
import { SharedFullscreenPlayerSettings } from '/@/renderer/features/player/components/shared-full-screen-player-settings';
import { useFullScreenPlayerStore } from '/@/renderer/store';

export const MobileFullscreenPlayerHeader = memo(() => {
    const { opacity } = useFullScreenPlayerStore();

    return (
        <div
            className={styles.header}
            style={{
                background: `rgb(var(--theme-colors-background-transparent), ${opacity}%)`,
            }}
        >
            <SharedFullscreenPlayerSettings />
            <JamButton />
        </div>
    );
});

MobileFullscreenPlayerHeader.displayName = 'MobileFullscreenPlayerHeader';
