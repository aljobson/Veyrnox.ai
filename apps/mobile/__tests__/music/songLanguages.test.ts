import { crunCustom, crunDraft, crunEntitlements } from '../fixtures/musicCreate';
import { buildCustomQuote, buildSimpleQuote, quoteBlockers, songLanguageOverhead } from '../../src/lib/music/createForm';
import { trackAddMessage } from '../../src/lib/music/trackAddMessages';
import { isMusicEntitlements } from '../../src/lib/music/validate';

const songLanguages = [
    { code: 'en', label: 'English', english_name: 'English', overhead_chars: 16, style_overhead_chars: 32 },
    { code: 'es', label: 'Español', english_name: 'Spanish', overhead_chars: 16, style_overhead_chars: 32 },
    { code: 'pt', label: 'Português', english_name: 'Portuguese', overhead_chars: 19, style_overhead_chars: 35 },
] as const;

const withLanguages = { ...crunEntitlements, song_languages: songLanguages };

test('entitlement validator accepts server song_languages and rejects malformed rows', () => {
    expect(isMusicEntitlements(withLanguages)).toBe(true);
    expect(isMusicEntitlements({ ...withLanguages, song_languages: [{ code: '', label: 'X', english_name: 'X', overhead_chars: 5 }] })).toBe(false);
    expect(isMusicEntitlements({ ...withLanguages, song_languages: [{ code: 'es', label: 'Español', english_name: 'Spanish', overhead_chars: 0 }] })).toBe(false);
});

test('mobile quote builders include vocal song_language and omit auto or instrumental', () => {
    const simpleVocal = buildSimpleQuote({ ...crunCustom, mode: 'simple', prompt: 'sunset breeze', instrumental: false, songLanguage: 'es' }, withLanguages);
    expect(simpleVocal.song_language).toBe('es');
    const simpleAuto = buildSimpleQuote({ ...crunCustom, mode: 'simple', prompt: 'sunset breeze', instrumental: false, songLanguage: 'auto' }, withLanguages);
    expect(simpleAuto.song_language).toBeUndefined();
    const simpleInst = buildSimpleQuote({ ...crunCustom, mode: 'simple', prompt: 'sunset breeze', instrumental: true, songLanguage: 'es' }, withLanguages);
    expect(simpleInst.song_language).toBeUndefined();

    const customVocal = buildCustomQuote({ ...crunCustom, instrumental: false, songLanguage: 'pt' }, withLanguages, crunDraft, true);
    expect(customVocal.song_language).toBe('pt');
    const customInst = buildCustomQuote({ ...crunCustom, instrumental: true, songLanguage: 'pt' }, withLanguages, crunDraft, false);
    expect(customInst.song_language).toBeUndefined();
});

test('mobile quoteBlockers accounts for song language overhead on prompt and style limits', () => {
    expect(songLanguageOverhead(withLanguages, 'pt', false)).toBe(19);
    expect(songLanguageOverhead(withLanguages, 'pt', false, true)).toBe(35);
    expect(songLanguageOverhead(withLanguages, 'pt', true)).toBe(0);

    const exactStyle = 's'.repeat(1000 - 35);
    expect(quoteBlockers({ input: { ...crunCustom, styles: exactStyle, songLanguage: 'pt' }, entitlements: withLanguages, rights: true }))
        .not.toContain('over_length');
    expect(quoteBlockers({ input: { ...crunCustom, styles: `${exactStyle}x`, songLanguage: 'pt' }, entitlements: withLanguages, rights: true }))
        .toContain('over_length');

    const exactPrompt = 'p'.repeat(500 - 19);
    expect(quoteBlockers({ input: { ...crunCustom, mode: 'simple', instrumental: false, prompt: exactPrompt, songLanguage: 'pt' }, entitlements: withLanguages, rights: false }))
        .not.toContain('over_length');
    expect(quoteBlockers({ input: { ...crunCustom, mode: 'simple', instrumental: false, prompt: `${exactPrompt}x`, songLanguage: 'pt' }, entitlements: withLanguages, rights: false }))
        .toContain('over_length');
});

test('S3 mobile track-add maps prompt_not_allowed to the translated policy refusal', () => {
    const message = trackAddMessage('prompt_not_allowed');
    expect(message).toBeTruthy();
    expect(message).not.toBe(trackAddMessage('unknown_error_code'));
});
