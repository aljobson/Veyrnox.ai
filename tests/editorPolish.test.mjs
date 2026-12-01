import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { newAudioOverlap, rippleReachedOtherTracks, shownNumber } from '../app/veyrnox/_lib/editorEditNotices.mjs';
import { hookHarness, nodes, readEditorSource } from './helpers/editorRoundHarness.mjs';
import { englishAppImports } from './helpers/appI18nStub.mjs';
import * as details from '../app/veyrnox/_lib/editorMediaDetails.mjs';
import * as preferences from '../app/veyrnox/_lib/editorMediaPreferences.mjs';
import { emptySequence } from '../app/veyrnox/_lib/editorSequence.mjs';

const clip = (id, start, len, trackId = 'a-0') => ({ id, start, len, trackId });
const tl = (video = [], audio = []) => ({ video, audio, text: [] });

test('two audio clips that start to overlap on one track are reported; ones that already did, or sit on other tracks, are not', () => {
    const before = tl([], [clip('a1', 0, 300), clip('a2', 300, 300)]);
    assert.equal(newAudioOverlap(before, tl([], [clip('a1', 0, 541), clip('a2', 300, 300)])), true);
    assert.equal(newAudioOverlap(before, before), false);
    const already = tl([], [clip('a1', 0, 541), clip('a2', 300, 300)]);
    assert.equal(newAudioOverlap(already, already), false);
    assert.equal(newAudioOverlap(before, tl([], [clip('a1', 0, 541), clip('a2', 300, 300, 'a-1')])), false);
});

test('a ripple delete that removed or shortened clips on other tracks is reported', () => {
    const before = tl([clip('v1', 0, 100, 'v-0'), clip('v2', 100, 150, 'v-0')], [clip('a1', 0, 400)]);
    assert.equal(rippleReachedOtherTracks(before, tl([clip('v1', 0, 100, 'v-0')], []), ['a1']), true);
    assert.equal(rippleReachedOtherTracks(before, tl([clip('v1', 0, 100, 'v-0'), clip('v2', 100, 50, 'v-0')], []), ['a1']), true);
    // Clips that only moved earlier, or the deleted ones themselves, are not "reached".
    assert.equal(rippleReachedOtherTracks(before, tl([clip('v1', 0, 100, 'v-0'), clip('v2', 0, 150, 'v-0')], []), ['a1']), false);
    assert.equal(rippleReachedOtherTracks(tl([], [clip('a1', 0, 400)]), tl([], []), ['a1']), false);
});

test('seconds are shown to the millisecond, not as a long fraction of a frame', () => {
    assert.equal(shownNumber(151 / 30), 5.033);
    assert.equal(shownNumber(5), 5);
    assert.equal(shownNumber(0.1 + 0.2), 0.3);
    assert.equal(shownNumber('x'), 'x');
});
test('the number box shows the short value and does not treat an untouched box as an edit', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/EditorFields.js');
    assert.match(source, /defaultValue=\{shownNumber\(value\)\}/);
    assert.match(source, /n !== shownNumber\(value\)/);
});

test('the notices exist in every language, as sentences and not as keys', () => {
    for (const file of readdirSync(new URL('../lib/i18n/messages/app/', import.meta.url)).filter(name => /^[a-z]{2}$/.test(name))) {
        const text = readFileSync(new URL(`../lib/i18n/messages/app/${file}/editor-workspace.mjs`, import.meta.url), 'utf8');
        for (const key of ['app.editor.workspace.audioOverlap', 'app.editor.workspace.rippleReached']) assert.match(text, new RegExp(`"${key}": "[^"]{12,}"`), `${file} ${key}`);
    }
});
test('the workspace shows both notices', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/MultitrackWorkspace.js');
    assert.match(source, /newAudioOverlap\(ref\.current\.now, next\)/);
    assert.match(source, /rippleReachedOtherTracks\(/);
});

test('a video opened from a link is not called "Audio"', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/MultitrackWorkspace.js');
    assert.doesNotMatch(source, /handoff\.name \|\| t\('app\.library\.kind\.audio'\)/);
    assert.match(source, /handoff\.name \|\| t\(`app\.library\.kind\.\$\{result\.kind\}`\)/);
});

test('trim handles are wider on a desktop and have a larger hit area than they show', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/TrackTimeline.js');
    assert.match(source, /md:w-3 before:absolute before:inset-y-0 before:-inset-x-1/);
});

// The Library list is slow to fetch (one request per item), so it is kept and shown at once when reopened.
test('reopening the Library shows the last list immediately while it refreshes', async () => {
    const h = hookHarness({ browser: { addEventListener() {}, removeEventListener() {}, localStorage: { getItem: () => null, setItem() {} } } });
    let calls = 0, release;
    const page = { items: [{ mediaId: 'a', label: 'A' }], warnings: [], next: null };
    const { AdvancedMediaBin } = h.load('app/veyrnox/_components/editor/AdvancedMediaBin.js', {
        ...englishAppImports,
        './CompletionFlags': { useEditorCompletionFlags: () => ({}) }, './LibraryGrid': { LibraryGrid: 'library-grid' },
        '../Button': { Button: 'button' }, '../Icon': { Icon: 'icon' },
        '../../_lib/editorMediaDetails.mjs': details, '../../_lib/editorMediaPreferences.mjs': preferences,
        '../../_lib/editorLibraryCollection.mjs': { listEditorLibrary: () => { calls++; return calls === 1 ? Promise.resolve(page) : new Promise(resolve => { release = () => resolve(page); }); }, loadEditorLibraryItem: async () => ({}) },
        '../../../lib/authClient': { getStoredUserId: () => 'owner', onSessionChange: () => () => {} },
    });
    const props = { tl: emptySequence(), blobs: { current: new Map() }, loaded: [], proxies: new Map(), onIngest() {} };
    const open = () => nodes(h.render(AdvancedMediaBin, props)).find(node => node.type === 'button' && node.props.children === 'Add from my Library').props.onClick();
    await open();
    h.states[5](null);
    const second = open();
    const grid = () => nodes(h.render(AdvancedMediaBin, props)).find(node => node.type === 'library-grid');
    assert.ok(grid(), 'the list is there before the second fetch answers');
    assert.ok(!grid().props.disabled, 'and it can be picked from while it refreshes');
    // Closed (or picked from) before the refresh ends: the refresh must not open it again.
    nodes(h.render(AdvancedMediaBin, props)).find(node => node.type === 'button' && node.props.children === 'Close Library').props.onClick();
    release(); await second;
    assert.equal(grid(), undefined, 'a late refresh does not reopen a closed Library');
});
