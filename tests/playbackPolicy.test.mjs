import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playbackMode, TOUCH_MAX_PLAY_MS } from '../app/veyrnox/_lib/playbackPolicy.js';

const base = { reducedMotion: false, saveData: false, effectiveType: '4g', canHover: true };

test('a mouse device plays on hover', () => {
    assert.equal(playbackMode(base), 'hover');
});

test('a touch device on a fast connection plays in view', () => {
    assert.equal(playbackMode({ ...base, canHover: false }), 'inview');
});

test('an unknown connection type is treated as fast', () => {
    assert.equal(playbackMode({ ...base, canHover: false, effectiveType: undefined }), 'inview');
});

test('reduced motion and data-saver switch playback off on every device', () => {
    for (const canHover of [true, false]) {
        assert.equal(playbackMode({ ...base, canHover, reducedMotion: true }), 'off');
        assert.equal(playbackMode({ ...base, canHover, saveData: true }), 'off');
    }
});

test('a slow connection switches touch playback off', () => {
    for (const effectiveType of ['slow-2g', '2g', '3g']) {
        assert.equal(playbackMode({ ...base, canHover: false, effectiveType }), 'off', effectiveType);
    }
});

test('a slow connection does not block hover: nothing plays until the user asks', () => {
    assert.equal(playbackMode({ ...base, effectiveType: '3g' }), 'hover');
});

test('touch autoplay stops within the WCAG 2.2.2 five second line', () => {
    assert.ok(TOUCH_MAX_PLAY_MS <= 5000);
});

test('Library clips play while on screen, with a pause switch, through the shared policy', () => {
    const read = (p) => readFileSync(new URL(`../app/veyrnox/${p}`, import.meta.url), 'utf8');
    // Always-on previews need a way to stop them (WCAG 2.2.2): the page must carry the switch.
    assert.match(read('app/library/page.js'), /<PreviewToggle \/>/);
    // The card the page renders, not a copy of it: the page once kept a correct card nobody used.
    assert.match(read('app/library/page.js'), /import\('\.\.\/\.\.\/_components\/LibraryJobCard'\)/);
    assert.doesNotMatch(read('app/library/page.js'), /function JobCard|<video/);
    assert.doesNotMatch(read('_components/LibraryJobCard.js'), /autoPlay|<video/);
    assert.match(read('_components/LibraryJobCard.js'), /<LibraryClip cardRef=\{card\} /);
    const clip = read('_components/LibraryClip.js');
    assert.match(clip, /useClipPlayback\(cardRef, videoRef, true, true\)/);
    assert.doesNotMatch(clip, /autoPlay|controls/);
    const tile = read('_components/MediaTile.js');
    assert.match(tile, /useClipPlayback\(rootRef, videoRef, nearViewport && !player\)/);
    assert.match(tile, /rootMargin: '600px 0px'/, 'tiles only mount video players near the viewport');
    assert.match(tile, /\{clip\?\.poster && \(/, 'a still poster is available before the video player mounts');
    const hook = read('_lib/useClipPlayback.js');
    assert.match(hook, /playbackMode\(\{\s*reducedMotion: reducedQuery\.matches,\s*saveData: /);
    assert.match(hook, /window\.setTimeout\(stop, TOUCH_MAX_PLAY_MS\)/);
    assert.match(hook, /if \(mode === 'off'\) return undefined;/);
});

test('always-on previews stop for reduced motion, data-saver, a slow connection and the pause switch', () => {
    for (const canHover of [true, false]) {
        assert.equal(playbackMode({ ...base, canHover, always: true }), 'always');
        assert.equal(playbackMode({ ...base, canHover, always: true, reducedMotion: true }), 'off');
        assert.equal(playbackMode({ ...base, canHover, always: true, saveData: true }), 'off');
        assert.equal(playbackMode({ ...base, canHover, always: true, effectiveType: '3g' }), 'off');
    }
    const hook = readFileSync(new URL('../app/veyrnox/_lib/useClipPlayback.js', import.meta.url), 'utf8');
    assert.match(hook, /always && previewsPaused\(\)/);
    assert.match(readFileSync(new URL('../app/veyrnox/veyrnox.css', import.meta.url), 'utf8'), /\[data-vx-previews-paused\][^{]*\{ animation-play-state: paused/);
});
