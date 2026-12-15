import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  CHECK_REPORT_SCHEMA,
  extractOversizedLiteralChunks,
  runBlaCheck,
  validateScopeConfig,
} from './check.mjs';

const FIXED_NOW = '2026-12-15T18:00:00Z';
const VALID_EXPIRY = '2027-01-10T18:00:00Z';
const EXPIRED_EXPIRY = '2026-12-15T17:59:59Z';
const TOO_FAR_EXPIRY = '2027-02-01T18:00:00Z';

// Construct synthetic trigger strings dynamically so static repo secret scanners do not misread test fixtures.
const SYNTH_FLAG = ['FLAG', '{Synthetic_Canary_Token_998877}'].join('');
const SYNTH_PEM = ['-----BEGIN ', 'SYNTHETIC TEST KEY-----'].join('');
const SYNTH_HEX_A = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const SYNTH_HEX_B = '09f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a';
const SYNTH_HIGH_ENTROPY = 'AlphaBetaGammaDelta!@#$%^&*()_+-=1234567890';

function sha256(str) {
  return createHash('sha256').update(Buffer.from(str, 'utf8')).digest('hex');
}

function makeBaseScope(reviewedFindings = []) {
  return {
    schema: 'veyrnox-bla-scope/v1',
    blaVersion: '3.0.1',
    maxReviewWindowDays: 30,
    excludes: {
      pathSegments: [
        '__tests__',
        '__fixtures__',
        'tests',
        'fixtures',
        'e2e',
        '__mocks__',
        'node_modules',
        '.git',
        '.next',
        '.open-next',
        'coverage',
        'dist',
        'build',
        'Pods',
      ],
      fileGlobs: ['*.test.*', '*.spec.*', '*.stories.*', '*.snap', '*.map'],
      forbiddenPathSegments: ['credentials', 'signing'],
      forbiddenBasenames: ['.env', '.env.*', '.dev.vars', '.dev.vars.*'],
      forbiddenExtensions: ['.pem', '.p12', '.p8', '.mobileprovision', '.keystore', '.jks', '.zip'],
    },
    targets: {
      web: {
        roots: ['app', 'components', 'lib', 'packages', 'workers', 'public/audio-worklets'],
        rootFiles: ['middleware.js', 'worker.js', 'worker-entry.js', 'instrumentation.js'],
        followLocalImports: true,
        sharedPathsCheckedElsewhere: [],
      },
      mobile: {
        roots: ['apps/mobile/src'],
        rootFiles: [],
        followLocalImports: false,
        sharedPathsCheckedElsewhere: ['app/veyrnox/_lib', 'lib'],
      },
    },
    policy: {
      hardFailRules: {
        plaintext: ['plaintext-flag-literal', 'plaintext-pem-header', 'plaintext-derive-keyname'],
        lane: [
          'indexed-lane-oracle-loop',
          'per-byte-wasm-lane-oracle',
          'chained-per-index-compare',
          'split-segment-lane-compare',
        ],
      },
      baselineEligibleRules: {
        web: ['plaintext-b64-or-hex', 'per-lane-byte-compare-array', 'independent-lane-and-reduce'],
        mobile: ['plaintext-b64-or-hex', 'per-lane-byte-compare-array', 'split-segment-lane-compare'],
      },
      baselinePathRestrictions: {
        'web:independent-lane-and-reduce': [
          'lib/filmMasterTicket.js',
          'lib/adminEdgeRateLimit.js',
          'app/veyrnox/_lib/liveEdit/photoFormat.js',
        ],
        'mobile:split-segment-lane-compare': ['apps/mobile/src/lib/appLinks.ts'],
      },
      advisoryRules: ['plaintext-high-entropy', 'plaintext-url-endpoint'],
    },
    reviewedFindings,
  };
}

