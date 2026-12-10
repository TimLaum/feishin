import { useDebouncedValue } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './jam-join.module.css';

import { NAS_PUBLIC_BASE, nasFetch } from '/@/renderer/features/web-search/nas-fetch';
import { useCurrentServer } from '/@/renderer/store';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { Badge } from '/@/shared/components/badge/badge';
import { Icon } from '/@/shared/components/icon/icon';
import { Stack } from '/@/shared/components/stack/stack';
import { TextInput } from '/@/shared/components/text-input/text-input';
import { Text } from '/@/shared/components/text/text';
import { toast } from '/@/shared/components/toast/toast';

interface JamResult {
    album?: string;
    artist: string;
    cover_url?: string;
    deezer_id?: null | number;
    duration?: number;
    song_id?: string;
    source?: string;
    title: string;
    youtube_url?: null | string;
}

const key = (r: JamResult) => `${r.title}|${r.artist}`.toLowerCase();

/** Rejoindre le jam d'un autre compte depuis l'appli : même recherche et ajout que la page invités. */
export const JamJoin = ({ token }: { token: string }) => {
    const { t } = useTranslation();
    const username = useCurrentServer()?.username ?? '';
    const [query, setQuery] = useState('');
    const [debounced] = useDebouncedValue(query.trim(), 350);
    const [added, setAdded] = useState<Record<string, 'done' | 'loading'>>({});

    const { data, isFetching } = useQuery({
        enabled: debounced.length > 0,
        queryFn: async () => {
            const res = await nasFetch(`/j/${token}/search?q=${encodeURIComponent(debounced)}`);
            if (!res.ok) throw new Error(res.statusText);
            return (await res.json()) as { library: JamResult[]; web: JamResult[] };
        },
        queryKey: ['jam-search', token, debounced],
    });

    const inLibrary = new Set(data?.library.map(key));
    const web = data?.web.filter((r) => !inLibrary.has(key(r))) ?? [];

    const add = async (r: JamResult) => {
        const k = key(r);
        setAdded((s) => ({ ...s, [k]: 'loading' }));
        const body = r.song_id
            ? { song_id: r.song_id }
            : {
                  track: {
                      album: r.album ?? '',
                      artist: r.artist,
                      cover_url: r.cover_url ?? '',
                      deezer_id: r.deezer_id,
                      duration: r.duration ?? 0,
                      source: r.source ?? '',
                      title: r.title,
                      youtube_url: r.youtube_url,
                  },
              };
        try {
            const res = await nasFetch(`/j/${token}/add`, {
                body: JSON.stringify({ by: username, ...body }),
                headers: { 'Content-Type': 'application/json' },
                method: 'POST',
            });
            if (!res.ok)
                throw new Error((await res.json().catch(() => null))?.detail ?? res.statusText);
            setAdded((s) => ({ ...s, [k]: 'done' }));
            toast.success({ message: r.title, title: t('player.jamAdded') });
        } catch (error) {
            setAdded((s) => {
                const next = { ...s };
                delete next[k];
                return next;
            });
            toast.error({ message: (error as Error).message, title: t('player.jamError') });
        }
    };

    const row = (r: JamResult) => {
        const state = added[key(r)];
        return (
            <div className={styles.row} key={key(r)}>
                <img
                    alt=""
                    className={styles.cover}
                    loading="lazy"
                    src={
                        r.song_id ? `${NAS_PUBLIC_BASE}/j/${token}/cover/${r.song_id}` : r.cover_url
                    }
                />
                <div className={styles.text}>
                    <Text fw={600} size="sm" truncate>
                        {r.title}
                    </Text>
                    <Text isMuted size="xs" truncate>
                        {!r.song_id && <Badge mr={6}>{t('player.jamToDownload')}</Badge>}
                        {r.artist}
                    </Text>
                </div>
                <ActionIcon
                    aria-label={t('player.jamAddSong')}
                    disabled={Boolean(state)}
                    icon={state === 'done' ? 'check' : 'add'}
                    loading={state === 'loading'}
                    onClick={() => add(r)}
                    radius="xl"
                    size="lg"
                    variant={state === 'done' ? 'subtle' : 'filled'}
                />
            </div>
        );
    };

    return (
        <Stack gap="sm">
            <TextInput
                autoFocus
                leftSection={<Icon icon="search" />}
                onChange={(e) => setQuery(e.currentTarget.value)}
                placeholder={t('player.jamSearchPlaceholder')}
                value={query}
            />
            {isFetching && !data && (
                <Text isMuted size="sm">
                    …
                </Text>
            )}
            {data && !data.library.length && !web.length && (
                <Text isMuted size="sm">
                    {t('player.jamNoResult')}
                </Text>
            )}
            {Boolean(data?.library.length) && (
                <Text fw={600} isMuted size="xs" tt="uppercase">
                    {t('player.jamInLibrary')}
                </Text>
            )}
            {data?.library.map(row)}
            {Boolean(web.length) && (
                <Text fw={600} isMuted size="xs" tt="uppercase">
                    {t('player.jamOnWeb')}
                </Text>
            )}
            {web.map(row)}
        </Stack>
    );
};
