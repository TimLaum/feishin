import { useMediaQuery } from '@mantine/hooks';

// Un téléphone tourné dépasse 768 px de large : il doit rester sur la mise en page mobile
const MOBILE_QUERY = '(max-width: 768px), (pointer: coarse) and (max-height: 500px)';

export const useIsMobile = () => {
    // Valeur juste dès le premier rendu, sinon la version bureau s'affiche un instant
    const isMobile = useMediaQuery(MOBILE_QUERY, undefined, { getInitialValueInEffect: false });
    return isMobile;
};