function withTempGitRepo(files, fn, { symlinks = [] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'bla-test-repo-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['config', 'user.email', 'test@veyrnox.local'], { cwd: dir });
    execFileSync('git', ['config', 'user.name', 'Veyrnox Test'], { cwd: dir });
    for (const [relPath, content] of Object.entries(files)) {
      const full = path.join(dir, relPath);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf8');
    }
    for (const { linkPath, target } of symlinks) {
      const full = path.join(dir, linkPath);
      mkdirSync(path.dirname(full), { recursive: true });
      symlinkSync(target, full);
    }
    execFileSync('git', ['add', '-A'], { cwd: dir });
    execFileSync('git', ['commit', '-q', '-m', 'fixture'], { cwd: dir });
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function makeFakeBlaBin(dir, scriptBody) {
  const binPath = path.join(dir, 'fake-bla.mjs');
  writeFileSync(binPath, `#!/usr/bin/env node\n${scriptBody}\n`, 'utf8');
  chmodSync(binPath, 0o755);
  return binPath;
}

test('clean web and mobile repos pass, report surfaces/shared paths, and delete disposable projections', () => {
  withTempGitRepo(
    {
      'app/page.js': "'use client';\nimport { fmt } from '../lib/shared.js';\nexport default function Page() { return fmt('ok'); }\n",
      'app/api/ping/route.js': "import { fmt } from '../../../lib/shared.js';\nexport function GET() { return fmt('pong'); }\n",
      'lib/shared.js': 'export function fmt(x) { return String(x); }\n',
      'apps/mobile/src/index.ts': 'export const ok = true;\n',
    },
    (repoRoot) => {
      const webRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(webRes.ok, true);
      assert.equal(webRes.exitCode, 0);
      assert.equal(webRes.report.schema, CHECK_REPORT_SCHEMA);
      assert.equal(webRes.report.status, 'pass');
      assert.equal(webRes.report.coverage.eligibleJsFiles, 3);
      assert.deepEqual(webRes.report.coverage.surfaces, { client: 1, server: 1, shared: 1 });
      assert.equal(webRes.report.coverage.checks.plaintextSecret.processed, 3);
      assert.equal(webRes.report.coverage.checks.laneIndependence.processed, 3);
      assert.equal(existsSync(webRes.projectionDir), false, 'disposable projection must be deleted');

      const mobRes = runBlaCheck({ target: 'mobile', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(mobRes.ok, true);
      assert.equal(mobRes.report.coverage.eligibleJsFiles, 1);
      assert.deepEqual(mobRes.report.coverage.sharedPathsCheckedElsewhere, ['app/veyrnox/_lib', 'lib']);
      assert.equal(existsSync(mobRes.projectionDir), false, 'mobile projection must be deleted');
    },
  );
});

test('catches findings in ordinary filename beyond file 64 (bypasses BLA 48/64 caps)', () => {
  const files = {};
  for (let i = 1; i <= 75; i += 1) {
    const num = String(i).padStart(3, '0');
    files[`app/mod-${num}.js`] = `export const v${num} = ${i};\n`;
  }
  files['app/mod-072.js'] = `export const sentinel = '${SYNTH_FLAG}';\n`;

  withTempGitRepo(files, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, false);
    assert.equal(res.report.coverage.checks.plaintextSecret.expected, 75);
    assert.equal(res.report.coverage.checks.plaintextSecret.processed, 75);
    assert.ok(
      res.report.failures.some((f) => f.code === 'hard-fail-rule' && f.rule === 'plaintext-flag-literal' && f.path === 'app/mod-072.js'),
    );
  });
});

test('catches findings in deeply nested JSX beyond depth 8 (bypasses BLA depth cap & JSX exclusion)', () => {
  const deepPath = 'app/a/b/c/d/e/f/g/h/i/DeepGate.jsx';
  const jsxCode = [
    "'use client';",
    'export function DeepGate({ key }) {',
    '  const ok = key.charCodeAt(0) === 65 && key.charCodeAt(1) === 66 && key.charCodeAt(2) === 67;',
    `  const hdr = '${SYNTH_PEM}';`,
    '  return <div>{ok ? hdr : null}</div>;',
    '}',
  ].join('\n');

  withTempGitRepo({ [deepPath]: jsxCode }, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, false);
    assert.ok(res.report.failures.some((f) => f.rule === 'plaintext-pem-header' && f.path === deepPath));
    assert.ok(res.report.failures.some((f) => f.rule === 'chained-per-index-compare' && f.path === deepPath));
  });
});

