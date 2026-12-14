import { APP_CATALOGS } from '../src/lib/i18n';
import en from '../src/lib/i18n/messages/en';

const all = Object.entries({ en, ...APP_CATALOGS }) as [string, Record<string, string>][];

test('the texts exist in eleven languages', () => { expect(all).toHaveLength(11); });
test.each(all)('%s: a choice that could not be read has its own text about the account', (locale, own) => {
    const text = own['projectCloud.unknown'];
    expect(text).toContain('Veyrnox.ai'); expect(text).not.toMatch(/iPhone/i);
    expect([own['projectCloud.enabled'], own['projectCloud.disabled'], own['projectCloud.paused']]).not.toContain(text);
    if (locale !== 'en') expect(text).not.toBe((en as Record<string, string>)['projectCloud.unknown']);
});
test.each(all)('%s: the editor says in this language that the edit is saved on the phone', (locale, own) => {
    expect(own['editorSave.onPhone']).toContain('iPhone');
    if (locale !== 'en') expect(own['editorSave.onPhone']).not.toBe((en as Record<string, string>)['editorSave.onPhone']);
});
