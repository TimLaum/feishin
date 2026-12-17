import { Suspense, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useGridCarouselContainerQuery } from '/@/renderer/components/grid-carousel/grid-carousel-v2';
import { NativeScrollArea } from '/@/renderer/components/native-scroll-area/native-scroll-area';
import { AlbumInfiniteCarousel } from '/@/renderer/features/albums/components/album-infinite-carousel';
import { AlbumInfiniteFeatureCarousel } from '/@/renderer/features/home/components/album-infinite-feature-carousel';
import { AlbumInfiniteSingleFeatureCarousel } from '/@/renderer/features/home/components/album-infinite-single-feature-carousel';
import { FeaturedGenres } from '/@/renderer/features/home/components/featured-genres';
import { PlaylistInfiniteCarousel } from '/@/renderer/features/home/components/playlist-infinite-carousel';
import { OfflineHome } from '/@/renderer/features/offline/components/offline-home';
import { useIsOffline } from '/@/renderer/features/offline/hooks/use-is-offline';
import { isDailyMix, isOwnPlaylist } from '/@/renderer/features/playlists/utils';
import { AnimatedPage } from '/@/renderer/features/shared/components/animated-page';
import { LibraryContainer } from '/@/renderer/features/shared/components/library-container';
import { LibraryHeaderBar } from '/@/renderer/features/shared/components/library-header-bar';
import { PageErrorBoundary } from '/@/renderer/features/shared/components/page-error-boundary';
import { SongInfiniteCarousel } from '/@/renderer/features/songs/components/song-infinite-carousel';
import { useIsMobile } from '/@/renderer/hooks/use-is-mobile';
import {
    HomeFeatureStyle,
    HomeItem,
    useCurrentServer,
    useHomeFeature,
    useHomeFeatureStyle,
    useHomeItems,
    useWindowSettings,
} from '/@/renderer/store';
import { Spinner } from '/@/shared/components/spinner/spinner';
import { Stack } from '/@/shared/components/stack/stack';
import {
    AlbumListSort,
    LibraryItem,
    Playlist,
    ServerType,
    SongListSort,
    SortOrder,
} from '/@/shared/types/domain-types';
import { Platform } from '/@/shared/types/types';

// Fork : playlists générées chaque jour par mixes.py sur le NAS (« Mix du jour » en premier),
// seulement celles du compte connecté : ce sont ses goûts, pas ceux des autres
const selectMixes = (username: string) => (playlists: Playlist[]) =>
    playlists
        .filter((playlist) => isDailyMix(playlist) && isOwnPlaylist(playlist, username))
        .sort((a, b) =>
            a.name === 'Mix du jour'
                ? -1
                : b.name === 'Mix du jour'
                  ? 1
                  : a.name.localeCompare(b.name, 'fr'),
        );