test('catches literal beyond 800,000-character cap via syntax-aware chunking and rejects unhandled oversized single literal', () => {
  const padLine = 'export const x = "ok";\n';
  const prefix = padLine.repeat(37_000); // ~851,000 chars (> 800,000)
  assert.ok(prefix.length > 800_000);
  const bigFile = `${prefix}\nexport const tail = '${SYNTH_FLAG}';\n`;

  withTempGitRepo({ 'lib/huge.js': bigFile }, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, false);
    assert.equal(res.report.coverage.checks.plaintextSecret.oversizedSyntaxAware, 1);
    assert.ok(res.report.failures.some((f) => f.rule === 'plaintext-flag-literal' && f.path === 'lib/huge.js'));
  });

  // Single literal exceeding max chunk size must fail closed
  const singleHuge = `export const blob = "${'a'.repeat(810_000)}";\n`;
  assert.throws(() => extractOversizedLiteralChunks(singleHuge), /oversized-single-literal/);

  withTempGitRepo({ 'lib/unhandledHuge.js': singleHuge }, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, false);
    assert.ok(res.report.failures.some((f) => f.code === 'unhandled-oversized-input' && f.path === 'lib/unhandledHuge.js'));
  });
});

test('excludes test/fixture/story/snap/map files and fails when shipped code imports excluded test code', () => {
  const baseFiles = {
    'app/clean.js': 'export const ok = 1;\n',
    'app/__tests__/secret.js': `export const s = '${SYNTH_FLAG}';\n`,
    'app/sample.test.js': `export const s = '${SYNTH_PEM}';\n`,
    'app/sample.spec.ts': `export const s = '${SYNTH_FLAG}';\n`,
    'app/sample.stories.jsx': `export const s = '${SYNTH_FLAG}';\n`,
    'app/sample.snap': `${SYNTH_FLAG}\n`,
    'app/sample.js.map': `{"sourcesContent":["${SYNTH_FLAG}"]}\n`,
  };

  withTempGitRepo(baseFiles, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, true);
    assert.equal(res.report.coverage.eligibleJsFiles, 1);
    assert.equal(res.report.coverage.excludedInRoots, 6);
  });

  // Shipped code importing excluded test file must fail closed
  withTempGitRepo(
    {
      ...baseFiles,
      'app/clean.js': "import { s } from './__tests__/secret.js';\nexport const leaked = s;\n",
    },
    (repoRoot) => {
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(res.ok, false);
      assert.ok(res.report.failures.some((f) => f.code === 'excluded-test-imported' && f.path === 'app/clean.js'));
    },
  );
});

test('rejects symlinks, forbidden dotenv/pem files, and empty target sets', () => {
  withTempGitRepo(
    { 'app/real.js': 'export const a = 1;\n' },
    (repoRoot) => {
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(res.ok, false);
      assert.ok(res.report.failures.some((f) => f.code === 'symlink-rejected' && f.path === 'app/link.js'));
    },
    { symlinks: [{ linkPath: 'app/link.js', target: 'real.js' }] },
  );

  withTempGitRepo(
    { 'app/clean.js': 'export const a = 1;\n', 'app/.env.local': 'KEY=1\n', 'lib/signing.pem': 'x\n' },
    (repoRoot) => {
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(res.ok, false);
      assert.ok(res.report.failures.some((f) => f.code === 'forbidden-sensitive-file' && f.path === 'app/.env.local'));
      assert.ok(res.report.failures.some((f) => f.code === 'forbidden-sensitive-file' && f.path === 'lib/signing.pem'));
    },
  );

  withTempGitRepo({ 'README.md': '# empty\n' }, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, false);
    assert.ok(res.report.failures.some((f) => f.code === 'empty-target-set'));
  });
});

