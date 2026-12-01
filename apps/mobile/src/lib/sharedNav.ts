// ADR-0380 phase 7: the same five main destinations as the web (Home, Create, Music, Editor, Library), with everything
// else under More. Off unless the build sets EXPO_PUBLIC_SHARED_NAV_ENABLED; off is the menu in menu.ts, untouched.
import { mobileFeature, type MobileFeatureId } from './featureRegistry';
import { MENU_SECTIONS, type MenuItem } from './menu';
import type { MenuIcon } from './menuIcons';

export const sharedNavEnabled = (value: string | undefined = process.env.EXPO_PUBLIC_SHARED_NAV_ENABLED): boolean => value === 'true';

// The Music tab shows the Audio hub. /audio stays the stack screen every other entry opens.
export const MUSIC_TAB = '/music-tab';

export type SharedMenuSection = { readonly id: 'main' | 'more'; readonly label: string | null; readonly items: readonly MenuItem[] };

const MAIN: readonly MobileFeatureId[] = ['create', 'audio', 'editor', 'library'];
const MORE: readonly MobileFeatureId[] = ['publish', 'features', 'smartCut', 'cinema', 'brandKit', 'credits', 'chat'];
const ALL: readonly MenuItem[] = MENU_SECTIONS.flatMap((section) => section.items);

const row = (key: string): MenuItem[] => ALL.filter((item) => item.key === key).map((item) => key === 'audio'
    ? { ...item, label: 'audioHub.music.title', href: MUSIC_TAB, icon: mobileFeature('music').icon as MenuIcon, hint: 'audioHub.home.body' }
    : item);

// A row added to the drawer later is never lost: it joins the end of More.
const unlisted = ALL.filter((item) => ![...MAIN, ...MORE].some((key) => key === item.key));

export const SHARED_MENU_SECTIONS: readonly SharedMenuSection[] = [
    { id: 'main', label: null, items: MAIN.flatMap(row) },
    { id: 'more', label: 'editorSimple.more', items: [...MORE.flatMap(row), ...unlisted] },
];
