declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { readFileSync: (p: string, e: 'utf8') => string };
const path = require('path') as { join: (...p: string[]) => string };

describe('the native Explore dashboard mirrors the signed-in website', () => {
    const read = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', 'src', ...p), 'utf8');
    const explore = read('app', '(app)', '(tabs)', 'index.tsx');

    test('keeps one selected app palette from the page through the header and tab bar', () => {
        const tabs = read('app', '(app)', '(tabs)', '_layout.tsx');
        expect(explore).toContain('colors, fonts, isDark');
        expect(explore).toContain("<StatusBar style={isDark ? 'light' : 'dark'}");
        expect(tabs).toContain('const palette = colors');
        expect(tabs).toContain('headerStyle: { backgroundColor: palette.background }');
        expect(tabs).toContain('<Logo size={23} wordmark={false} palette={palette} />');
        expect(tabs).toContain('tabBarStyle: { backgroundColor: palette.background');
    });

    test('keeps the creator-first website hierarchy and price-forward preset cards', () => {
        expect(explore).toContain("t('explore.start.title')");
        expect(explore).toContain('<YourWinsCard />');
        expect(explore).toContain('<StartOption href="/create"');
        expect(explore).toContain('<StartOption href="/chat"');
        expect(explore).toContain('<StartOption href="/cinema"');
        expect(explore).toContain('<StartOption href="/publish"');
        expect(explore).toContain('<StartOption href="/smart-cut"');
        expect(explore).toContain('<StartOption href="/beats"');
        for (const hue of ['green', 'blue', 'violet', 'rose', 'orange', 'teal']) expect(explore).toContain(`hue="${hue}"`);
        expect(explore).toContain('styles.startGlow');
        expect(explore).toContain('oddling-body-chaos.webp');
        expect(explore).toContain("t('explore.heroTitle')");
        expect(explore.indexOf('<StartOption href="/chat"')).toBeLessThan(explore.indexOf('oddling-body-chaos.webp'));
        expect(explore).toContain('presetPrice(preset)');
        expect(explore).toContain('styles.grid');
    });
});

describe('the native Create dashboard mirrors the website Studio', () => {
    const read = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', 'src', ...p), 'utf8');
    const create = read('app', '(app)', '(tabs)', 'create.tsx');

    test('carries the selected light or dark shell onto the Create tab', () => {
        const tabs = read('app', '(app)', '(tabs)', '_layout.tsx');
        expect(create).toContain('colors, fonts, isDark');
        expect(create).toContain("<StatusBar style={isDark ? 'light' : 'dark'}");
        expect(tabs).toContain('const palette = colors');
    });

    test('keeps the colourful creation launcher and direct working destinations', () => {
        expect(create).toContain("t('create.goal.image')");
        expect(create).toContain("t('create.goal.video')");
        expect(create).toContain("t('create.goal.musicVideo')");
        expect(create).toContain("t('create.goal.song')");
        expect(create).toContain("t('create.licensedMusic')");
        expect(create).toContain("t('create.more')");
        expect(create).toContain("t('menu.musicEditor')");
        for (const hue of ['blue', 'violet', 'coral', 'amber', 'green', 'teal', 'indigo']) expect(create).toContain(`hue=\"${hue}\"`);
        expect(create).toContain("pathname: '/create/[modelId]'");
    });
});
