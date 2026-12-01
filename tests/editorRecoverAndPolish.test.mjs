import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreTimelineMedia } from '../app/veyrnox/_lib/editorRestoreMedia.mjs';
import { pasteFrame } from '../app/veyrnox/_lib/editorSelection.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { hookHarness, readEditorSource } from './helpers/editorRoundHarness.mjs';

const device = 'd-11111111-1111-4111-8111-111111111111';
const gone = 'd-22222222-2222-4222-8222-222222222222';
const media = id => ({ id, name: `${id}.mp4`, kind: 'video', frames: 30 });
const timeline = { media: Object.fromEntries([device, gone, 'j-abc', 'l-local'].map(id => [id, media(id)])) };
timeline.media.asset = { ...media('asset'), assetSource: { projectId: 'p', assetId: 'a' } };

// A recovered draft is only a timeline: without this the clips come back with no picture or sound.
test('recovery fetches every file it can reach again and names the ones it cannot', async () => {
    const blobs = new Map(), asked = [];
    const result = await restoreTimelineMedia(timeline, blobs, {
        loadLibrary: async item => { asked.push(item.id); if (item.id === gone) throw new Error('gone'); return { blob: `blob:${item.id}` }; },
        loadAsset: async item => ({ blob: `asset:${item.assetId}` }),
    });
    assert.deepEqual(asked, [device, gone, 'j-abc']);
    assert.deepEqual([...blobs.keys()].sort(), ['asset', device, 'j-abc']);
    assert.deepEqual(result.missing.map(item => item.id).sort(), [gone, 'l-local']);
    assert.equal(result.restored, 3);
});

test('recovery stops writing once another timeline or account replaces it', async () => {
    const blobs = new Map();
    let current = true;
    const result = await restoreTimelineMedia(timeline, blobs, {
        loadLibrary: async () => { current = false; return { blob: 'late' }; },
        loadAsset: async () => ({ blob: 'late' }),
        isCurrent: () => current,
    });
    assert.equal(blobs.size, 0);
    assert.equal(result, null);
});

test('the Recover button restores the files, not just the timeline', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/MultitrackWorkspace.js');
    assert.match(source, /function recoverDraft\(\)\{[\s\S]{0,400}restoreDraftMedia\(draftCandidate\.timeline\)/);
});

test('paste on the last frame appends instead of covering that frame', () => {
    assert.equal(pasteFrame(389, 390), 390);
    assert.equal(pasteFrame(200, 390), 200);
    assert.equal(pasteFrame(0, 0), 0);
});

// The Vey helper is mounted above the app's message catalogs, so it only has the public ones.
test('the editor helper button never shows a translation key', () => {
    const h = hookHarness();
    const { EditorHelperLauncher } = h.load('app/veyrnox/_components/editor/EditorHelperLauncher.js', {
        '../../../../components/I18nProvider': { useI18n: () => ({ t: translator('en') }) },
        'react-dom': { createPortal: node => node },
    });
    for (const open of [false, true]) {
        const button = h.render(EditorHelperLauncher, { host: {}, open });
        assert.equal(button.props.children, open ? 'Close Vey' : 'Ask Vey');
    }
});
