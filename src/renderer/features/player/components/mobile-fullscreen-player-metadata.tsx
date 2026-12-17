import { memo, MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './mobile-fullscreen-player.module.css';

import { SharedFullscreenPlayerMetadata } from '/@/renderer/features/player/components/shared-full-screen-player-metadata';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Group } from '/@/shared/components/group/group';
import { QueueSong } from '/@/shared/types/domain-types';

interface MobileFullscreenPlayerMetadataProps {
    currentSong?: QueueSong;
    onToggleFavorite: (e: MouseEvent<HTMLButtonElement>) => void;
    radioStationName?: string;
    radioTitle?: string;
    showFavorite?: boolean;
}

export const MobileFullscreenPlayerMetadata = memo(
    ({
        currentSong,
        onToggleFavorite,
        radioStationName,
        radioTitle,
        showFavorite,
    }: MobileFullscreenPlayerMetadataProps) => {
        const { t } = useTranslation();
        const isRadio = radioTitle !== undefined || radioStationName !== undefined;

        const isFavorite = currentSong?.userFavorite;

        return (
            <div className={styles.metadataContainer}>
                <SharedFullscreenPlayerMetadata />

                {!isRadio && (
                    <Group align="center" className={styles.actionsRow} gap="xs">
                        {showFavorite && (
                            <ActionIcon
                                aria-label={t(isFavorite ? 'player.unfavorite' : 'player.favorite')}
                                icon="favorite"
                                iconProps={{
                                    fill: isFavorite ? 'primary' : undefined,
                                    size: 'xl',
                                }}
                                onClick={onToggleFavorite}
                                size={44}
                                variant="subtle"
                            />
                        )}
                    </Group>
                )}
            </div>
        );
    },
);

MobileFullscreenPlayerMetadata.displayName = 'MobileFullscreenPlayerMetadata';
