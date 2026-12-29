import { APP_CATALOGS, type LocaleCode } from '../src/lib/i18n';
import en from '../src/lib/i18n/messages/en';
import { BEST_CUT_CONSENT_VERSION } from '../src/components/editor/BestCutConsentText';

// Short wording must not lose a price, a retention time or a condition, in any language.
const catalogs = [['en', en], ...Object.entries(APP_CATALOGS)] as [LocaleCode, Record<string, string>][];
const words = (value: string) => value.split(/\s+/).length;

test('the Smart Cut consent a person sees before agreeing can be read at a glance', () => {
    const visible = [en['bestCut.consent'], en['bestCut.consentKept'], en['bestCut.metadata']].join(' ');
    expect(words(visible)).toBeLessThanOrEqual(45);
    expect(visible).toMatch(/full videos are uploaded/i);
    expect(visible).toMatch(/speech transcription service/i);
    expect(visible).toMatch(/temporary uploads are scheduled for deletion after 24 hours/i);
    expect(visible).toMatch(/up to 30 days/i);
    expect(visible).toMatch(/location data .* not removed/i);
    expect(en['bestCut.detailsKept']).toMatch(/may take longer than 24 hours/i);
    expect(en['bestCut.detailsKept']).toMatch(/deleting your account removes them/i);
});

test('reworded Smart Cut consent asks again instead of reusing an agreement to the old words', () => {
    expect(BEST_CUT_CONSENT_VERSION).toBe('best-cut-2026-12-v2');
});

test.each(catalogs)('%s keeps every number that a shortened message promises', (_locale, own) => {
    const promises: Record<string, readonly string[]> = {
        'bestCut.consent': ['Veyrnox.ai'],
        'bestCut.consentKept': ['24', '30'],
        'bestCut.detailsKept': ['24'],
        'referrals.details': ['14'],
        'referrals.whenafriendyoureferbuystheir': ['10%', '14'],
        'editorLocalExport.help': ['0', '30', '5'],
        'uploads.unusedFull': ['24'],
        'uploads.allowanceFull': ['200', '24'],
    };
    for (const [key, parts] of Object.entries(promises)) {
        for (const part of parts) expect({ key, part, kept: own[key].includes(part) }).toEqual({ key, part, kept: true });
    }
});
