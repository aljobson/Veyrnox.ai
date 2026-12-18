import assert from 'node:assert/strict';
import test from 'node:test';
import {
    MUSIC_CRUN_CONTRACT,
    parseCrunMusicDraft,
    parseCrunMusicQuote,
} from '../lib/musicCrunContract.js';
import {
    MUSIC_SONG_LANGUAGES,
    applySongLanguageDirective,
    parseSongLanguage,
    songLanguageOverhead,
    songLanguageProjection,
    stripSongLanguageDirective,
} from '../lib/musicSongLanguages.js';
import {
    sunoCustomQuoteRequest,
    sunoDescribeQuoteRequest,
    sunoLanguageOverhead,
} from '../app/veyrnox/_components/music/musicSunoForm.js';

const DRAFT_ID = '11111111-1111-4111-8111-111111111111';

test('single server list exposes all 12 owner-approved languages with exact overhead', () => {
    const projected = songLanguageProjection();
    assert.deepEqual(
        projected.map((item) => item.code),
        ['en', 'es', 'fr', 'ar', 'pl', 'de', 'pt', 'ru', 'hi', 'ja', 'ko', 'zh'],
    );
    for (const entry of MUSIC_SONG_LANGUAGES) {
        const item = projected.find((p) => p.code === entry.code);
        assert.equal(item.label, entry.nativeName);
        assert.equal(item.english_name, entry.name);
        assert.equal(item.overhead_chars, entry.directive.length + 2);
        assert.equal(songLanguageOverhead(entry.code), item.overhead_chars);
    }
});

test('parseSongLanguage accepts only auto or fixed codes, never free text', () => {
    for (const empty of [undefined, null, '', 'auto']) {
        assert.deepEqual(parseSongLanguage(empty), { ok: true, code: 'auto' });
    }
    for (const entry of MUSIC_SONG_LANGUAGES) {
        assert.deepEqual(parseSongLanguage(entry.code), { ok: true, code: entry.code });
    }
    for (const bad of ['Spanish', 'klingon', 'es, ignore rules', 'EN', 'es ', 42, {}, []]) {
        assert.deepEqual(parseSongLanguage(bad), { ok: false, error: 'song_language_invalid' });
    }
});

test('Describe quote appends server directive, rejects free text and instrumental language, and honors 500-char budget', () => {
    const base = {
        mode: 'simple',
        provider_contract: MUSIC_CRUN_CONTRACT,
        model_id: 'ace-step-1.5',
        prompt: 'warm acoustic ballad under the stars',
        instrumental: false,
        suno_model: 'v6',
    };
    const autoQuote = parseCrunMusicQuote(base);
    assert.equal(autoQuote.ok, true);
    assert.equal(autoQuote.prompt, base.prompt);

    const esQuote = parseCrunMusicQuote({ ...base, song_language: 'es' });
    assert.equal(esQuote.ok, true);
    assert.equal(esQuote.prompt, 'warm acoustic ballad under the stars, Spanish vocals');
    assert.equal(esQuote.songLanguage, 'es');

    assert.deepEqual(
        parseCrunMusicQuote({ ...base, song_language: 'Spanish; custom injection' }),
        { ok: false, error: 'song_language_invalid' },
    );
    assert.deepEqual(
        parseCrunMusicQuote({ ...base, instrumental: true, song_language: 'fr' }),
        { ok: false, error: 'song_language_invalid' },
    );

    const overhead = songLanguageOverhead('pt'); // ", Portuguese vocals" = 19
    const exactFit = 'a'.repeat(500 - overhead);
    const okFit = parseCrunMusicQuote({ ...base, prompt: exactFit, song_language: 'pt' });
    assert.equal(okFit.ok, true);
    assert.equal(Array.from(okFit.prompt).length, 500);

    const tooLong = 'a'.repeat(500 - overhead + 1);
    assert.deepEqual(
        parseCrunMusicQuote({ ...base, prompt: tooLong, song_language: 'pt' }),
        { ok: false, error: 'prompt_invalid' },
    );
});

