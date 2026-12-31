import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { SHIPPED_FONTS, canvasFontFamily, createFontLoader, fontHasItalic, timelineFontFaces } from '../app/veyrnox/_lib/editorFonts.mjs';
import { BRAND_FONTS, TEXT_EXTRAS, TEXT_FONTS } from '../app/veyrnox/_lib/editorTextStyle.mjs';
import { TEXT_DEFAULTS } from '../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { emptySequence, addSequenceText, updateSequenceClip } from '../app/veyrnox/_lib/editorSequence.mjs';
import { brandKitProblem, brandTextStyleFrom, emptyBrandKit } from '../lib/editorShared.js';
import { createPreviewer } from '../app/veyrnox/_lib/editorPreview.mjs';
import { renderScenario } from './helpers/appI18nRound7.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const WEB = new URL('../public/fonts/editor/', import.meta.url), PHONE = new URL('../apps/mobile/modules/editor-media/ios/Fonts/', import.meta.url);
const files = Object.values(SHIPPED_FONTS).flatMap(font => font.faces.map(face => face.file)).sort();
const titled = style => { const added = addSequenceText(emptySequence()); return updateSequenceClip(added, 'text', 't1', { style: { ...TEXT_DEFAULTS, ...style } }); };
const names = (...styles) => timelineFontFaces({ text: styles.map(style => ({ style })) }).map(face => face.file);

