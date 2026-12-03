import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workspace = readFileSync(new URL('../app/veyrnox/_components/editor/MultitrackWorkspace.js', import.meta.url), 'utf8');
const catalog = readFileSync(new URL('../app/veyrnox/_components/editor/CatalogPanel.js', import.meta.url), 'utf8');

test('on a phone the tool list and the open tool share one scrolling panel, so the open tool cannot be squeezed to nothing', () => {
    const aside = workspace.split('\n').find(line => line.includes('app.editor.workspace.projectMedia'));
    assert.match(aside, /overflow-y-auto[^`]*md:overflow-hidden/, 'the panel scrolls below md and clips at md and up');
    assert.match(workspace, /className="min-w-0 shrink-0 space-y-3 py-1 pe-1 md:flex-1 md:shrink md:overflow-y-auto"/, 'the open tool keeps its height on a phone');
    assert.doesNotMatch(workspace, /className="min-w-0 flex-1 space-y-3 overflow-y-auto py-1 pe-1"/);
});

test('choosing a tool on a phone brings it into view, but the first render does not scroll', () => {
    assert.match(workspace, /toolsOpened\.current&&typeof matchMedia==='function'&&matchMedia\('\(max-width: 767px\)'\)\.matches\)box\.scrollIntoView\(\{block:'start'\}\)/);
    assert.match(workspace, /toolsOpened\.current=true/);
});

test('Effects says why every effect is greyed out when no clip is selected', () => {
    assert.match(catalog, /\{!item && <p role="status"[^>]*>\{t\("app\.editor\.catalog\.effectsNeedClip"\)\}<\/p>\}/);
});
