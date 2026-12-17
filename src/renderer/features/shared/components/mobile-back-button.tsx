import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';

import { useIsMobile } from '/@/renderer/hooks/use-is-mobile';
import { AppRoute } from '/@/renderer/router/routes';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';

// Pages de détail (albumId, playlistId...) : une app installée sur iOS n'a pas de bouton retour
export const MobileBackButton = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const isMobile = useIsMobile();
    const isDetailPage = Object.keys(useParams()).some((param) => param.endsWith('Id'));

    if (!isMobile || !isDetailPage) return null;

    return (
        <ActionIcon
            aria-label={t('common.back')}
            icon="arrowLeftS"
            iconProps={{ size: 'xl' }}
            // idx = position dans l'historique (react-router) ; 0 = page ouverte directement
            onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate(AppRoute.HOME))}
            size={44}
            variant="transparent"
        />
    );
};
