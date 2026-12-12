// The drawer, in the web sidebar's groups and order (app/veyrnox/_lib/studioNavigation.js): Home, then Tools (Create,
// Tools, Creative tools, Music Studio, Smart Cut, Editor, Publish, AI Social Streaming), then Assets (Library, Brand kit, Credits, LLM Chat), and Help at the foot like
// the web's "?" button. The drawer repeats the bottom tabs on purpose, so the two apps list the same destinations.
// Music Studio sits where the web sidebar has Audio and opens the editor's own list (/beats). Every href is an existing route; the
// drawer only navigates, it owns no screens.
import type { MenuIcon } from './menuIcons';
import { menuFeatures } from './featureRegistry';

export type MenuItem = { key: string; label: string; href: string; icon: MenuIcon; hint?: string };
export type MenuSection = { id: 'tools' | 'assets'; label: string; items: MenuItem[] };

export const HOME_ICON: MenuIcon = 'house';

const asMenuItem = (feature: ReturnType<typeof menuFeatures>[number]): MenuItem => ({
    key: feature.id,
    label: feature.menu?.labelKey ?? feature.titleKey,
    href: feature.href,
    icon: feature.icon as MenuIcon,
    ...(feature.menu?.hintKey ? { hint: feature.menu.hintKey } : {}),
});

export const MENU_SECTIONS: MenuSection[] = [
    { id: 'tools', label: 'menu.tools', items: menuFeatures('tools').map(asMenuItem) },
    { id: 'assets', label: 'menu.assets', items: menuFeatures('assets').map(asMenuItem) },
];

// Below the groups, as the web sidebar keeps Help at its foot.
export const MENU_FOOTER: MenuItem[] = menuFeatures('footer').map(asMenuItem);

// The item whose screen you are on: the longest menu href that is the current path or a parent of it, so a nested screen
// lights its own section. Home is lit only on the home screen.
export function activeItemKey(pathname: string): string | null {
    if (pathname === '/' || pathname === '') return 'home';
    // Audio and Instruments are reached from Create, so they light Create (Audio has no drawer row of its own).
    if (['/music-tab', '/audio', '/instruments'].some((p) => pathname === p || pathname.startsWith(`${p}/`))) return 'create';
    let best: { key: string; length: number } | null = null;
    for (const item of [...MENU_SECTIONS.flatMap((s) => s.items), ...MENU_FOOTER]) {
        if ((pathname === item.href || pathname.startsWith(`${item.href}/`)) && (!best || item.href.length > best.length)) best = { key: item.key, length: item.href.length };
    }
    return best?.key ?? null;
}
