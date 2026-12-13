import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useMetadataEditor } from '../hooks/use-metadata-editor';
import {
    getFrontCover,
    getRelease,
    type MbCandidate,
    releaseToTags,
    searchRecordings,
} from '../utils/musicbrainz';
import styles from './musicbrainz-panel.module.css';

import { Checkbox } from '/@/shared/components/checkbox/checkbox';
import { Group } from '/@/shared/components/group/group';
import { ScrollArea } from '/@/shared/components/scroll-area/scroll-area';
import { Spinner } from '/@/shared/components/spinner/spinner';
import { Stack } from '/@/shared/components/stack/stack';
import { TextInput } from '/@/shared/components/text-input/text-input';
import { Text } from '/@/shared/components/text/text';
import { toast } from '/@/shared/components/toast/toast';
import { useDebouncedValue } from '/@/shared/hooks/use-debounced-value';
import { Song } from '/@/shared/types/domain-types';

const formatLength = (ms?: number) => {
    if (!ms) return '';
    const seconds = Math.round(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const firstValue = (value: unknown) =>
    (Array.isArray(value) ? value[0] : value) as string | undefined;

// Paroles : LRCLib (API publique, CORS ouvert), synchronisées d'abord. Fetch direct depuis
// le renderer comme MusicBrainz/Cover Art Archive : même code en web et sur PC.
interface LrcLibResult {
    instrumental?: boolean;
    name: string;
    plainLyrics: null | string;
    syncedLyrics: null | string;
}

const fetchLyrics = async (
    artist: string,
    title: string,
    durationMs?: number,
): Promise<null | string> => {
    const params = new URLSearchParams({ artist_name: artist, track_name: title });
    if (durationMs) params.set('duration', String(Math.round(durationMs / 1000)));
    const response = await fetch(`https://lrclib.net/api/search?${params}`, {
        signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`LRCLib : HTTP ${response.status}`);
    const results = (await response.json()) as LrcLibResult[];
    const usable = results.filter((r) => !r.instrumental && (r.syncedLyrics || r.plainLyrics));
    const normalized = title.trim().toLowerCase();
    const exact = usable.find((r) => r.syncedLyrics && r.name.trim().toLowerCase() === normalized);
    return (
        exact?.syncedLyrics ??
        usable.find((r) => r.syncedLyrics)?.syncedLyrics ??
        usable[0]?.plainLyrics ??
        null
    );
};

interface MusicBrainzPanelProps {
    editor: ReturnType<typeof useMetadataEditor>;
    onApplied: (tab: 'artwork' | 'tags') => void;
    // null quand plusieurs morceaux sont édités en même temps
    song: null | Song;
}

/**
 * Recherche titre + artiste sur MusicBrainz ; un clic sur un résultat remplit tous les champs
 * (plus la pochette Cover Art Archive et les paroles LRCLib) dans l'éditeur. Rien n'est écrit
 * avant « Enregistrer ».
 */
export const MusicBrainzPanel = ({
    editor,
    onApplied,
    song: scopedSong,
}: MusicBrainzPanelProps) => {
    const { t } = useTranslation();
    const [artworkOnly, setArtworkOnly] = useState(false);
    // pochette seule : la même image va à tous les morceaux sélectionnés, le 1er sert à la recherche
    const song = scopedSong ?? (artworkOnly ? (editor.resolvedSongs[0] ?? null) : null);
    const current = new Map(editor.sortedFieldEntries);
    const [title, setTitle] = useState(firstValue(current.get('title')) ?? song?.name ?? '');
    const [artist, setArtist] = useState(
        firstValue(current.get('artist')) ?? song?.artistName ?? '',
    );
    const [applyingKey, setApplyingKey] = useState<null | string>(null);

    const [debouncedTitle = ''] = useDebouncedValue(title, 600);
    const [debouncedArtist = ''] = useDebouncedValue(artist, 600);

    const { data, error, isFetching } = useQuery({
        enabled: !!song && !!(debouncedTitle.trim() || debouncedArtist.trim()),
        queryFn: ({ signal }) =>
            searchRecordings(debouncedTitle, debouncedArtist, song?.duration, signal),
        queryKey: ['musicbrainz-search', debouncedTitle, debouncedArtist, song?.duration],
        retry: false,
        staleTime: Infinity,
    });

    const artworkOnlyCheckbox = (
        <Checkbox
            checked={artworkOnly}
            label={t('page.itemDetail.musicbrainzArtworkOnly')}
            onChange={(e) => setArtworkOnly(e.currentTarget.checked)}
        />
    );

    if (!song) {
        return (
            <Stack gap="xs" pt="xs">
                {artworkOnlyCheckbox}
                <Text isMuted>{t('page.itemDetail.musicbrainzSingleOnly')}</Text>
            </Stack>
        );
    }

    const applyArtwork = async (candidate: MbCandidate) => {
        const cover = await getFrontCover(candidate.releaseId);
        if (!cover) throw new Error(t('page.itemDetail.musicbrainzNoCover'));
        editor.applyArtworkBytes(cover.bytes, cover.mimeType);
        toast.success({ message: t('page.itemDetail.musicbrainzArtworkApplied') });
        onApplied('artwork');
    };

    const apply = async (candidate: MbCandidate) => {
        if (applyingKey) return;
        setApplyingKey(candidate.key);
        try {
            if (artworkOnly) return await applyArtwork(candidate);
            // paroles lancées en parallèle de MusicBrainz ; jamais si des paroles sont déjà là
            const lyricsAlready = !!firstValue(new Map(editor.sortedFieldEntries).get('lyrics'));
            const lyricsPromise = lyricsAlready
                ? Promise.resolve(null)
                : fetchLyrics(
                      candidate.artist || song.artistName,
                      candidate.title || song.name,
                      song.duration,
                  ).catch((err) => {
                      console.warn('LRCLib :', err);
                      return null;
                  });
            const release = await getRelease(candidate.releaseId);
            const tags = releaseToTags(release, candidate);
            if (!tags) throw new Error(t('page.itemDetail.musicbrainzTrackNotFound'));

            const existing = new Set(editor.sortedFieldEntries.map(([key]) => key));
            for (const [key, value] of Object.entries(tags)) {
                const multi = editor.multiValueKeys.has(key);
                const fieldValue = Array.isArray(value)
                    ? multi
                        ? value
                        : value.join('; ')
                    : multi
                      ? [value]
                      : value;
                if (!existing.has(key)) editor.handleAddField(key);
                editor.handleFieldChange(key, fieldValue);
            }

            // pochette : bonus, son absence n'empêche pas d'appliquer les tags
            if (release['cover-art-archive']?.front) {
                const cover = await getFrontCover(release.id).catch(() => null);
                if (cover) editor.applyArtworkBytes(cover.bytes, cover.mimeType);
            }

            // paroles : bonus comme la pochette, n'empêche pas d'appliquer les tags
            const lyrics = await lyricsPromise;
            if (lyrics) {
                editor.handleAddField('lyrics');
                editor.handleFieldChange('lyrics', lyrics);
            }

            toast.success({ message: t('page.itemDetail.musicbrainzApplied') });
            onApplied('tags');
        } catch (err) {
            toast.error({ message: (err as Error).message });
        } finally {
            setApplyingKey(null);
        }
    };

    const results = data ?? [];

    return (
        <Stack gap="xs" pt="xs">
            {artworkOnlyCheckbox}
            <Group grow>
                <TextInput
                    label={t('common.title', 'Title')}
                    onChange={(e) => setTitle(e.currentTarget.value)}
                    value={title}
                />
                <TextInput
                    label={t('entity.artist', { count: 1 })}
                    onChange={(e) => setArtist(e.currentTarget.value)}
                    value={artist}
                />
            </Group>
            <ScrollArea className={styles.results}>
                {isFetching ? (
                    <Spinner container />
                ) : error ? (
                    <Text c="red">{(error as Error).message}</Text>
                ) : results.length === 0 ? (
                    <Text isMuted>{t('page.itemDetail.musicbrainzNoResult')}</Text>
                ) : (
                    <Stack gap={2}>
                        {results.map((candidate) => {
                            const diff =
                                candidate.lengthMs && song.duration
                                    ? Math.round((candidate.lengthMs - song.duration) / 1000)
                                    : null;
                            return (
                                <button
                                    className={clsx(styles.searchItem, {
                                        [styles.applying]: !!applyingKey,
                                        [styles.selected]: applyingKey === candidate.key,
                                    })}
                                    key={candidate.key}
                                    onClick={() => apply(candidate)}
                                >
                                    <Group justify="space-between" wrap="nowrap">
                                        {artworkOnly && (
                                            <img
                                                alt=""
                                                className={styles.thumb}
                                                loading="lazy"
                                                // pas de pochette sur Cover Art Archive : 404
                                                onError={(e) => {
                                                    e.currentTarget.style.visibility = 'hidden';
                                                }}
                                                src={`https://coverartarchive.org/release/${candidate.releaseId}/front-250`}
                                            />
                                        )}
                                        <Stack gap={0} style={{ flex: 1 }}>
                                            <Text fw={600}>{candidate.title}</Text>
                                            <Text isMuted>{candidate.artist}</Text>
                                            <Text isMuted size="sm">
                                                {[
                                                    candidate.releaseTitle +
                                                        (candidate.disambiguation
                                                            ? ` (${candidate.disambiguation})`
                                                            : ''),
                                                    candidate.releaseType,
                                                    candidate.date,
                                                    candidate.country,
                                                ]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </Text>
                                        </Stack>
                                        <Stack align="flex-end" gap={0}>
                                            <Text>{formatLength(candidate.lengthMs)}</Text>
                                            {diff !== null && (
                                                <Text
                                                    c={Math.abs(diff) <= 3 ? 'green' : 'orange'}
                                                    size="sm"
                                                >
                                                    {diff > 0 ? `+${diff}` : diff} s
                                                </Text>
                                            )}
                                        </Stack>
                                    </Group>
                                </button>
                            );
                        })}
                    </Stack>
                )}
            </ScrollArea>
            <Text isMuted size="sm">
                {t(
                    artworkOnly
                        ? 'page.itemDetail.musicbrainzArtworkHint'
                        : 'page.itemDetail.musicbrainzHint',
                )}
            </Text>
        </Stack>
    );
};
