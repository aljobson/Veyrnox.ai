// The landing film is a rendered file with prices baked into its frames. Two
// things can go wrong without anyone noticing: the file goes missing or grows
// (a silent 404, or a 20 MB download under the hero), and a catalog price
// changes while the film keeps showing the old one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import vm from 'node:vm';
import { BREAKTHROUGH_FILM, LANDING_FILM, MAX_FILM_BYTES } from '../app/veyrnox/_lib/film.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';
import { filmSourceHash } from '../scripts/landing-film/source-hash.mjs';

const PUBLIC = new URL('../public', import.meta.url).pathname;
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** prices.js is a browser script that sets window.FilmPrices; run it as one. */
function filmPrices() {
    const window = {};
    vm.runInNewContext(read('../scripts/landing-film/prices.js'), { window });
    // Through JSON, so the rows are this realm's objects, not the sandbox's.
    return JSON.parse(JSON.stringify(window.FilmPrices)).flatMap(([, rows]) => rows);
}

test('the films and their posters are in public/, same-origin, with the right extensions', () => {
    for (const film of [LANDING_FILM, BREAKTHROUGH_FILM]) {
        assert.match(film.video, /^\/film\/[a-z0-9-]+\.mp4$/);
        assert.match(film.poster, /^\/film\/[a-z0-9-]+\.jpg$/);
        assert.ok(existsSync(`${PUBLIC}${film.video}`), `${film.video} is not in public/`);
        assert.ok(existsSync(`${PUBLIC}${film.poster}`), `${film.poster} is not in public/`);
    }
});

test('the films stay under the size cap', () => {
    for (const film of [LANDING_FILM, BREAKTHROUGH_FILM]) {
        const { size } = statSync(`${PUBLIC}${film.video}`);
        assert.ok(size <= MAX_FILM_BYTES, `${film.video} is ${size} bytes, over the ${MAX_FILM_BYTES} cap: encode it again`);
        assert.ok(statSync(`${PUBLIC}${film.poster}`).size <= 150 * 1024, `${film.poster} is over 150 KB`);
    }
});

test('every price in the film matches the landing fallback list', () => {
    const prices = filmPrices();
    assert.ok(prices.length > 0, 'prices.js lists no prices');
    for (const { id, credits } of prices) {
        const model = MODELS.find((m) => m.id === id);
        assert.ok(model, `the film shows "${id}", which the landing list no longer has: render the film again`);
        assert.equal(credits, model.credits, `the film shows ${id} at ${credits} credits, the landing list says ${model.credits}: update prices.js and render the film again`);
    }
});

test('the shipped film was rendered from the film source as it is now', () => {
    assert.equal(
        LANDING_FILM.renderedFrom,
        filmSourceHash(),
        'scripts/landing-film changed after the MP4 was rendered: render and encode it again, then set renderedFrom to the hash render.mjs prints',
    );
});

test('the film shows no gated model, since the price list it prints is the open shelf', () => {
    const gated = new Set(MODELS.filter((m) => m.gated).map((m) => m.id));
    assert.deepEqual(filmPrices().filter(({ id }) => gated.has(id)), []);
});

test('the film shows no staged or retired model, only what the live shelf sells', () => {
    const staged = new Set(MODELS.filter((m) => m.staged).map((m) => m.id));
    assert.deepEqual(filmPrices().filter(({ id }) => staged.has(id)), []);
    // ACE-Step (legacy) is not on the live shelf; ACE-Step 1.5 is.
    assert.deepEqual(filmPrices().filter(({ id }) => id === 'ace-step'), []);
});

test('the landing page mounts the film and gives it a text summary', () => {
    assert.match(read('../app/veyrnox/page.js'), /<ScreeningRoom \/>/);
    const section = read('../app/veyrnox/_sections/film.js');
    assert.match(section, /productSummary: t\('home\.film\.summary'\)/);
    // A price in the summary would go stale the same way the frames can.
    assert.doesNotMatch(read('../lib/i18n/messages/en.mjs').match(/'home\.film\.summary': '[^\n]*'/)[0], /\d+ (credits|cr)\b/);
});

test('the film descriptions are screen-reader text, not visible copy', () => {
    const stage = read('../app/veyrnox/_components/ScreeningStage.js');
    assert.match(stage, /<p className="sr-only">\{copy\.breakthroughSummary\}<\/p>/);
    assert.match(stage, /copy\.breakthroughPoints\.map/);
    assert.match(stage, /\{copy\.breakthroughClose\}/);
    assert.match(stage, /<p className="sr-only">\{copy\.productSummary\}<\/p>/);
});

test('both films share one keyboard-operable screening stage', () => {
    const stage = read('../app/veyrnox/_components/ScreeningStage.js');
    assert.match(stage, /<FilmPlayer film=\{BREAKTHROUGH_FILM\}/);
    assert.match(stage, /<FilmPlayer film=\{LANDING_FILM\}/);
    assert.match(stage, /role="tablist"/);
    assert.match(stage, /ArrowLeft/);
    assert.match(stage, /ArrowRight/);
    assert.match(stage, /Home: 'breakthrough'/);
    assert.match(stage, /End: 'product'/);
    assert.doesNotMatch(stage, /<h1\b/, 'the films must not steal the page heading');
});

test('the player has a pause control and never preloads the file', () => {
    const player = read('../app/veyrnox/_components/FilmPlayer.js');
    assert.match(player, /preload="none"/);
    assert.match(player, /<button[\s\S]*onClick=\{toggle\}/);
    assert.match(player, /playbackMode\(/);
    // A film that cannot load must not leave a button that does nothing.
    assert.match(player, /onError=\{\(\) => setFailed\(true\)\}/);
    assert.match(player, /\{!failed && \(/);
});

test('the approved one-app copy resolves to real text in every locale', async () => {
    const { translator } = await import('../lib/i18n/translate.mjs');
    const keys = ['home.breakthrough.point1', 'home.breakthrough.point2', 'home.breakthrough.point3', 'home.breakthrough.point4', 'home.breakthrough.close'];
    const english = translator('en');
    for (const locale of ['de', 'fr', 'ja', 'zh']) {
        const t = translator(locale);
        for (const key of keys) {
            assert.notEqual(t(key), key, `${locale} shows the raw key ${key}`);
            assert.equal(t(key), english(key), `${locale} falls back to English for ${key}`);
        }
    }
});

test('the hero renders the approved lead line from the English messages', () => {
    assert.match(read('../app/veyrnox/_sections/hero.js'), /\{t\('home\.hero\.lead'\)\}/);
});
