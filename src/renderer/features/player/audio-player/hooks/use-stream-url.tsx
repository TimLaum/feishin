import { QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { api } from '/@/renderer/api';
import {
    getOfflinePlaybackUrl,
    offlineKey,
    useOfflineStoreBase,
} from '/@/renderer/features/offline/store/offline-store';
import { nasFetch } from '/@/renderer/features/web-search/nas-fetch';
import { TranscodingConfig, usePlaybackType } from '/@/renderer/store';
import { isIOS } from '/@/renderer/utils/is-ios';
import { QueueSong } from '/@/shared/types/domain-types';

// iOS n'applique aucun gain côté client (volume en lecture seule, Web Audio coupé pour
// l'écran verrouillé). L'API musique sert un FLAC au volume égalisé, préparé en fichier
// (Range, reprise et avance dans le titre comme un fichier de la bibliothèque) ; à défaut,
// MP3 transcodé par Navidrome, qui applique le même ReplayGain mais sans Range.
const IOS_TRANSCODE: Partial<TranscodingConfig> = { bitrate: 320, enabled: true, format: 'mp3' };

export const iosStreamUrl = async (id: string): Promise<string> => {
    const res = await nasFetch(`/ios/url/${id}`);
    if (!res.ok) throw new Error(res.statusText);
    return (await res.json()).url;
};

// Même clé que useSongUrl sur iPhone (IOS_TRANSCODE, iosStream) : l'URL préparée d'avance est
// reprise telle quelle quand le titre devient le titre en cours
const iosQueryKey = (song: QueueSong) =>
    [
        song._serverId,
        'stream-url',
        song.id,
        song.updatedAt,
        IOS_TRANSCODE.bitrate,
        IOS_TRANSCODE.format,
        IOS_TRANSCODE.maxSampleRate,
        IOS_TRANSCODE.enabled,
        true,
    ] as const;

/** Prépare le fichier et l'URL d'un titre à venir (passage au suivant immédiat, écran verrouillé). */
export const prefetchIosSongUrl = (queryClient: QueryClient, song: QueueSong) =>
    queryClient.prefetchQuery({
        queryFn: () => iosStreamUrl(song.id),
        queryKey: iosQueryKey(song),
        staleTime: 60 * 60 * 1000,
    });

export function useSongUrl(
    song: QueueSong | undefined,
    current: boolean,
    userTranscode: Partial<TranscodingConfig>,
): string | undefined {
    const iosStream = isIOS && !userTranscode.enabled;
    const transcode = iosStream ? IOS_TRANSCODE : userTranscode;
    const prior = useRef(['', '']);
    // tags édités = fichier changé : l'ancienne URL (jeton de transcodage) n'est plus valable
    const priorKey = song ? `${song._uniqueId}:${song.updatedAt}` : '';
    const shouldReusePrior = Boolean(
        song?._serverId && current && prior.current[0] === priorKey && prior.current[1],
    );

    // Morceau téléchargé pour l'écoute hors ligne : lecture locale. Le sélecteur
    // ne sert qu'à re-rendre quand le téléchargement se termine.
    const isDownloaded = useOfflineStoreBase((s) =>
        song?._serverId ? s.entries[offlineKey(song._serverId, song.id)]?.status === 'done' : false,
    );
    // getOfflinePlaybackUrl dépend du type de lecteur : re-rendu s'il change
    usePlaybackType();
    const offlinePlaybackUrl = isDownloaded && song ? getOfflinePlaybackUrl(song) : undefined;

    const { data: queryStreamUrl } = useQuery({
        enabled: Boolean(song?._serverId) && !shouldReusePrior && !offlinePlaybackUrl,
        queryFn: () => {
            const navidrome = () =>
                api.controller.getStreamUrl({
                    apiClientProps: { serverId: song!._serverId },
                    query: {
                        bitrate: transcode.bitrate,
                        format: transcode.format,
                        id: song!.id,
                        maxSampleRate: transcode.maxSampleRate,
                        transcode: transcode.enabled ?? false,
                    },
                });
            return iosStream ? iosStreamUrl(song!.id).catch(navidrome) : navidrome();
        },
        queryKey: [
            song?._serverId,
            'stream-url',
            song?.id,
            song?.updatedAt,
            shouldReusePrior ? 'reuse-prior' : transcode.bitrate,
            shouldReusePrior ? 'reuse-prior' : transcode.format,
            shouldReusePrior ? 'reuse-prior' : transcode.maxSampleRate,
            shouldReusePrior ? 'reuse-prior' : transcode.enabled,
            iosStream,
        ] as const,
        staleTime: 60 * 1000,
    });

    useEffect(() => {
        if (!song?._serverId) {
            prior.current = ['', ''];
            return;
        }

        const resolvedUrl = offlinePlaybackUrl ?? queryStreamUrl;
        if (!resolvedUrl) {
            return;
        }

        // Save resolved URL to avoid restarting current track on transcode setting changes,
        // or when its offline download completes mid-play.
        if (prior.current[0] === priorKey && prior.current[1]) {
            return;
        }

        prior.current = [priorKey, resolvedUrl];
    }, [song?._serverId, priorKey, queryStreamUrl, offlinePlaybackUrl]);

    useEffect(() => {
        if (!song?._serverId) {
            prior.current = ['', ''];
        }
    }, [song?._serverId]);

    if (shouldReusePrior) {
        return prior.current[1];
    }

    return offlinePlaybackUrl ?? queryStreamUrl;
}

export const getSongUrl = async (
    song: QueueSong,
    transcode: Partial<TranscodingConfig>,
    skipAutoTranscode?: boolean,
    forRenderer?: boolean,
    startTime?: number,
) => {
    // Morceau téléchargé pour l'écoute hors ligne : lecture locale
    const offlineUrl = getOfflinePlaybackUrl(song);
    if (offlineUrl) {
        return offlineUrl;
    }

    const url = await api.controller.getStreamUrl({
        apiClientProps: { serverId: song._serverId },
        query: {
            bitrate: transcode.bitrate,
            container: song.container,
            format: transcode.format,
            forRenderer,
            id: song.id,
            maxSampleRate: transcode.maxSampleRate,
            sampleRate: song.sampleRate,
            skipAutoTranscode,
            startTime,
            transcode: transcode.enabled ?? false,
        },
    });

    return url;
};