test('the website and the phone app ship the same font files, and no others', () => {
    assert.deepEqual(readdirSync(WEB).filter(name => name.endsWith('.ttf')).sort(), files);
    assert.deepEqual(readdirSync(PHONE).sort(), files);
    for (const file of files) assert.ok(readFileSync(new URL(file, WEB)).equals(readFileSync(new URL(file, PHONE))), file);
});
test('each font family is shipped with its licence', () => {
    const licences = readdirSync(new URL('licences/', WEB));
    for (const { faces } of Object.values(SHIPPED_FONTS)) assert.ok(licences.some(name => name.startsWith(`${faces[0].file.replace(/(-Regular)?\.ttf$/, '')}-`)), faces[0].file);
});
test('the phone names the same families as the website', () => {
    const swift = readFileSync(new URL('../apps/mobile/modules/editor-media/ios/EditorFonts.swift', import.meta.url), 'utf8');
    const table = swift.slice(swift.indexOf('shipped: [String: Faces]'), swift.indexOf('private static func four'));
    assert.deepEqual([...table.matchAll(/"([^"]+)": (?:four|Faces)\(/g)].map(match => match[1]).sort(), Object.keys(SHIPPED_FONTS).sort());
});
test('a title can use every listed font and a project with it stays valid', () => {
    assert.equal(new Set(TEXT_FONTS).size, TEXT_FONTS.length);
    for (const font of TEXT_FONTS) assert.equal(titled({ font }).error, undefined, font);
    for (const font of ['Comic Sans', 'figtree', 'constructor', '__proto__']) assert.ok(titled({ font }).error, font);
});
test('a brand kit keeps to the ten fonts its database check allows', () => {
    const sql = readFileSync(new URL('../packages/db/schema/supabase/0442_editor_brand_kit_v2.sql', import.meta.url), 'utf8');
    const allowed = /k->'fonts'\)[^]*?NOT IN \(([^)]*)\)/.exec(sql)[1].split(',').map(name => name.trim().slice(1, -1));
    assert.deepEqual([...BRAND_FONTS].sort(), allowed.sort());
    assert.ok(BRAND_FONTS.every(font => TEXT_FONTS.includes(font)));
    const style = { name: 'Title', size: 6, style: { ...TEXT_DEFAULTS, ...TEXT_EXTRAS } };
    assert.equal(brandKitProblem({ ...emptyBrandKit(), textStyles: [style] }), null);
    assert.ok(brandKitProblem({ ...emptyBrandKit(), fonts: ['Figtree'] }));
    assert.ok(brandKitProblem({ ...emptyBrandKit(), textStyles: [{ ...style, style: { ...style.style, font: 'Figtree' } }] }));
});
test('a title with a font the kit cannot save is refused before it joins the kit', () => {
    const saved = brandTextStyleFrom(' Title ', { size: 6, style: { font: 'Georgia', color: '#ff0000' } });
    assert.equal(brandKitProblem({ ...emptyBrandKit(), textStyles: [saved] }), null); assert.equal(saved.name, 'Title'); assert.equal(saved.style.color, '#ff0000');
    for (const font of ['Figtree', 'rounded', `VXFont_${'a'.repeat(64)}`]) assert.deepEqual(brandTextStyleFrom('Title', { size: 6, style: { font } }), { error: 'Choose an available font.' });
});
test('a font with one weight covers bold too, so the browser does not thicken it and the phone matches', () => {
    for (const [name, { faces }] of Object.entries(SHIPPED_FONTS)) {
        const covers = weight => faces.some(face => { const [from, to = from] = face.weight.split(' ').map(Number); return face.style === 'normal' && from <= weight && weight <= to; });
        assert.ok(covers(400) && covers(700), name);
    }
});
test('only the faces a title draws with are loaded', () => {
    assert.deepEqual(names({ font: 'Figtree', weight: 'bold' }), ['Figtree.ttf']);
    assert.deepEqual(names({ font: 'PT Serif', weight: 'normal', italic: true }), ['PTSerif-Italic.ttf']);
    assert.deepEqual(names({ font: 'Inter', weight: 'bold', italic: true }), ['Inter-BoldItalic.ttf']);
    assert.deepEqual(names({ font: 'Quicksand', weight: 'bold', italic: true }), ['Quicksand-Bold.ttf']);
    assert.deepEqual(names({ font: 'Bangers' }, { font: 'Bangers', weight: 'normal' }), ['Bangers.ttf']);
    assert.deepEqual(names({ font: 'rounded' }), ['Nunito.ttf']);
    assert.deepEqual(names({ font: 'Arial' }, undefined, {}), []);
    assert.deepEqual(timelineFontFaces({}), []);
});
test('fonts without slanted letters say so, and the rest keep Italic', () => {
    assert.deepEqual(TEXT_FONTS.filter(font => !fontHasItalic(font)), ['rounded', 'Alan Sans', 'Quicksand', 'Bangers']);
    assert.equal(fontHasItalic(`VXFont_${'a'.repeat(64)}`), true);
});
test('the website shows Italic as off for a font that cannot slant, and as chosen for one that can', async () => {
    const messages = await appMessagesFor('en');
    const italic = font => /<input[^>]*>/.exec(renderScenario({ area: 'typography', name: 'TypographyControls', props: { style: { font, italic: true }, onChange() {} } }, 'en', messages))[0];
    assert.match(italic('Bangers'), /disabled/); assert.doesNotMatch(italic('Bangers'), /checked=/);
    assert.match(italic('Figtree'), /checked=/); assert.doesNotMatch(italic('Figtree'), /disabled/);
});
test('canvas text names the font with a fitting fallback', () => {
    assert.equal(canvasFontFamily('Merriweather'), '"Merriweather", serif'); assert.equal(canvasFontFamily('Alan Sans'), '"Alan Sans", sans-serif');
    assert.equal(canvasFontFamily('Georgia'), '"Georgia", serif'); assert.equal(canvasFontFamily('Courier New'), '"Courier New", monospace');
    assert.equal(canvasFontFamily('sans-serif'), '"sans-serif", sans-serif'); assert.match(canvasFontFamily('rounded'), /^ui-rounded, "Nunito"/);
});

