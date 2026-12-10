import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useJamStore } from '/@/renderer/features/jam/jam-store';
import { NAS_PUBLIC_BASE, nasFetch } from '/@/renderer/features/web-search/nas-fetch';
import { Button } from '/@/shared/components/button/button';
import { Group } from '/@/shared/components/group/group';
import { Popover } from '/@/shared/components/popover/popover';
import { Stack } from '/@/shared/components/stack/stack';
import { TextInput } from '/@/shared/components/text-input/text-input';
import { Text } from '/@/shared/components/text/text';
import { toast } from '/@/shared/components/toast/toast';

export const JamButton = () => {
    const { t } = useTranslation();
    const token = useJamStore((s) => s.token);
    const [loading, setLoading] = useState(false);
    // Lien public : les invités ne sont pas forcément sur le réseau local
    const url = token ? `${NAS_PUBLIC_BASE}/j/${token}` : '';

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

    return (
        <Popover position="top-end" withArrow>
            <Popover.Target>
                <Button
                    onClick={(e) => e.stopPropagation()}
                    size="compact-xs"
                    style={{ color: token ? 'var(--theme-colors-primary)' : undefined }}
                    uppercase
                    variant="transparent"
                >
                    {t('player.jam')}
                </Button>
            </Popover.Target>
            <Popover.Dropdown maw={360} onClick={(e) => e.stopPropagation()} p="sm">
                <Stack gap="sm">
                    <Text size="sm">{t('player.jamDescription')}</Text>
                    {token ? (
                        <>
                            <TextInput
                                onFocus={(e) => e.currentTarget.select()}
                                readOnly
                                value={url}
                            />
                            <Group grow>
                                <Button onClick={copy} variant="filled">
                                    {t('player.jamCopy')}
                                </Button>
                                <Button onClick={stop} variant="default">
                                    {t('player.jamStop')}
                                </Button>
                            </Group>
                        </>
                    ) : (
                        <Button loading={loading} onClick={start} variant="filled">
                            {t('player.jamStart')}
                        </Button>
                    )}
                </Stack>
            </Popover.Dropdown>
        </Popover>
    );
};
