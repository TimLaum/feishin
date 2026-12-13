import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { offlineApi } from '/@/renderer/features/offline/offline-api';
import {
    offlineActions,
    offlineKey,
    useOfflineStoreBase,
} from '/@/renderer/features/offline/store/offline-store';
import { ContextMenu } from '/@/shared/components/context-menu/context-menu';
import { toast } from '/@/shared/components/toast/toast';
import { Song } from '/@/shared/types/domain-types';

interface DownloadOfflineSongActionProps {
    items: Song[];
}

/**
 * Téléchargement hors ligne de titres isolés sur l'appareil (version web comme
 * Electron). Si les titres sont déjà téléchargés, l'option relance leur
 * téléchargement ; sinon elle les met en file pour l'écoute hors connexion.
 */
export const DownloadOfflineSongAction = ({ items }: DownloadOfflineSongActionProps) => {
    const { t } = useTranslation();
    const entries = useOfflineStoreBase((s) => s.entries);

    const isDownloaded =
        items.length > 0 &&
        items.every((song) => entries[offlineKey(song._serverId, song.id)]?.status === 'done');

    const onSelect = useCallback(() => {
        offlineActions().downloadSongs(items);
        toast.success({ message: t('action.downloadStarted', { count: items.length }) });
    }, [items, t]);

    if (!offlineApi || items.length === 0) {
        return null;
    }

    return (
        <ContextMenu.Item
            leftIcon={isDownloaded ? 'refresh' : 'arrowDownToLine'}
            onSelect={onSelect}
        >
            {isDownloaded
                ? t('page.contextMenu.redownloadOffline')
                : t('page.contextMenu.downloadOffline')}
        </ContextMenu.Item>
    );
};
