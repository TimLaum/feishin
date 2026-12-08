import clsx from 'clsx';
import { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './mobile-playerbar.module.css';

import { ItemImage } from '/@/renderer/components/item-image/item-image';
import { ContextMenuController } from '/@/renderer/features/context-menu/context-menu-controller';
import { usePlayer } from '/@/renderer/features/player/context/player-context';
import {
    useIsRadioActive,
    useRadioPlayer,
} from '/@/renderer/features/radio/hooks/use-radio-player';
import {
    useFullScreenPlayerStoreActions,
    usePlayerSong,
    usePlayerStatus,
    usePlayerTimestamp,
    useSetFullScreenPlayerStore,
} from '/@/renderer/store';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Text } from '/@/shared/components/text/text';
import { PlaybackSelectors } from '/@/shared/constants/playback-selectors';
import { LibraryItem } from '/@/shared/types/domain-types';
import { PlayerStatus } from '/@/shared/types/types';

// Mini lecteur mobile (façon Apple Music / Spotify) : carte compacte au-dessus des onglets,
// pochette + titre + artiste, lecture/pause et suivant, fine barre de progression.
// Toucher ouvre le lecteur plein écran, appui long ouvre le menu du titre.
export const MobilePlayerbar = () => {
    const { t } = useTranslation();
    const setFullScreenPlayerStore = useSetFullScreenPlayerStore();
    const { setStore } = useFullScreenPlayerStoreActions();
    const currentSong = usePlayerSong();
    const status = usePlayerStatus();
    const { mediaNext, mediaTogglePlayPause } = usePlayer();
    const isRadioActive = useIsRadioActive();
    const { currentStationArt, metadata: radioMetadata, stationName } = useRadioPlayer();
    const timestamp = usePlayerTimestamp();

    const isSongDefined = Boolean(currentSong?.id);
    const isPlaying = status === PlayerStatus.PLAYING;
    const title = isRadioActive ? radioMetadata?.title || stationName : currentSong?.name;
    const subtitle = isRadioActive
        ? radioMetadata?.artist || stationName
        : currentSong?.artists?.map((artist) => artist.name).join(', ');
    const duration = currentSong?.duration ? currentSong.duration / 1000 : 0;
    const progress = !isRadioActive && duration > 0 ? Math.min(1, timestamp / duration) : 0;

    const openFullScreenPlayer = () => {
        if (!isSongDefined && !isRadioActive) return;
        setStore({ activeTab: 'player' });
        setFullScreenPlayerStore({ expanded: true });
    };

    const openContextMenu = (e: MouseEvent<HTMLDivElement>) => {
        e.preventDefault();
        if (!currentSong || isRadioActive) return;
        ContextMenuController.call({
            cmd: { items: [currentSong], type: LibraryItem.SONG },
            event: e,
        });
    };

    return (
        <div className={styles.container}>
            <div
                className={clsx(styles.card, PlaybackSelectors.mediaPlayer)}
                onClick={openFullScreenPlayer}
                onContextMenu={openContextMenu}
                role="button"
            >
                {(isSongDefined || isRadioActive) && (
                    <div className={styles.image}>
                        <ItemImage
                            blurHash={isRadioActive ? null : currentSong?.blurHash}
                            className={clsx(
                                styles.playerbarImage,
                                PlaybackSelectors.playerCoverArt,
                            )}
                            enableDebounce={false}
                            enableViewport={false}
                            explicitStatus={isRadioActive ? undefined : currentSong?.explicitStatus}
                            fetchPriority="high"
                            id={isRadioActive ? currentStationArt?.imageId : currentSong?.imageId}
                            itemType={LibraryItem.SONG}
                            thumbHash={isRadioActive ? null : currentSong?.thumbHash}
                            type="table"
                        />
                    </div>
                )}
                <div className={styles.metadata}>
                    <Text
                        className={PlaybackSelectors.songTitle}
                        fw={600}
                        overflow="hidden"
                        size="sm"
                        truncate
                    >
                        {title || t('player.nothingPlaying')}
                    </Text>
                    {subtitle && (
                        <Text
                            className={PlaybackSelectors.songArtist}
                            isMuted
                            overflow="hidden"
                            size="xs"
                            truncate
                        >
                            {subtitle}
                        </Text>
                    )}
                </div>
                <ActionIcon
                    aria-label={isPlaying ? t('player.pause') : t('player.play')}
                    disabled={!isSongDefined && !isRadioActive}
                    icon={isPlaying ? 'mediaPause' : 'mediaPlay'}
                    iconProps={{ fill: 'default', size: 'xl' }}
                    onClick={(e) => {
                        e.stopPropagation();
                        mediaTogglePlayPause();
                    }}
                    size="xl"
                    variant="subtle"
                />
                <ActionIcon
                    aria-label={t('player.next')}
                    disabled={!isSongDefined || isRadioActive}
                    icon="mediaNext"
                    iconProps={{ fill: 'default', size: 'lg' }}
                    onClick={(e) => {
                        e.stopPropagation();
                        mediaNext(e.altKey);
                    }}
                    size="xl"
                    variant="subtle"
                />
                {isSongDefined && !isRadioActive && (
                    <div aria-hidden className={styles.progress}>
                        <div
                            className={styles.progressFill}
                            style={{ transform: `scaleX(${progress})` }}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};
