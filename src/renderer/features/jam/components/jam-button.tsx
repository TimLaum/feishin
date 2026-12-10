import { openModal } from '@mantine/modals';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './jam-join.module.css';

import { JamJoin } from '/@/renderer/features/jam/components/jam-join';
import { useJamStore } from '/@/renderer/features/jam/jam-store';
import { NAS_PUBLIC_BASE, nasFetch } from '/@/renderer/features/web-search/nas-fetch';
import { useCurrentServer } from '/@/renderer/store';
import { Button } from '/@/shared/components/button/button';
import { Group } from '/@/shared/components/group/group';
import { Popover, PopoverProps } from '/@/shared/components/popover/popover';
import { Stack } from '/@/shared/components/stack/stack';
import { TextInput } from '/@/shared/components/text-input/text-input';
import { Text } from '/@/shared/components/text/text';
import { toast } from '/@/shared/components/toast/toast';

interface OpenJam {
    count: number;
    host: string;
    token: string;
}

export const JamButton = ({ position = 'top-end' }: { position?: PopoverProps['position'] }) => {
    const { t } = useTranslation();
    const token = useJamStore((s) => s.token);
    const username = useCurrentServer()?.username;
    const [opened, setOpened] = useState(false);
    const [loading, setLoading] = useState(false);
    // Lien public : les invités ne sont pas forcément sur le réseau local
    const url = token ? `${NAS_PUBLIC_BASE}/j/${token}` : '';

    // Jams des autres comptes, à rejoindre sans passer par le lien
    const { data: openJams } = useQuery({
        enabled: opened && !token,
        queryFn: async () => {
            const res = await nasFetch('/jams');
            return res.ok ? ((await res.json()) as OpenJam[]) : [];
        },
        queryKey: ['jams'],
        refetchInterval: 10_000,
    });
    const others = openJams?.filter((jam) => jam.host !== username) ?? [];

    const start = async () => {
        setLoading(true);
        try {
            const res = await nasFetch('/jam', { method: 'POST' });
            if (!res.ok)
                throw new Error((await res.json().catch(() => null))?.detail ?? res.statusText);
            useJamStore.getState().start((await res.json()).token);
        } catch (error) {
            toast.error({ message: (error as Error).message, title: t('player.jamError') });
        } finally {
            setLoading(false);
        }
    };

    const stop = () => {
        nasFetch(`/jam/${token}`, { method: 'DELETE' }).catch(() => {});
        useJamStore.getState().stop();
    };

    const copy = () =>
        navigator.clipboard
            .writeText(url)
            .then(() => toast.success({ message: t('player.jamCopied') }))
            .catch(() => {});

    const join = (jam: OpenJam) => {
        setOpened(false);
        openModal({
            children: <JamJoin token={jam.token} />,
            title: t('player.jamOf', { host: jam.host }),
        });
    };

    return (
        <Popover onChange={setOpened} opened={opened} position={position} withArrow>
            <Popover.Target>
                <Button
                    onClick={(e) => {
                        e.stopPropagation();
                        setOpened((o) => !o);
                    }}
                    size="compact-xs"
                    style={{ color: token ? 'var(--theme-colors-primary)' : undefined }}
                    uppercase
                    variant="transparent"
                >
                    {t('player.jam')}
                </Button>
            </Popover.Target>
            <Popover.Dropdown maw={340} onClick={(e) => e.stopPropagation()} p="md">
                {token ? (
                    <Stack gap="sm">
                        <img alt={t('player.jamQr')} className={styles.qr} src={`${url}/qr.svg`} />
                        <Text size="sm" ta="center">
                            {t('player.jamScan')}
                        </Text>
                        <TextInput onFocus={(e) => e.currentTarget.select()} readOnly value={url} />
                        <Group grow>
                            <Button onClick={copy} variant="filled">
                                {t('player.jamCopy')}
                            </Button>
                            <Button onClick={stop} variant="default">
                                {t('player.jamStop')}
                            </Button>
                        </Group>
                    </Stack>
                ) : (
                    <Stack gap="sm">
                        <Text size="sm">{t('player.jamDescription')}</Text>
                        <Button loading={loading} onClick={start} variant="filled">
                            {t('player.jamStart')}
                        </Button>
                        {others.length > 0 && (
                            <>
                                <Text fw={600} isMuted size="xs" tt="uppercase">
                                    {t('player.jamOpen')}
                                </Text>
                                {others.map((jam) => (
                                    <Button
                                        justify="space-between"
                                        key={jam.token}
                                        onClick={() => join(jam)}
                                        rightSection={
                                            <Text isMuted size="xs">
                                                {t('player.jamSongs', { count: jam.count })}
                                            </Text>
                                        }
                                        variant="default"
                                    >
                                        {t('player.jamJoin', { host: jam.host })}
                                    </Button>
                                ))}
                            </>
                        )}
                    </Stack>
                )}
            </Popover.Dropdown>
        </Popover>
    );
};
