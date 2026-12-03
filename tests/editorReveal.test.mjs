import test from 'node:test';
import assert from 'node:assert/strict';
import { revealScrollDelta } from '../app/veyrnox/_lib/editorReveal.mjs';
import { readEditorSource } from './helpers/editorRoundHarness.mjs';

const box = (top, bottom) => ({ top, bottom });
// A track list 200 px tall at y 100-300, with a 28 px heading row.
const list = box(100, 300);

test('a row already in view is left alone', () => {
    assert.equal(revealScrollDelta(list, box(150, 226), 28), 0);
    assert.equal(revealScrollDelta(list, box(128, 204), 28), 0);
});
test('a row below the visible list scrolls up to it, not past its own top', () => {
    assert.equal(revealScrollDelta(list, box(330, 406), 28), 106);
    assert.equal(revealScrollDelta(box(100, 160), box(400, 476), 28), 272, 'a short list still keeps the row top in view');
});
test('a row hidden under the heading scrolls down to it', () => {
    assert.equal(revealScrollDelta(list, box(110, 186), 28), -18);
    assert.equal(revealScrollDelta(list, box(20, 96), 28), -108);
});

// Review: only a heading that stays over the top of the box is reserved, so a row already in view does not move.
test('a row already in view under a sticky toolbar is left alone, and one under the toolbar scrolls clear of it', () => {
    const band = box(0, 130);
    assert.equal(revealScrollDelta(band, box(50, 122), 40), 0);
    assert.equal(revealScrollDelta(band, box(50, 122), 68), -18, 'the old 28 px extra would have moved it');
    assert.equal(revealScrollDelta(band, box(10, 82), 40), -30);
    assert.equal(revealScrollDelta(list, box(100, 176), 0), 0, 'the list has no sticky heading');
});

// A new title goes on the Text track, which can be below the visible rows.
test('the track list scrolls a newly selected clip into view', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/TrackTimeline.js');
    assert.match(source, /revealScrollDelta\(box\.getBoundingClientRect\(\), el\.getBoundingClientRect\(\), sticky\)/);
    assert.match(source, /box\.scrollHeight <= box\.clientHeight \+ 1\) continue/);
    assert.doesNotMatch(source, /querySelector\(`\[data-testid=/);
    assert.match(source, /\[selected\?\.id\]/);
    assert.match(source, /<section ref=\{rows\} aria-label=\{t\("app\.editor\.tracks\.title"\)\}/);
});
