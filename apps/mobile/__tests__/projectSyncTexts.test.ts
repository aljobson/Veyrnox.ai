import { APP_CATALOGS } from '../src/lib/i18n';
import en from '../src/lib/i18n/messages/en';

const all = Object.entries({ en, ...APP_CATALOGS }) as [string, Record<string, string>][];

test('the sync texts exist in eleven languages', () => { expect(all).toHaveLength(11); });
test.each(all)('%s: the two sync texts speak about the Veyrnox.ai account, not about the phone', (_locale, own) => {
    for (const key of ['projectCloud.disabled', 'projectCloud.paused']) {
        expect(own[key]).toContain('Veyrnox.ai');
        expect(own[key]).not.toMatch(/iPhone/i);
    }
});
test('the sentence about this page is complete in English and Portuguese', () => {
    expect(en['projectCloud.disabled']).toMatch(/Changes you make on this page are saved to it\.$/);
    expect((APP_CATALOGS as Record<string, Record<string, string>>).pt['projectCloud.disabled']).toMatch(/As alterações feitas nesta página são salvas nela normalmente\.$/);
});
