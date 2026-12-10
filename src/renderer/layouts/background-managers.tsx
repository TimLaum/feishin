import { JamManager } from '/@/renderer/features/jam/components/jam-manager';
import { OfflineDownloadManager } from '/@/renderer/features/offline/components/offline-download-manager';
import { OfflineModeEffect } from '/@/renderer/features/offline/components/offline-mode-effect';
import { OfflineSyncManager } from '/@/renderer/features/offline/components/offline-sync-manager';
import { ServerReachabilityManager } from '/@/renderer/features/offline/components/server-reachability-manager';
import { OfflineAutoSkipHook } from '/@/renderer/features/offline/hooks/use-offline-auto-skip';
import { IosPrewarm } from '/@/renderer/features/player/components/ios-prewarm';
import { BatchManager } from '/@/renderer/features/web-search/components/batch-manager';
import { DownloadManager } from '/@/renderer/features/web-search/components/download-manager';
import { PlaylistImportManager } from '/@/renderer/features/web-search/components/playlist-import-manager';
import { SelectionBar } from '/@/renderer/features/web-search/components/selection-bar';
import { SimilarDrawer } from '/@/renderer/features/web-search/components/similar-drawer';

// Tâches de fond de l'app (téléchargements web et hors ligne, lots, imports, jam, détection du
// mode hors ligne) : montées par les deux mises en page, bureau et mobile
export const BackgroundManagers = () => (
    <>
        <DownloadManager />
        <BatchManager />
        <SelectionBar />
        <PlaylistImportManager />
        <SimilarDrawer />
        <OfflineDownloadManager />
        <OfflineSyncManager />
        <ServerReachabilityManager />
        <OfflineModeEffect />
        <OfflineAutoSkipHook />
        <JamManager />
        <IosPrewarm />
    </>
);