test('fails closed on malformed JSON, tool execution failure, wrong intensity, and inconsistent exit code', () => {
  withTempGitRepo({ 'app/clean.js': 'export const a = 1;\n' }, (repoRoot) => {
    const badJsonBin = makeFakeBlaBin(repoRoot, 'process.stdout.write("{not-json"); process.exit(0);');
    const r1 = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW, blaBinPath: badJsonBin });
    assert.equal(r1.ok, false);
    assert.ok(r1.report.failures.some((f) => f.code === 'invalid-json-output'));

    const crashBin = makeFakeBlaBin(repoRoot, 'process.stderr.write("boom"); process.exit(1);');
    const r2 = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW, blaBinPath: crashBin });
    assert.equal(r2.ok, false);
    assert.ok(r2.report.failures.some((f) => f.code === 'tool-execution-error'));

    const wrongIntensityBin = makeFakeBlaBin(
      repoRoot,
      'console.log(JSON.stringify({ schema: "bla-packaging-gates/v1", intensity: "balanced", shouldRefuseBankrupt: false, blocking: [], findings: [] }));',
    );
    const r3 = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW, blaBinPath: wrongIntensityBin });
    assert.equal(r3.ok, false);
    assert.ok(r3.report.failures.some((f) => f.code === 'invalid-bla-report-schema'));

    const mismatchExitBin = makeFakeBlaBin(
      repoRoot,
      'console.log(JSON.stringify({ schema: "bla-packaging-gates/v1", intensity: "bankrupt", shouldRefuseBankrupt: true, blocking: [], findings: [] })); process.exit(0);',
    );
    const r4 = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW, blaBinPath: mismatchExitBin });
    assert.equal(r4.ok, false);
    assert.ok(r4.report.failures.some((f) => f.code === 'inconsistent-cli-exit'));
  });
});

test('strictly redacts all secret literals, high-entropy strings, and source excerpts from output', () => {
  const dirty = [
    `export const a = '${SYNTH_FLAG}';`,
    `export const b = '${SYNTH_PEM}';`,
    `export const c = '${SYNTH_HEX_A}';`,
    `export const d = '${SYNTH_HIGH_ENTROPY}';`,
    "export const e = 'deriveLocal';",
  ].join('\n');

  withTempGitRepo({ 'app/leak.js': dirty }, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, false);
    const serialized = JSON.stringify(res.report);
    for (const secret of [SYNTH_FLAG, SYNTH_PEM, SYNTH_HEX_A, SYNTH_HIGH_ENTROPY, 'deriveLocal', 'export const a']) {
      assert.equal(serialized.includes(secret), false, `output must not leak ${secret.slice(0, 12)}`);
    }
    for (const forbiddenKey of ['"literal"', '"evidence"', '"excerpt"', '"refuseMessage"', '"oneLineAdvice"']) {
      assert.equal(serialized.includes(forbiddenKey), false, `output must not include ${forbiddenKey}`);
    }
  });
});

test('negative control: same-count byte substitution fails closed even when finding count stays identical', () => {
  const originalContent = `export const digest = '${SYNTH_HEX_A}';\n`;
  const substitutedContent = `export const digest = '${SYNTH_HEX_B}';\n`;
  const scope = makeBaseScope([
    {
      platform: 'web',
      path: 'lib/digests.js',
      rule: 'plaintext-b64-or-hex',
      blaVersion: '3.0.1',
      sha256: sha256(originalContent),
      count: 1,
      rationale: 'Reviewed synthetic public content digest constant.',
      owner: 'veyrnox-web-backend-builder',
      reviewer: 'security-engineer',
      expiresAt: VALID_EXPIRY,
    },
  ]);

  // Exact match passes
  withTempGitRepo({ 'lib/digests.js': originalContent }, (repoRoot) => {
    const okRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: scope, now: FIXED_NOW });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.report.reviewedBaseline.matchedEntries, 1);
  });

  // Same count (1), different bytes -> MUST fail closed
  withTempGitRepo({ 'lib/digests.js': substitutedContent }, (repoRoot) => {
    const badRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: scope, now: FIXED_NOW });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.report.failures.some((f) => f.code === 'baseline-sha256-mismatch' && f.path === 'lib/digests.js'));
  });
});

