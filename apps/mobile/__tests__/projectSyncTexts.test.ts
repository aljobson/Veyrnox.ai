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
