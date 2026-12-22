import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outputSize } from '../app/veyrnox/_lib/editorExport.mjs';
import { contentSecurityPolicy } from '../lib/contentSecurityPolicy.mjs';
import { parseJsonc } from '../scripts/check-migration-ledger.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// ADR-0080: free browser editing is open; project persistence has its own server gate.
test('the editor rollout is preserved in both environments with owner-authorized production cloud saving', () => {
    const config = parseJsonc(read('wrangler.jsonc'));
    assert.equal(config.vars.EDITOR_TIMELINE_ENABLED, 'true');
    assert.equal(config.env.staging.vars.EDITOR_TIMELINE_ENABLED, 'true');
    assert.equal(config.vars.TENANT_PROJECTS_ENABLED, 'true');
    assert.equal(config.vars.EDITOR_MULTITRACK_ENABLED, 'true');
    assert.equal(config.vars.EDITOR_SHARED_TOOLS_ENABLED, 'true');
    assert.equal(config.vars.PROJECT_MEDIA_UPLOADS_ENABLED, undefined);
    // ADR-0145: the Cinema switches live in one JSON var.
    assert.equal(JSON.parse(config.vars.CINEMA_RUNTIME_FLAGS).subscriptions, 'false');
    assert.equal(JSON.parse(config.vars.CINEMA_RUNTIME_FLAGS).unlocks, 'false');
});

test('the request-time server flag controls the route and the Studio navigation', () => {
    const layout = read('app/veyrnox/app/editor/layout.js');
    assert.match(layout, /EDITOR_TIMELINE_ENABLED !== 'true'/);
    assert.match(layout, /<EditorUnavailable \/>/);
    assert.match(read('app/veyrnox/_components/editor/EditorUnavailable.js'), /app\.editor\.simple\.notAvailableHelp/);
    assert.doesNotMatch(layout, /notFound\(/);
    assert.match(layout, /robots: \{ index: false/);
    assert.match(read('app/veyrnox/layout.js'), /EditorFlagProvider enabled=\{process.env.EDITOR_TIMELINE_ENABLED === 'true'\}/);
    assert.match(read('app/veyrnox/_lib/studioNavigation.js'), /key: 'editor', href: '\/app\/editor'[^\n]*flag: 'editor'/);
    assert.match(read('app/veyrnox/_components/NavBar.js'), /editor: editorEnabled/);
    assert.doesNotMatch(read('app/veyrnox/app/editor/page.js'), /useEditorPreview|Preview unavailable/);
});

test('the editor adds no network call of its own and no engine the policy forbids', () => {
    const files = ['app/veyrnox/app/editor/page.js', 'app/veyrnox/_lib/editorExport.mjs', 'app/veyrnox/_lib/editorPreview.mjs', 'app/veyrnox/_lib/editorMedia.mjs'];
    for (const f of files) assert.doesNotMatch(read(f), /\bWebAssembly\b|wasm|eval\(|new Function|dangerouslySetInnerHTML/, f);
    const csp = contentSecurityPolicy('AAAAAAAAAAAAAAAAAAAAAA==', false, 'production');
    assert.doesNotMatch(csp, /wasm-unsafe-eval|unsafe-eval/, 'the production policy still forbids runtime code and WebAssembly');
    // The page itself never posts anything. Server calls live in two places: the Library reads (editorLibrary.mjs) and the
    // project bar (slice 3), which may only speak to the projects and workspaces routes, behind the projects server flag.
    assert.doesNotMatch(read('app/veyrnox/app/editor/page.js'), /method:\s*['"](POST|PUT|PATCH|DELETE)/);
    const bar = read('app/veyrnox/_components/editor/ProjectBar.js');
    for (const m of bar.matchAll(/gatewayFetch\((?:`|')([^`']*)/g)) assert.match(m[1], /^(\/(projects|workspaces)|\$\{endpoint\})/, m[1]);
    assert.match(bar, /const endpoint = projectId \? `\/projects\//);
    assert.match(bar, /useProjectsEnabled\(\)/);
    assert.match(bar, /if \(!enabled\) return null/);
});

test('output size keeps the first clip shape, even and within 1920 wide', () => {
    assert.deepEqual(outputSize(1920, 1080, 720), { width: 1280, height: 720 });
    assert.deepEqual(outputSize(1080, 1920, 1080), { width: 608, height: 1080 });
    const wide = outputSize(4000, 1000, 1080);
    assert.ok(wide.width <= 1920 && wide.width % 2 === 0 && wide.height % 2 === 0);
    assert.deepEqual(outputSize(0, 0, 999), { width: 1280, height: 720 });
});
