import test from 'node:test';
import assert from 'node:assert/strict';
import { hookHarness, nodes, readEditorSource } from './helpers/editorRoundHarness.mjs';
import { englishAppImports } from './helpers/appI18nStub.mjs';
import * as details from '../app/veyrnox/_lib/editorMediaDetails.mjs';
import * as preferences from '../app/veyrnox/_lib/editorMediaPreferences.mjs';
import { emptySequence } from '../app/veyrnox/_lib/editorSequence.mjs';

// The Media panel can be only about 240 px tall, so a Library appended after the
// bin's own controls opened out of sight and the button looked dead.
test('an open Library replaces the media bin controls instead of being appended below them', () => {
    const h = hookHarness({ browser: { addEventListener() {}, removeEventListener() {}, localStorage: { getItem: () => null, setItem() {} } } });
    const { AdvancedMediaBin } = h.load('app/veyrnox/_components/editor/AdvancedMediaBin.js', {
        ...englishAppImports,
        './CompletionFlags': { useEditorCompletionFlags: () => ({}) },
        './LibraryGrid': { LibraryGrid: 'library-grid' },
        '../Button': { Button: 'button' }, '../Icon': { Icon: 'icon' },
        '../../_lib/editorMediaDetails.mjs': details, '../../_lib/editorMediaPreferences.mjs': preferences,
        '../../../lib/authClient': { getStoredUserId: () => 'owner', onSessionChange: () => () => {} },
    });
    const props = { tl: emptySequence(), blobs: { current: new Map() }, loaded: [], proxies: new Map() };
    const bin = h.render(AdvancedMediaBin, props);
    assert.ok(nodes(bin).some(node => node.props?.['data-testid'] === 'editor-import'));
    h.states[5]({ items: [{ mediaId: 'a' }], warnings: [] });
    const open = h.render(AdvancedMediaBin, props);
    assert.ok(nodes(open).some(node => node.type === 'library-grid'));
    assert.equal(nodes(open).some(node => node.props?.['data-testid'] === 'editor-import'), false);
});

test('the shared tool panel scrolls back to the top when the tool changes', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/MultitrackWorkspace.js');
    assert.match(source, /toolScroll\.current\)\s*toolScroll\.current\.scrollTop\s*=\s*0;?\s*\},\s*\[panel\]\)/);
    assert.match(source, /<div ref=\{toolScroll\}[^>]*overflow-y-auto/);
});

// Review findings on the same change.
test('picking a Library item returns to the bin, where the new file is listed', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/AdvancedMediaBin.js');
    assert.match(source, /await onIngest\(blob,item\.label,item\.mediaId\);\s*if\(isCurrent\(\)\)setLibrary\(null\);/);
});

test('restoring a draft reports progress without locking the editor, and the project bar hears about it', () => {
    const source = readEditorSource('app/veyrnox/_components/editor/MultitrackWorkspace.js');
    const restore = source.slice(source.indexOf('async function restoreDraftMedia'), source.indexOf('function discardDraft'));
    assert.doesNotMatch(restore, /setBusy/);
    assert.match(restore, /app\.editor\.project\.fetching/);
    assert.match(source, /<ProjectBar [^>]*filesRevision=\{tick\}/);
    assert.match(readEditorSource('app/veyrnox/_components/editor/ProjectBar.js'), /refreshRelink\(tl\); \}, \[tl, projectId, refreshRelink, filesRevision\]\)/);
});
