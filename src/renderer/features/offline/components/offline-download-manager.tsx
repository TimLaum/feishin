import isElectron from 'is-electron';
import { useEffect, useMemo, useRef } from 'react';

import i18n from '/@/i18n/i18n';
import { api } from '/@/renderer/api';
import { getItemImageUrl } from '/@/renderer/components/item-image/item-image';
import { offlineApi } from '/@/renderer/features/offline/offline-api';
import {
    offlineActions,
    offlineKey,
    useOfflineProgressStore,
    useOfflineStoreBase,
    useServerUnreachable,
} from '/@/renderer/features/offline/store/offline-store';
import { iosStreamUrl } from '/@/renderer/features/player/audio-player/hooks/use-stream-url';
import { isIOS } from '/@/renderer/utils/is-ios';
import { toast } from '/@/shared/components/toast/toast';
import { LibraryItem } from '/@/shared/types/domain-types';

// Web (iPhone) : un titre à la fois, pour la mémoire et la bande passante
const MAX_CONCURRENT_DOWNLOADS = isElectron() ? 2 : 1;

/**
 * Monté au niveau du layout : fait avancer la file de téléchargements
 * hors ligne en arrière-plan, quelle que soit la page affichée.
 */
export const OfflineDownloadManager = () => {
    const entries = useOfflineStoreBase((s) => s.entries);
    const pendingDeletions = useOfflineStoreBase((s) => s.pendingDeletions);
    const settings = useOfflineStoreBase((s) => s.settings);
    const serverUnreachable = useServerUnreachable();
    // Clés en cours de traitement dans CE composant (garde anti-doublon,
    // couvre l'intervalle entre le déclenchement et la mise à jour du store)
    const inFlightRef = useRef<Set<string>>(new Set());
    const quotaToastRef = useRef(false);

    const totalSize = useMemo(
        () => Object.values(entries).reduce((total, entry) => total + (entry.size || 0), 0),
        [entries],
    );

    // Init après hydratation : reprise des téléchargements interrompus
    // + vérification que les fichiers marqués "done" existent toujours
    useEffect(() => {
        const downloads = offlineApi;
        if (!downloads) return undefined;

        const init = async () => {
            const { markError, resetInterrupted } = offlineActions();
            resetInterrupted();

            const doneEntries = Object.entries(useOfflineStoreBase.getState().entries).filter(
                ([, entry]) => entry.status === 'done' && entry.relPath,
            );
            if (doneEntries.length === 0) return;

            try {
                const relPaths = doneEntries.map(([, entry]) => entry.relPath!);
                const result = await downloads.verify(relPaths);
                for (const [key, entry] of doneEntries) {
                    if (entry.relPath && result[entry.relPath] === false) {
                        markError(key, 'File missing on disk');
                    }
                }
            } catch {
                // vérification best-effort
            }
        };

        const persistApi = useOfflineStoreBase.persist;
        if (persistApi.hasHydrated()) {
            init();
            return undefined;
        }
        const unsub = persistApi.onFinishHydration(() => init());
        return unsub;
    }, []);

    // Progression envoyée par le main process
    useEffect(() => {
        if (!offlineApi) return undefined;

        const unsubscribe = offlineApi.onProgress(({ key, received, total }) => {
            if (total > 0) {
                useOfflineProgressStore.setState({ [key]: Math.round((received / total) * 100) });
            }
        });

        return unsubscribe;
    }, []);

    // Fichiers devenus orphelins (désabonnement, titre retiré d'une playlist,
    // suppression manuelle) : effacement disque puis vidage de la file
    useEffect(() => {
        if (!offlineApi || pendingDeletions.length === 0) return;

        const paths = [...pendingDeletions];
        offlineApi
            .remove(paths)
            .catch(() => {})
            .finally(() => offlineActions().drainDeletions(paths));
    }, [pendingDeletions]);

    // Retour du serveur : les titres tombés en erreur pendant la coupure repartent
    const wasUnreachableRef = useRef(serverUnreachable);
    useEffect(() => {
        if (wasUnreachableRef.current && !serverUnreachable) {
            const { requeue } = offlineActions();
            for (const [key, entry] of Object.entries(useOfflineStoreBase.getState().entries)) {
                if (entry.status === 'error') requeue(key);
            }
        }
        wasUnreachableRef.current = serverUnreachable;
    }, [serverUnreachable]);

    // Démarre les téléchargements en attente (concurrence limitée)
    useEffect(() => {
        // Serveur hors d'atteinte : la file attend son retour au lieu d'échouer en boucle
        const downloads = offlineApi;
        if (!downloads || serverUnreachable || !navigator.onLine) return;

        // Limite de stockage : on laisse finir ce qui tourne, on n'en démarre plus
        if (settings.maxSizeBytes > 0 && totalSize >= settings.maxSizeBytes) {
            if (!quotaToastRef.current) {
                quotaToastRef.current = true;
                toast.warn({ message: i18n.t('page.offline.maxSizeReached') });
            }
            return;
        }
        quotaToastRef.current = false;

        // Les 'downloading' d'une session précédente sont remis en file par resetInterrupted
        const slots = MAX_CONCURRENT_DOWNLOADS - inFlightRef.current.size;
        if (slots <= 0) return;

        const queued = Object.entries(entries)
            .filter(([key, entry]) => entry.status === 'queued' && !inFlightRef.current.has(key))
            .sort(([, a], [, b]) => a.addedAt - b.addedAt)
            .slice(0, slots);

        for (const [key, entry] of queued) {
            inFlightRef.current.add(key);

            const run = async () => {
                const { markDone, markDownloading, markError } = offlineActions();
                const { song } = entry;

                try {
                    useOfflineProgressStore.setState({ [key]: 0 });
                    markDownloading(key);

                    // Qualité "originale" : le fichier tel quel. Sinon on demande au
                    // serveur un flux transcodé, bien plus léger sur le disque.
                    const isTranscoded = settings.quality === 'transcoded';
                    // iPhone : aucun gain appliqué à la lecture (iOS), on garde le FLAC égalisé
                    // (ReplayGain) que l'API musique sert déjà pour la lecture en ligne
                    const iosEqualized = isIOS && !isTranscoded;

                    const url = isTranscoded
                        ? await api.controller.getStreamUrl({
                              apiClientProps: { serverId: song._serverId },
                              query: {
                                  bitrate: settings.bitrate,
                                  format: settings.format,
                                  id: song.id,
                                  transcode: true,
                              },
                          })
                        : iosEqualized
                          ? await iosStreamUrl(song.id)
                          : api.controller.getDownloadUrl({
                                apiClientProps: { serverId: song._serverId },
                                query: { id: song.id },
                            });

                    if (!url) {
                        throw new Error('Unable to resolve download URL');
                    }

                    const result = await downloads.download({
                        container: isTranscoded
                            ? settings.format
                            : iosEqualized
                              ? 'flac'
                              : song.container,
                        // Navidrome ne remplit pas imageUrl : URL construite depuis imageId
                        coverUrl:
                            song.imageUrl ??
                            getItemImageUrl({
                                id: song.imageId || undefined,
                                itemType: LibraryItem.SONG,
                                type: 'itemCard',
                            }),
                        key: offlineKey(song._serverId, song.id),
                        url,
                    });

                    // Retiré pendant le téléchargement (désabonnement, tout supprimer) :
                    // personne ne réclame plus ce fichier, on l'efface
                    if (!useOfflineStoreBase.getState().entries[key]) {
                        await downloads.remove(
                            [result.relPath, result.coverRelPath].filter((path): path is string =>
                                Boolean(path),
                            ),
                        );
                        return;
                    }

                    markDone(key, {
                        coverRelPath: result.coverRelPath,
                        filePath: result.filePath,
                        relPath: result.relPath,
                        size: result.size,
                    });
                } catch (err) {
                    const message = err instanceof Error ? err.message : 'Download failed';
                    markError(key, message);
                    // Coupure en cours de route : pas d'avalanche de toasts, la reprise est auto
                    if (navigator.onLine && !useOfflineStoreBase.getState().serverUnreachable) {
                        toast.error({
                            message: `${song.name} - ${message}`,
                            title: i18n.t('page.offline.downloadFailed'),
                        });
                    }
                } finally {
                    inFlightRef.current.delete(key);
                }
            };

            run();
        }
    }, [entries, serverUnreachable, settings, totalSize]);

    return null;
};