/** A page whose font files answer as told. */
function page(answer = () => Promise.resolve()) {
    const asked = [], added = [];
    const FontFaceCtor = function (family, source, descriptors) { Object.assign(this, { family, source, ...descriptors }); this.load = () => { asked.push(source); return answer(source); }; };
    return { asked, added, options: { FontFaceCtor, fontSet: { add: font => added.push(font) } } };
}
const figtree = { text: [{ style: { font: 'Figtree' } }] };
test('a font file is asked for once and joins the page with its weights', async () => {
    const { asked, added, options } = page(), loader = createFontLoader(options);
    await Promise.all([loader.forPreview(figtree), loader.forExport(figtree)]); await loader.forExport(figtree);
    assert.deepEqual(asked, ['url(/fonts/editor/Figtree.ttf)']);
    assert.deepEqual(added.map(({ family, weight, style }) => [family, weight, style]), [['Figtree', '300 900', 'normal']]);
});
test('an export stops when its font cannot be read, and the next try asks again', async () => {
    let fails = true;
    const { asked, options } = page(() => (fails ? Promise.reject(new Error('offline')) : Promise.resolve())), loader = createFontLoader(options);
    await assert.rejects(loader.forExport(figtree), /font in this video could not be loaded/);
    fails = false; await loader.forExport(figtree);
    assert.equal(asked.length, 2);
});
test('Cancel ends an export that is waiting for a font', async () => {
    const { options } = page(() => new Promise(() => {})), controller = new AbortController();
    const waiting = createFontLoader(options).forExport(figtree, controller.signal);
    controller.abort();
    await assert.rejects(waiting, { name: 'AbortError' });
    await assert.rejects(createFontLoader(options).forExport(figtree, controller.signal), { name: 'AbortError' });
});
test('a slow font holds the preview up once, then draws it again when it arrives', async () => {
    let arrive, redraws = 0;
    const { asked, options } = page(() => new Promise(resolve => { arrive = resolve; })), loader = createFontLoader({ ...options, waitMs: 5 }), redraw = () => { redraws += 1; };
    await loader.forPreview(figtree, redraw);
    const again = loader.forPreview(figtree, redraw).then(() => 'went on');
    assert.equal(await Promise.race([again, new Promise(resolve => setImmediate(resolve, 'waited'))]), 'went on');
    assert.equal(redraws, 0);
    arrive(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(redraws, 1); assert.equal(asked.length, 1);
    await loader.forPreview(figtree, redraw); assert.equal(redraws, 1);
});
test('the preview asks for a failed font again, but not for every frame', async () => {
    let fails = true, time = 0, redraws = 0;
    const { asked, options } = page(() => (fails ? Promise.reject(new Error('offline')) : Promise.resolve())), loader = createFontLoader({ ...options, retryMs: 1000, now: () => time });
    const redraw = () => { redraws += 1; }, settle = () => new Promise(resolve => setImmediate(resolve));
    await loader.forPreview(figtree, redraw); await loader.forPreview(figtree, redraw); time = 999; await loader.forPreview(figtree, redraw);
    assert.equal(asked.length, 1);
    time = 1000; fails = false; await loader.forPreview(figtree, redraw); await settle();
    assert.equal(asked.length, 2); assert.equal(redraws, 1);
});
test('a paused preview is painted again with the font that came late', async () => {
    let arrive;
    const { options } = page(() => new Promise(resolve => { arrive = resolve; })), painted = [];
    const context = new Proxy({}, { get: (target, key) => key === 'measureText' ? () => ({ width: 10 }) : target[key] ?? (() => ({ addColorStop() {} })), set: (target, key, value) => { target[key] = value; return true; } });
    const canvas = { width: 160, height: 90, getContext: () => { painted.push('frame'); return context; } };
    const preview = createPreviewer(new Map(), new Map(), undefined, createFontLoader({ ...options, waitMs: 5 }));
    assert.equal(await preview.draw(titled({ font: 'Figtree' }), 0, canvas), true); const before = painted.length;
    arrive(); await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(painted.length > before);
    preview.dispose();
});
test('a video without a shipped font needs nothing from the browser', async () => {
    await createFontLoader({ FontFaceCtor: undefined, fontSet: undefined }).forExport({ text: [{ style: { font: 'Arial' } }] });
    await assert.rejects(createFontLoader({ FontFaceCtor: undefined, fontSet: undefined }).forExport(figtree));
});