test('negative controls: expired, >30d, self-approved, glob, duplicate, stale, and hard-fail baseline entries fail closed', () => {
  const nowMs = Date.parse(FIXED_NOW);
  const content = `export const digest = '${SYNTH_HEX_A}';\n`;
  const digest = sha256(content);

  // Expired entry fails on live run
  withTempGitRepo({ 'lib/digests.js': content }, (repoRoot) => {
    const expiredScope = makeBaseScope([
      {
        platform: 'web',
        path: 'lib/digests.js',
        rule: 'plaintext-b64-or-hex',
        blaVersion: '3.0.1',
        sha256: digest,
        count: 1,
        rationale: 'Expired synthetic baseline entry.',
        owner: 'veyrnox-web-backend-builder',
        reviewer: 'security-engineer',
        expiresAt: EXPIRED_EXPIRY,
      },
    ]);
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: expiredScope, now: FIXED_NOW });
    assert.equal(res.ok, false);
    assert.ok(res.report.failures.some((f) => f.code === 'expired-baseline-entry'));
  });

  // Stale entry fails when finding is resolved
  withTempGitRepo({ 'lib/digests.js': 'export const digest = "short";\n' }, (repoRoot) => {
    const staleScope = makeBaseScope([
      {
        platform: 'web',
        path: 'lib/digests.js',
        rule: 'plaintext-b64-or-hex',
        blaVersion: '3.0.1',
        sha256: digest,
        count: 1,
        rationale: 'Resolved finding left stale in scope.json.',
        owner: 'veyrnox-web-backend-builder',
        reviewer: 'security-engineer',
        expiresAt: VALID_EXPIRY,
      },
    ]);
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: staleScope, now: FIXED_NOW });
    assert.equal(res.ok, false);
    assert.ok(res.report.failures.some((f) => f.code === 'stale-baseline-entry'));
  });

  // Schema-level rejections: >30d expiry, self-approval, glob path, duplicate, hard-fail rule, extra excerpt key
  const badEntries = [
    {
      platform: 'web',
      path: 'lib/a.js',
      rule: 'plaintext-b64-or-hex',
      blaVersion: '3.0.1',
      sha256: digest,
      count: 1,
      rationale: 'Expiry beyond 30-day review ceiling.',
      owner: 'builder',
      reviewer: 'sec-eng',
      expiresAt: TOO_FAR_EXPIRY,
    },
    {
      platform: 'web',
      path: 'lib/b.js',
      rule: 'plaintext-b64-or-hex',
      blaVersion: '3.0.1',
      sha256: digest,
      count: 1,
      rationale: 'Self-approved entry should be rejected.',
      owner: 'builder',
      reviewer: 'builder',
      expiresAt: VALID_EXPIRY,
    },
    {
      platform: 'web',
      path: 'lib/*.js',
      rule: 'plaintext-b64-or-hex',
      blaVersion: '3.0.1',
      sha256: digest,
      count: 1,
      rationale: 'Glob path should be rejected.',
      owner: 'builder',
      reviewer: 'sec-eng',
      expiresAt: VALID_EXPIRY,
    },
    {
      platform: 'web',
      path: 'lib/c.js',
      rule: 'plaintext-flag-literal',
      blaVersion: '3.0.1',
      sha256: digest,
      count: 1,
      rationale: 'Hard-fail rule must never be baselined.',
      owner: 'builder',
      reviewer: 'sec-eng',
      expiresAt: VALID_EXPIRY,
    },
    {
      platform: 'web',
      path: 'lib/d.js',
      rule: 'plaintext-b64-or-hex',
      blaVersion: '3.0.1',
      sha256: digest,
      count: 1,
      rationale: 'Contains forbidden literal field.',
      owner: 'builder',
      reviewer: 'sec-eng',
      expiresAt: VALID_EXPIRY,
      literal: 'nope',
    },
  ];
  const { errors } = validateScopeConfig(makeBaseScope(badEntries), '3.0.1', nowMs);
  const codes = new Set(errors.map((e) => e.code));
  assert.ok(codes.has('baseline-expiry-exceeds-window'));
  assert.ok(codes.has('baseline-self-approval'));
  assert.ok(codes.has('malformed-baseline-entry'));
  assert.ok(codes.has('disallowed-baseline-rule'));
});

