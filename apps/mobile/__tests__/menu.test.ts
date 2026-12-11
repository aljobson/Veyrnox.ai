import en from '../src/lib/i18n/messages/en';
import { MENU_FOOTER, MENU_SECTIONS } from '../src/lib/menu';
declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { existsSync: (p: string) => boolean; readFileSync: (p: string, e: 'utf8') => string };
const path = require('path') as { join: (...p: string[]) => string };

const ALL_ITEMS = [...MENU_SECTIONS.flatMap((section) => section.items), ...MENU_FOOTER];
const APP = path.join(__dirname, '..', 'src', 'app', '(app)');
const ROUTE_FILES = (href: string) => {
    const bare = href.replace(/^\//, '');
    return [path.join(APP, `${bare}.tsx`), path.join(APP, bare, 'index.tsx'), path.join(APP, '(tabs)', `${bare}.tsx`)];
};

describe('build 83 drawer menu', () => {
    test('keeps the released groups and order with Help at the foot', () => {
        expect(MENU_SECTIONS.map((section) => [section.id, section.items.map((item) => item.key)])).toEqual([
            ['tools', ['create', 'tools', 'features', 'videoEditor', 'musicEditor', 'publish', 'cinema']],
            ['assets', ['library', 'brandKit', 'credits', 'chat']],
        ]);
        expect(MENU_FOOTER.map((item) => item.key)).toEqual(['help']);
    });

    test('keeps Creative tools and AI Social Streaming where build 83 put them', () => {
        const tools = MENU_SECTIONS.find((section) => section.id === 'tools')?.items ?? [];
        expect(tools).toContainEqual(expect.objectContaining({ key: 'features', href: '/features', label: 'menu.features', icon: 'sparkle' }));
        expect(tools).toContainEqual(expect.objectContaining({ key: 'cinema', href: '/cinema', label: 'menu.cinema', icon: 'slate' }));
        expect((en as Record<string, string>)['menu.features']).toBe('Creative tools');
        expect((en as Record<string, string>)['menu.cinema']).toBe('AI Social Streaming');
    });

    test('every item is translated and opens an existing mobile screen', () => {
        const catalog = en as Record<string, string>;
        for (const section of MENU_SECTIONS) {
            expect(catalog[section.label]).toEqual(expect.any(String));
            for (const item of section.items) {
                expect(catalog[item.label]).toEqual(expect.any(String));
                expect(ROUTE_FILES(item.href).some((route) => fs.existsSync(route))).toBe(true);
            }
        }
        for (const item of MENU_FOOTER) {
            expect(catalog[item.label]).toEqual(expect.any(String));
            expect(ROUTE_FILES(item.href).some((route) => fs.existsSync(route))).toBe(true);
        }
    });

    test('entries are unique and every icon exists', () => {
        expect(new Set(ALL_ITEMS.map((item) => item.href)).size).toBe(ALL_ITEMS.length);
        const { MENU_ICONS } = require('../src/lib/menuIcons') as { MENU_ICONS: Record<string, unknown> };
        for (const item of ALL_ITEMS) expect(MENU_ICONS[item.icon]).toBeDefined();
    });

    test('the tab header keeps the menu and wordmark leading-aligned', () => {
        const layout = fs.readFileSync(path.join(APP, '(tabs)', '_layout.tsx'), 'utf8');
        expect(layout).toMatch(/headerLeft:\s*\(\)\s*=>\s*<MenuButton/);
        expect(layout).toContain("headerTitleAlign: 'left'");
    });
});

describe('the current screen in the build 83 menu', () => {
    const { activeItemKey } = require('../src/lib/menu') as { activeItemKey: (path: string) => string | null };

    test('lights the released parent destination for nested screens', () => {
        expect(activeItemKey('/')).toBe('home');
        expect(activeItemKey('/features/ai-avatar-generator')).toBe('features');
        expect(activeItemKey('/beats')).toBe('musicEditor');
        expect(activeItemKey('/beats/piano/demo')).toBe('musicEditor');
        expect(activeItemKey('/cinema/watch/abc')).toBe('cinema');
        expect(activeItemKey('/chat/abc')).toBe('chat');
        expect(activeItemKey('/editor/project')).toBeNull();
        expect(activeItemKey('/edit')).toBe('videoEditor');
        expect(activeItemKey('/publish/compose')).toBe('publish');
        expect(activeItemKey('/help')).toBe('help');
    });

    test('does not light destinations that are not in the drawer', () => {
        expect(activeItemKey('/oddlings/x')).toBeNull();
        expect(activeItemKey('/projects')).toBeNull();
        expect(activeItemKey('/account')).toBeNull();
    });
});
