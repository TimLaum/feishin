import { openContextModal } from '@mantine/modals';

export const openFullScreenPlayerSettingsModal = () => {
    openContextModal({
        innerProps: {},
        modal: 'fullScreenPlayerSettings',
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
