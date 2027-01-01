// The grouped drawer menu: every entry opens a screen that exists and is named in the English catalog.
import en from '../src/lib/i18n/messages/en';
import { MENU_FOOTER, MENU_SECTIONS } from '../src/lib/menu';

const ALL_ITEMS = [...MENU_SECTIONS.flatMap((s) => s.items), ...MENU_FOOTER];
declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { existsSync: (p: string) => boolean; readFileSync: (p: string, e: 'utf8') => string };
const path = require('path') as { join: (...p: string[]) => string };

const APP = path.join(__dirname, '..', 'src', 'app', '(app)');
const ROUTE_FILES = (href: string) => {
    const bare = href.replace(/^\//, '');
    return [path.join(APP, `${bare}.tsx`), path.join(APP, bare, 'index.tsx'), path.join(APP, '(tabs)', `${bare}.tsx`)];
};

describe('grouped menu', () => {
    test('matches the web sidebar: same groups, same order, Help at the foot', () => {
        expect(MENU_SECTIONS.map((s) => s.id)).toEqual(['tools', 'assets']);
        expect(MENU_SECTIONS.map((s) => [s.id, s.items.map((i) => i.key)])).toEqual([
            ['tools', ['create', 'tools', 'features', 'audio', 'beats', 'smartCut', 'editor', 'publish', 'cinema']],
            ['assets', ['library', 'brandKit', 'credits', 'chat', 'templates']],
        ]);
        expect(MENU_FOOTER.map((i) => i.key)).toEqual(['help', 'rate', 'requestFeature']);
    });

    test('each drawer item opens its mobile screen', () => {
        expect(Object.fromEntries(ALL_ITEMS.map((i) => [i.key, i.href]))).toEqual({
            create: '/create', tools: '/create/tools', features: '/features', audio: '/audio', beats: '/beats', smartCut: '/smart-cut', editor: '/editor', publish: '/publish', cinema: '/cinema',
            library: '/library', brandKit: '/brand-kit', credits: '/credits', chat: '/chat', templates: '/create/presets', help: '/help', rate: '/rate', requestFeature: '/request-feature',
        });
    });

    test('keeps the web key order inside each group', () => {
        // Music Studio has its own phone row after Audio; the web sidebar reaches it through Audio.
        const web = { tools: ['create', 'tools', 'features', 'audio', 'beats', 'smartCut', 'editor', 'publish', 'cinema'], assets: ['library', 'brandKit', 'credits', 'chat', 'templates'] };
        for (const section of MENU_SECTIONS) {
            const keys = section.items.map((i) => i.key);
            expect(web[section.id as 'tools' | 'assets'].filter((k) => keys.includes(k))).toEqual(keys);
        }
    });

    test('every row the web sidebar shows has a row here, except the ones held back in the app', () => {
        const web = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'app', 'veyrnox', '_lib', 'studioNavigation.js'), 'utf8').split('export const STUDIO_HOME')[0];
        const shown = web.split('\n').filter((line) => line.includes('section: ') && !line.includes('nav: false')).map((line) => line.match(/key: '([^']+)'/)?.[1]);
        // Infinite Canvas is in the app behind EXPO_PUBLIC_CANVAS_V2, which no store build sets; its screen sends people to Create.
        const heldBack = ['canvas'];
        expect(shown).toContain('canvas');
        const keys = MENU_SECTIONS.flatMap((s) => s.items.map((i) => i.key));
        expect(shown.filter((key) => !keys.includes(key!))).toEqual(heldBack);
    });

    test('every entry and heading is in the English catalog', () => {
        const catalog = en as Record<string, string>;
        for (const section of MENU_SECTIONS) {
            expect(catalog[section.label]).toEqual(expect.any(String));
            for (const item of section.items) expect(catalog[item.label]).toEqual(expect.any(String));
        }
        for (const item of MENU_FOOTER) expect(catalog[item.label]).toEqual(expect.any(String));
        expect(catalog['menu.videoEditor']).toBe('Video editor');
        expect(catalog['menu.smartCut']).toBe('Smart Cut');
        expect(catalog['menu.professional']).toBe('Professional');
        for (const key of ['menu.smartCutHint', 'menu.professionalHint']) expect(catalog[key]).toEqual(expect.any(String));
        for (const key of ['menu.open', 'menu.close', 'menu.home', 'menu.sectionOpen', 'menu.sectionClosed']) {
            expect(catalog[key]).toEqual(expect.any(String));
        }
    });

    test('the two editors are named in the drawer with a one-line description each', () => {
        const tools = MENU_SECTIONS.find((section) => section.id === 'tools')?.items ?? [];
        expect(tools).toContainEqual(expect.objectContaining({ key: 'smartCut', href: '/smart-cut', label: 'menu.smartCut', hint: 'menu.smartCutHint' }));
        expect(tools).toContainEqual(expect.objectContaining({ key: 'editor', href: '/editor', label: 'editor.title', icon: 'scissors' }));
    });

    test('Music Studio is named and directly available from the drawer', () => {
        expect((en as Record<string, string>)['beat.title']).toBe('Music Studio');
        expect(MENU_SECTIONS.find((section) => section.id === 'tools')?.items).toContainEqual(
            expect.objectContaining({ key: 'beats', href: '/beats', label: 'beat.title', icon: 'waveform' }),
        );
    });

    test('every entry opens a screen that exists', () => {
        for (const item of ALL_ITEMS) {
            expect(ROUTE_FILES(item.href).some((f) => fs.existsSync(f))).toBe(true);
        }
    });

    test('entries are unique', () => {
        const hrefs = ALL_ITEMS.map((i) => i.href);
        expect(new Set(hrefs).size).toBe(hrefs.length);
    });

    test('AI Social Streaming is named and directly available from the drawer', () => {
        expect((en as Record<string, string>)['menu.cinema']).toBe('AI Social Streaming');
        expect(MENU_SECTIONS.find((section) => section.id === 'tools')?.items).toContainEqual(
            expect.objectContaining({ key: 'cinema', href: '/cinema', label: 'menu.cinema', icon: 'slate' }),
        );
    });

    test('the tab header keeps the menu and wordmark leading-aligned away from trailing actions', () => {
        const layout = fs.readFileSync(path.join(APP, '(tabs)', '_layout.tsx'), 'utf8');
        expect(layout).toMatch(/headerLeft:\s*\(\)\s*=>\s*<MenuButton/);
        expect(layout).toContain("headerTitleAlign: 'left'");
    });
});