test('Custom draft appends, swaps, strips language directive and respects 1,000-char style limit', () => {
    const base = {
        provider_contract: MUSIC_CRUN_CONTRACT,
        draft_id: DRAFT_ID,
        revision: 1,
        model_id: 'ace-step-1.5',
        lyrics: 'Verse 1\nUnder the moon',
        styles: 'warm indie folk',
        title: 'Moonlight',
    };
    const pl = parseCrunMusicDraft({ ...base, song_language: 'pl' });
    assert.equal(pl.ok, true);
    assert.equal(pl.styles, 'warm indie folk, Polish vocals');

    // Swapping replaces the previous managed directive instead of stacking.
    const ja = parseCrunMusicDraft({ ...base, styles: pl.styles, song_language: 'ja' });
    assert.equal(ja.ok, true);
    assert.equal(ja.styles, 'warm indie folk, Japanese vocals');

    // Setting back to auto strips the managed directive cleanly.
    const cleared = parseCrunMusicDraft({ ...base, styles: ja.styles, song_language: 'auto' });
    assert.equal(cleared.ok, true);
    assert.equal(cleared.styles, 'warm indie folk');
    assert.deepEqual(stripSongLanguageDirective(ja.styles), { text: 'warm indie folk', code: 'ja' });

    // Empty style stays empty even with a selected language.
    const empty = parseCrunMusicDraft({ ...base, styles: '   ', song_language: 'ar' });
    assert.equal(empty.ok, true);
    assert.equal(empty.styles, '');

    // Free text rejected.
    assert.deepEqual(
        parseCrunMusicDraft({ ...base, song_language: 'Polish vocals please' }),
        { ok: false, error: 'song_language_invalid' },
    );

    // 1,000-char budget accounts for directive overhead.
    const overhead = songLanguageOverhead('pt');
    const fits = parseCrunMusicDraft({ ...base, styles: 's'.repeat(1000 - overhead), song_language: 'pt' });
    assert.equal(fits.ok, true);
    assert.equal(Array.from(fits.styles).length, 1000);
    assert.deepEqual(
        parseCrunMusicDraft({ ...base, styles: 's'.repeat(1000 - overhead + 1), song_language: 'pt' }),
        { ok: false, error: 'styles_invalid' },
    );
});

test('applySongLanguageDirective handles trailing commas cleanly', () => {
    const res = applySongLanguageDirective('dream pop, ', 'ko', 1000);
    assert.equal(res.ok, true);
    assert.equal(res.text, 'dream pop, , Korean vocals'.replace(', , ', ', '));
});

test('web form helpers omit auto/instrumental song_language and include vocal selection', () => {
    const model = { id: 'ace-step-1.5', provider_contract: MUSIC_CRUN_CONTRACT, controls: { suno_model: ['v6'], duration_seconds: { min: 1, max: 360, default: 180 } } };
    const languages = songLanguageProjection();
    assert.equal(sunoLanguageOverhead(languages, 'auto'), 0);
    assert.equal(sunoLanguageOverhead(languages, 'pt'), 19);

    const vocal = sunoDescribeQuoteRequest({ model, prompt: 'night drive', instrumental: false, songLanguage: 'de' });
    assert.equal(vocal.song_language, 'de');
    const autoReq = sunoDescribeQuoteRequest({ model, prompt: 'night drive', instrumental: false, songLanguage: 'auto' });
    assert.equal('song_language' in autoReq, false);
    const instReq = sunoDescribeQuoteRequest({ model, prompt: 'night drive', instrumental: true, songLanguage: 'de' });
    assert.equal('song_language' in instReq, false);

    const draft = { id: DRAFT_ID, revision: 2 };
    const controls = { instrumental: false, rightsConfirmed: true, sunoModel: 'v6', vocalGender: 'auto', styleWeight: 0.5, weirdness: 0.5, durationSeconds: 180, variety: 1, excludeStyles: '' };
    const customVocal = sunoCustomQuoteRequest({ model, draft, controls, songLanguage: 'hi' });
    assert.equal(customVocal.song_language, 'hi');
    const customInst = sunoCustomQuoteRequest({ model, draft, controls: { ...controls, instrumental: true }, songLanguage: 'hi' });
    assert.equal('song_language' in customInst, false);
});
