import type { VividHue } from '../theme';
import type { MenuIcon } from './menuIcons';

export type AppTab = { readonly name: 'index' | 'create' | 'editor' | 'library' | 'publish'; readonly href: '/' | '/create' | '/editor' | '/library' | '/publish'; readonly icon: MenuIcon; readonly label: string; readonly hue: VividHue };

// The five main destinations, in the order they stand in the bar.
export const APP_TABS: readonly AppTab[] = [
    { name: 'index', href: '/', icon: 'house', label: 'tabs.explore', hue: 'blue' },
    { name: 'create', href: '/create', icon: 'sparkle', label: 'tabs.create', hue: 'purple' },
    { name: 'editor', href: '/editor', icon: 'scissors', label: 'editor.title', hue: 'orange' },
    { name: 'library', href: '/library', icon: 'image', label: 'tabs.library', hue: 'green' },
    { name: 'publish', href: '/publish', icon: 'send', label: 'tabs.publish', hue: 'pink' },
];

// Steps that must be answered before the app opens. Everywhere else the bar stays on screen.
const SETUP_ROUTES = new Set(['welcome', 'first-run', 'analytics-consent', 'notification-primer']);

/** `segments` is expo-router's path of the open screen, such as ['(app)', '(tabs)', 'create'] or ['(app)', 'credits']. */
export const tabBarShown = (segments: readonly string[]): boolean => !SETUP_ROUTES.has(segments[1] ?? '');

/** Pages that are dark in every theme; the bar under them is dark too. */
export const darkPage = (segments: readonly string[]): boolean => segments[1] === 'editor' || (segments[1] === 'beats' && segments[2] === '[id]');

const tabNamed = (name: string | undefined): AppTab['name'] | null => APP_TABS.find(tab => tab.name === name)?.name ?? null;

/** The tab that is open, or null when a page is open on top of the tabs. */
export const openTab = (segments: readonly string[]): AppTab['name'] | null => segments[1] === '(tabs)' ? tabNamed(segments[2]) ?? 'index' : null;

/** The tab a page belongs to by its address, such as Publish for /publish/accounts; null when it belongs to none. */
export const sectionTab = (segments: readonly string[]): AppTab['name'] | null => openTab(segments) ?? tabNamed(segments[1]);
