import { openContextModal } from '@mantine/modals';

export const openLyricsSettingsModal = (settingsKey: string = 'default') => {
    openContextModal({
        innerProps: { settingsKey },
        modal: 'lyricsSettings',
        overlayProps: {
            blur: 0,
            opacity: 0,
        },
        size: 'xl',
        transitionProps: {
            transition: 'pop',
        },
        // Plein écran sur mobile : la croix est la seule sortie
        withCloseButton: window.matchMedia('(max-width: 768px)').matches,
    });
};
