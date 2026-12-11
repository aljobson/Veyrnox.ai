// Build 83's drawer: Home, Tools, Assets, then Help. Creative tools remains a first-class destination in Tools.
import type { MenuIcon } from './menuIcons';

export type MenuItem = { key: string; label: string; href: string; icon: MenuIcon; hint?: string };
export type MenuSection = { id: 'tools' | 'assets'; label: string; items: MenuItem[] };

export const HOME_ICON: MenuIcon = 'house';

export const MENU_SECTIONS: MenuSection[] = [
    {
        id: 'tools',
        label: 'menu.tools',
        items: [
            { key: 'create', label: 'menu.create', href: '/create', icon: 'image' },
            { key: 'tools', label: 'menu.toolDirectory', href: '/create/tools', icon: 'wrench' },
            { key: 'features', label: 'menu.features', href: '/features', icon: 'sparkle' },
            { key: 'videoEditor', label: 'menu.videoEditor', href: '/smart-cut', icon: 'film', hint: 'menu.smartCutHint' },
            { key: 'musicEditor', label: 'menu.musicEditor', href: '/beats', icon: 'audio' },
            { key: 'publish', label: 'menu.publish', href: '/publish', icon: 'send' },
            { key: 'cinema', label: 'menu.cinema', href: '/cinema', icon: 'slate' },
        ],
    },
    {
        id: 'assets',
        label: 'menu.assets',
        items: [
            { key: 'library', label: 'menu.library', href: '/library', icon: 'play' },
            { key: 'brandKit', label: 'menu.brandKit', href: '/brand-kit', icon: 'palette' },
            { key: 'credits', label: 'menu.credits', href: '/credits', icon: 'coins' },
            { key: 'chat', label: 'menu.chat', href: '/chat', icon: 'chat' },
        ],
    },
];

export const MENU_FOOTER: MenuItem[] = [
    { key: 'help', label: 'menu.help', href: '/help', icon: 'help' },
];

// The item whose screen you are on: the longest menu href that is the current path or a parent of it, so Create is not
// lit while you are in the Video agent. Home is lit only on the home screen.
export function activeItemKey(pathname: string): string | null {
    if (pathname === '/' || pathname === '') return 'home';
    if (pathname === '/edit' || pathname.startsWith('/edit/')) return 'videoEditor';
    let best: { key: string; length: number } | null = null;
    if (['/music-tab', '/audio', '/instruments'].some((p) => pathname === p || pathname.startsWith(`${p}/`))) return 'create';
    for (const item of [...MENU_SECTIONS.flatMap((s) => s.items), ...MENU_FOOTER]) {
        if ((pathname === item.href || pathname.startsWith(`${item.href}/`)) && (!best || item.href.length > best.length)) best = { key: item.key, length: item.href.length };
    }
    return best?.key ?? null;
}