describe('the current screen in the menu', () => {
    // imported here, after the catalog test above, to keep the file's imports together
    const { activeItemKey } = require('../src/lib/menu') as { activeItemKey: (p: string) => string | null };

    test('Home is lit only on the home screen', () => {
        expect(activeItemKey('/')).toBe('home');
        expect(activeItemKey('/library')).toBe('library');
    });

    test('a screen inside a section lights its own item', () => {
        expect(activeItemKey('/cinema/watch/abc')).toBe('cinema');
        expect(activeItemKey('/chat/abc-123')).toBe('chat');
        expect(activeItemKey('/credits')).toBe('credits');
        expect(activeItemKey('/create/agent')).toBe('create');
        expect(activeItemKey('/create/presets')).toBe('templates');
        expect(activeItemKey('/audio')).toBe('audio');
        expect(activeItemKey('/features/ai-avatar-generator')).toBe('features');
        expect(activeItemKey('/editor/p-1')).toBe('editor');
        expect(activeItemKey('/beats/b-1')).toBe('beats');
        expect(activeItemKey('/publish/compose')).toBe('publish');
        expect(activeItemKey('/library/files')).toBe('library');
        expect(activeItemKey('/brand-kit')).toBe('brandKit');
        expect(activeItemKey('/help')).toBe('help');
    });

    test('screens not in the drawer light nothing but stay routable', () => {
        for (const href of ['/oddlings/x', '/projects', '/models', '/faceless-reel']) {
            expect(activeItemKey(href)).toBeNull();
        }
    });

    test('a screen that is not in the menu lights nothing', () => {
        expect(activeItemKey('/account')).toBeNull();
        expect(activeItemKey('/welcome')).toBeNull();
    });

    test('every menu icon has an image', () => {
        const { MENU_ICONS } = require('../src/lib/menuIcons') as { MENU_ICONS: Record<string, unknown> };
        for (const item of ALL_ITEMS) expect(MENU_ICONS[item.icon]).toBeDefined();
    });
});

test('Faceless reel is not repeated in the drawer', () => {
    expect(ALL_ITEMS.some(i => i.href === '/faceless-reel')).toBe(false);
});
