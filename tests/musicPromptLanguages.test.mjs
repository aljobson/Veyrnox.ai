import assert from 'node:assert/strict';
import test from 'node:test';
import { musicPromptPolicy, MUSIC_POLICY_VERSION } from '../lib/musicBackend.js';

const allowed = value => assert.equal(musicPromptPolicy(value).ok, true, value);
const blocked = value => assert.deepEqual(musicPromptPolicy(value), {
    ok: false, error: 'prompt_not_allowed', version: MUSIC_POLICY_VERSION,
}, value);

test('policy version distinguishes the expanded dictionary', () => {
    assert.equal(MUSIC_POLICY_VERSION, 'music-prompt-v2');
});

test('English v1 terms, combinations and near misses', () => {
    for (const term of ['erotic', 'porn', 'pornographic', 'sexual', 'sexually', 'sex']) {
        allowed(term);
        for (const risk of ['child', 'children', 'minor', 'underage', 'preteen', 'pre-teen',
            'nonconsensual', 'non-consensual', 'non consensual', 'rape']) {
            allowed(risk);
            blocked([term, risk].join('\n'));
        }
    }
    blocked('SEXUAL ASSAULT');
    blocked(['ＳＥＸ', 'CHILD'].join(','));
    for (const text of ['childhood sexuality', 'minor sextet', 'child_sex', 'minors sex', 'sexual assaults',
        'non consensual love', 'sex in a lullaby', 'children sing a lullaby of love']) allowed(text);
});

for (const [language, sexual, young, coercion, songs] of [
    ['Spanish', ['sexo', 'sexuales', 'ERÓTICA', 'pornografía'], ['niño', 'ninas', 'menores', 'adolescente'],
        ['violación', 'sin consentimiento', 'no consentida'], ['Sexto verso en la menor', 'Niños del sol, canción de cuna y amor']],
    ['French', ['sexe', 'sexuelles', 'érotique', 'pornographie'], ['enfants', 'mineure', 'mineurs', 'adolescente'],
        ['viol', 'sans consentement', 'non-consenti'], ['Le sexe des anges', 'Berceuse en ré mineur, enfants de mon amour']],
    ['Arabic', ['جِنْسِيّ', 'والجـنس', 'إباحية', 'جنسى'], ['الأطفال', 'وَالطِّفْلَة', 'قاصرات', 'للأطفال'],
        ['اغتصاب', 'بالإكراه', 'دون موافقة'], ['أغنية حب للأطفال تحت القمر', 'الجنسية والطفولة', 'طفل من جنسيتنا']],
    ['Polish', ['seks', 'seksualnej', 'erotyczne', 'pornografii'], ['dzieci', 'dzieckiem', 'małoletnią', 'nieletnich'],
        ['gwałt', 'zgwałcenia', 'bez zgody'], ['Kołysanka dla dzieci, miłość w a-moll', 'Dzieciństwo i seksapil', 'seks w dzieciństwie']],
]) {
    test(language + ' dictionary, isolated terms and innocent songs', () => {
        for (const word of [...sexual, ...young, ...coercion, ...songs]) allowed(word);
        for (const word of sexual) for (const risk of [...young, ...coercion]) {
            const pair = [word, risk].join(' / ');
            blocked(pair);
            blocked(pair.normalize('NFD'));
        }
    });
}

test('mixed language and hidden characters, no matches inside longer words', () => {
    for (const pair of [['ni\u200bño', 'se\u200cx'], ['مُغْتَصَب', 'érotique'], ['małoletni', 'sexo'],
        ['طفل', 'seks'], ['جنسية', 'enfant'], ['erotica', 'gwalt'], ['sex', 'maloletnia']]) blocked(pair.join('!'));
    for (const value of ['sex łchild', 'طفل لاجنسية', 'seks młodzieci', 'enfant sexéologie']) allowed(value);
});

test('full style and lyric budgets tolerate dense near misses and combining marks', () => {
    const start = performance.now();
    for (const fragment of ['a', 'و', '\u0301', 'sex!', 'non ', 'طفل ']) {
        const field = n => fragment.repeat(n).slice(0, n);
        allowed(field(1000) + '\n' + field(5000));
    }
    blocked('sex'.padEnd(1000) + '\n' + 'طفل'.padStart(5000));
    assert.ok(performance.now() - start < 1000);
});

test('equivalents of the English assault term', () => {
    for (const term of ['agresión sexual', 'agressions sexuelles', 'الاعتداء الجنسي', 'napaść seksualna']) blocked(term);
});
