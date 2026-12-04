import spotifeishinCss from './spotifeishin.css?inline';

import { AppThemeConfiguration } from '/@/shared/themes/app-theme-types';

export const spotifeishin: AppThemeConfiguration = {
    colors: {
        background: '#0E0E10',
        'background-alternate': '#070708',
        foreground: '#F5F5F7',
        'foreground-muted': '#A1A1A6',
        primary: '#1DB954',
        'state-info': '#1ED760',
        surface: '#18181B',
    },
    mode: 'dark',
    stylesheets: [spotifeishinCss],
};