const HomeRoute = () => {
    const { t } = useTranslation();
    const scrollAreaRef = useRef<HTMLDivElement>(null);
    const server = useCurrentServer();
    const mixesSelect = useMemo(() => selectMixes(server.username), [server.username]);
    const { windowBarStyle } = useWindowSettings();
    const homeFeature = useHomeFeature();
    const homeFeatureStyle = useHomeFeatureStyle();
    const homeItems = useHomeItems();
    const containerQuery = useGridCarouselContainerQuery();
    // Hors connexion, l'accueil ne montre que ce qui est téléchargé (façon Spotify)
    const isOffline = useIsOffline();
    const isMobile = useIsMobile();

    const isJellyfin = server?.type === ServerType.JELLYFIN;

    const carousels = {
        [HomeItem.MOST_PLAYED]: {
            enableRefresh: true,
            itemType: isJellyfin ? LibraryItem.SONG : LibraryItem.ALBUM,
            sortBy: isJellyfin ? SongListSort.PLAY_COUNT : AlbumListSort.PLAY_COUNT,
            sortOrder: SortOrder.DESC,
            title: t('page.home.mostPlayed'),
        },
        [HomeItem.PLAYLISTS]: {
            enableRefresh: true,
            title: t('page.home.playlists'),
        },
        [HomeItem.RANDOM]: {
            enableRefresh: true,
            itemType: LibraryItem.ALBUM,
            sortBy: AlbumListSort.RANDOM,
            sortOrder: SortOrder.ASC,
            title: t('page.home.explore'),
        },
        [HomeItem.RECENTLY_ADDED]: {
            enableRefresh: true,
            itemType: LibraryItem.ALBUM,
            sortBy: AlbumListSort.RECENTLY_ADDED,
            sortOrder: SortOrder.DESC,
            title: t('page.home.newlyAdded'),
        },
        [HomeItem.RECENTLY_PLAYED]: {
            enableRefresh: true,
            itemType: isJellyfin ? LibraryItem.SONG : LibraryItem.ALBUM,
            sortBy: isJellyfin ? SongListSort.RECENTLY_PLAYED : AlbumListSort.RECENTLY_PLAYED,
            sortOrder: SortOrder.DESC,
            title: t('page.home.recentlyPlayed'),
        },
        [HomeItem.RECENTLY_RELEASED]: {
            enableRefresh: true,
            itemType: LibraryItem.ALBUM,
            sortBy: AlbumListSort.RELEASE_DATE,
            sortOrder: SortOrder.DESC,
            title: t('page.home.recentlyReleased'),
        },
    };

    const sortedItems = homeItems.filter((item) => !item.disabled);

    const sortedCarousel = sortedItems
        .filter(
            (item) =>
                item.id !== HomeItem.GENRES &&
                item.id !== HomeItem.PLAYLISTS &&
                item.id !== HomeItem.MIXES,
        )
        .map((item) => ({
            ...carousels[item.id],
            uniqueId: item.id,
        }));

    return (
        <AnimatedPage>
            <NativeScrollArea
                pageHeaderProps={{
                    backgroundColor: 'var(--theme-colors-background)',
                    children: (
                        <LibraryHeaderBar>
                            <LibraryHeaderBar.Title>{t('page.home.title')}</LibraryHeaderBar.Title>
                        </LibraryHeaderBar>
                    ),
                    offset: 200,
                }}
                ref={scrollAreaRef}
            >
                <LibraryContainer>
                    <Stack
                        gap={isMobile ? 'xl' : '2xl'}
                        mb={isMobile ? 'xl' : '5rem'}
                        // 5rem = place des boutons de fenêtre du bureau
                        pt={isMobile ? 'sm' : windowBarStyle === Platform.WEB ? '5rem' : '3rem'}
                        px={isMobile ? 'md' : '2rem'}
                        ref={containerQuery.ref}
                    >
                        {isOffline && <OfflineHome />}
                        {!isOffline &&
                            homeFeature &&
                            homeFeatureStyle === HomeFeatureStyle.SINGLE && (
                                <AlbumInfiniteSingleFeatureCarousel />
                            )}
                        {!isOffline &&
                            homeFeature &&
                            homeFeatureStyle === HomeFeatureStyle.MULTIPLE && (
                                <AlbumInfiniteFeatureCarousel />
                            )}
                        {(isOffline ? [] : sortedItems).map((item) => {
                            if (item.id === HomeItem.GENRES) {
                                return <FeaturedGenres key="featured-genres" />;
                            }

                            if (item.id === HomeItem.MIXES) {
                                return (
                                    <PlaylistInfiniteCarousel
                                        containerQuery={containerQuery}
                                        enableRefresh
                                        itemLimit={200}
                                        key="home-mixes"
                                        select={mixesSelect}
                                        title={t('page.home.mixes')}
                                    />
                                );
                            }

                            if (item.id === HomeItem.PLAYLISTS) {
                                return (
                                    <PlaylistInfiniteCarousel
                                        containerQuery={containerQuery}
                                        enableRefresh={carousels[item.id].enableRefresh}
                                        key="home-playlists"
                                        title={t('page.home.playlists')}
                                    />
                                );
                            }

                            const carousel = sortedCarousel.find((c) => c.uniqueId === item.id);
                            if (!carousel) {
                                return null;
                            }

                            if (carousel.itemType === LibraryItem.ALBUM) {
                                return (
                                    <AlbumInfiniteCarousel
                                        containerQuery={containerQuery}
                                        enableRefresh={carousel.enableRefresh}
                                        key={`carousel-${carousel.uniqueId}`}
                                        queryKey={['home', 'album', carousel.uniqueId] as const}
                                        rowCount={1}
                                        sortBy={carousel.sortBy as AlbumListSort}
                                        sortOrder={carousel.sortOrder}
                                        title={carousel.title}
                                    />
                                );
                            }

                            if (carousel.itemType === LibraryItem.SONG) {
                                return (
                                    <SongInfiniteCarousel
                                        containerQuery={containerQuery}
                                        enableRefresh={carousel.enableRefresh}
                                        key={`carousel-${carousel.uniqueId}`}
                                        queryKey={['home', 'song', carousel.uniqueId] as const}
                                        rowCount={1}
                                        sortBy={carousel.sortBy as SongListSort}
                                        sortOrder={carousel.sortOrder}
                                        title={carousel.title}
                                    />
                                );
                            }

                            return null;
                        })}
                    </Stack>
                </LibraryContainer>
            </NativeScrollArea>
        </AnimatedPage>
    );
};

const HomeRouteWithBoundary = () => {
    return (
        <PageErrorBoundary>
            <Suspense fallback={<Spinner container />}>
                <HomeRoute />
            </Suspense>
        </PageErrorBoundary>
    );
};

export default HomeRouteWithBoundary;
