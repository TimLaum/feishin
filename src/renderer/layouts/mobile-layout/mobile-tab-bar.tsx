import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { generatePath, Link, useLocation } from 'react-router';

import styles from './mobile-tab-bar.module.css';

import { SidebarIcon } from '/@/renderer/features/sidebar/components/sidebar-icon';
import { AppRoute } from '/@/renderer/router/routes';
import { Icon } from '/@/shared/components/icon/icon';
import { LibraryItem } from '/@/shared/types/domain-types';

const SEARCH_ROUTE = generatePath(AppRoute.SEARCH, { itemType: LibraryItem.SONG });

// Navigation principale sur mobile (barre d'onglets iOS) ; le reste est dans le menu « Plus »
const TABS = [
    {
        label: 'page.mobileTabs.home',
        match: (p: string) => p === AppRoute.HOME,
        route: AppRoute.HOME,
    },
    {
        label: 'page.mobileTabs.search',
        match: (p: string) => p.startsWith('/search'),
        route: SEARCH_ROUTE,
    },
    {
        label: 'page.mobileTabs.playlists',
        match: (p: string) => p.startsWith(AppRoute.PLAYLISTS),
        route: AppRoute.PLAYLISTS,
    },
    {
        label: 'page.mobileTabs.favorites',
        match: (p: string) => p.startsWith(AppRoute.FAVORITES),
        route: AppRoute.FAVORITES,
    },
    {
        label: 'page.mobileTabs.download',
        match: (p: string) => p.startsWith(AppRoute.WEB_SEARCH),
        route: AppRoute.WEB_SEARCH,
    },
] as const;

export const MobileTabBar = ({ onOpenMenu }: { onOpenMenu: () => void }) => {
    const { t } = useTranslation();
    const { pathname } = useLocation();

    return (
        <nav aria-label={t('page.mobileTabs.label')} className={styles.tabBar}>
            {TABS.map((tab) => {
                const isActive = tab.match(pathname);
                return (
                    <Link
                        aria-current={isActive ? 'page' : undefined}
                        className={clsx(styles.tab, { [styles.active]: isActive })}
                        key={tab.route}
                        to={tab.route}
                    >
                        <SidebarIcon active={isActive} route={tab.route} size="1.4em" />
                        <span>{t(tab.label)}</span>
                    </Link>
                );
            })}
            <button className={styles.tab} onClick={onOpenMenu} type="button">
                <Icon icon="menu" size="1.4em" />
                <span>{t('page.mobileTabs.more')}</span>
            </button>
        </nav>
    );
};