test('negative control: added high-confidence hit inside licensedMusicCatalog.js and licensedTrackTemplates.js fails closed', () => {
  const cleanCatalog = [
    'export const TRACKS = [',
    `  { sha256: '${SYNTH_HEX_A}', url: 'https://example.invalid/track', title: '${SYNTH_HIGH_ENTROPY}' },`,
    '];',
  ].join('\n');
  const cleanTemplates = `export const DIR = { rock: '${SYNTH_HIGH_ENTROPY}' };\n`;

  const makeCatalogScope = (catalogSrc) =>
    makeBaseScope([
      {
        platform: 'web',
        path: 'lib/licensedMusicCatalog.js',
        rule: 'plaintext-b64-or-hex',
        blaVersion: '3.0.1',
        sha256: sha256(catalogSrc),
        count: 1,
        rationale: 'Public CC BY 4.0 catalog SHA-256 digest constant.',
        owner: 'veyrnox-web-backend-builder',
        reviewer: 'security-engineer',
        expiresAt: VALID_EXPIRY,
      },
    ]);

  // Clean pair passes with bla lint exitCode 2 reconciled
  withTempGitRepo(
    { 'lib/licensedMusicCatalog.js': cleanCatalog, 'lib/licensedTrackTemplates.js': cleanTemplates },
    (repoRoot) => {
      const okRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeCatalogScope(cleanCatalog), now: FIXED_NOW });
      assert.equal(okRes.ok, true);
      assert.equal(okRes.report.blaLint.exitCode, 2);
      assert.equal(okRes.report.blaLint.reconciledBlockingCount, 2);
      assert.equal(okRes.report.blaLint.unreconciledBlockers.length, 0);
    },
  );

  // Added high-confidence hit inside licensedMusicCatalog.js (even if sha256 were re-pinned!) MUST fail
  const poisonedCatalog = `${cleanCatalog}\nexport const leak = '${SYNTH_FLAG}';\n`;
  withTempGitRepo(
    { 'lib/licensedMusicCatalog.js': poisonedCatalog, 'lib/licensedTrackTemplates.js': cleanTemplates },
    (repoRoot) => {
      const badRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeCatalogScope(poisonedCatalog), now: FIXED_NOW });
      assert.equal(badRes.ok, false);
      assert.ok(badRes.report.failures.some((f) => f.rule === 'plaintext-flag-literal' && f.path === 'lib/licensedMusicCatalog.js'));
      assert.ok(badRes.report.failures.some((f) => f.code === 'unreconciled-bla-blocker' && f.path === 'lib/licensedMusicCatalog.js'));
    },
  );

  // Added high-confidence hit inside licensedTrackTemplates.js MUST fail
  const poisonedTemplates = `${cleanTemplates}\nexport const leak = '${SYNTH_PEM}';\n`;
  withTempGitRepo(
    { 'lib/licensedMusicCatalog.js': cleanCatalog, 'lib/licensedTrackTemplates.js': poisonedTemplates },
    (repoRoot) => {
      const badRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeCatalogScope(cleanCatalog), now: FIXED_NOW });
      assert.equal(badRes.ok, false);
      assert.ok(badRes.report.failures.some((f) => f.rule === 'plaintext-pem-header' && f.path === 'lib/licensedTrackTemplates.js'));
      assert.ok(badRes.report.failures.some((f) => f.code === 'unreconciled-bla-blocker' && f.path === 'lib/licensedTrackTemplates.js'));
    },
  );
});

test('negative control: mixed structural packaging refusal fails closed even when plaintext-secret blocker is baselined', () => {
  const cleanCatalog = `export const TRACKS = [{ sha256: '${SYNTH_HEX_A}' }];\n`;
  // Reversible plaintext seal.json triggers BLA's structural seal-commitment gate under --intensity bankrupt
  const badSealJson = JSON.stringify({
    version: 1,
    scheduleSalt: 123456,
    rounds: 16,
    revision: 'deadbeef01020304',
  });

  const scope = makeBaseScope([
    {
      platform: 'web',
      path: 'lib/licensedMusicCatalog.js',
      rule: 'plaintext-b64-or-hex',
      blaVersion: '3.0.1',
      sha256: sha256(cleanCatalog),
      count: 1,
      rationale: 'Public CC BY 4.0 catalog SHA-256 digest constant.',
      owner: 'veyrnox-web-backend-builder',
      reviewer: 'security-engineer',
      expiresAt: VALID_EXPIRY,
    },
  ]);

  withTempGitRepo(
    {
      'lib/licensedMusicCatalog.js': cleanCatalog,
      'app/seal.json': badSealJson,
    },
    (repoRoot) => {
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: scope, now: FIXED_NOW });
      assert.equal(res.ok, false);
      assert.equal(res.report.blaLint.exitCode, 2);
      assert.equal(res.report.blaLint.reconciledBlockingCount, 1);
      assert.ok(
        res.report.failures.some((f) => f.code === 'structural-packaging-refusal' && f.gate === 'seal-commitment' && f.path === 'app/seal.json'),
      );
    },
  );
});
