import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  CHECK_REPORT_SCHEMA,
  extractOversizedLiteralChunks,
  isExecutableAppEntry,
  lexJsSource,
  parseJsonc,
  runBlaCheck as checkWithPinnedBaseline,
  sanitizeReport,
  validateScopeConfig,
} from './check.mjs';

const CHECK_SCRIPT_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check.mjs');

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

// Legacy synthetic fixtures exercise matching and expiry independently of
// the live 74-record approval. Never supply this expectation for file reads.
function runBlaCheck(options) {
  if (!options.scopeConfig) return checkWithPinnedBaseline(options);
  const fixtureDigest = sha256(JSON.stringify(options.scopeConfig.reviewedFindings));
  return checkWithPinnedBaseline({ ...options, fixtureDigest });
}

function makeBaseScope(reviewedFindings = [], { mobileSharedPaths = [] } = {}) {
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
        roots: ['app', 'components', 'lib', 'packages', 'workers', 'public/audio-worklets', 'public/photo-studio/vendor'],
        rootFiles: ['middleware.js', 'worker.js', 'worker-entry.js', 'instrumentation.js'],
        followLocalImports: true,
        sharedPathsCheckedElsewhere: [],
      },
      mobile: {
        roots: ['apps/mobile/src'],
        rootFiles: [],
        followLocalImports: false,
        sharedPathsCheckedElsewhere: mobileSharedPaths,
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
        mobile: ['plaintext-b64-or-hex', 'per-lane-byte-compare-array'],
      },
      baselinePathRestrictions: {
        'web:independent-lane-and-reduce': [
          'lib/filmMasterTicket.js',
          'lib/adminEdgeRateLimit.js',
          'app/veyrnox/_lib/liveEdit/photoFormat.js',
        ],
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
      'app/veyrnox/_lib/util.js': 'export const util = 1;\n',
      'lib/shared.js': 'export function fmt(x) { return String(x); }\n',
      'apps/mobile/src/index.ts': 'export const ok = true;\n',
    },
    (repoRoot) => {
      const webRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(webRes.ok, true);
      assert.equal(webRes.exitCode, 0);
      assert.equal(webRes.report.schema, CHECK_REPORT_SCHEMA);
      assert.equal(webRes.report.status, 'pass');
      assert.equal(webRes.report.coverage.eligibleJsFiles, 4);
      assert.deepEqual(webRes.report.coverage.surfaces, { client: 1, server: 2, shared: 1 });
      assert.equal(webRes.report.coverage.checks.plaintextSecret.processed, 4);
      assert.equal(webRes.report.coverage.checks.laneIndependence.processed, 4);
      assert.deepEqual(webRes.report.coverage.sharedPathsCheckedElsewhere, []);
      assert.equal(existsSync(webRes.projectionDir), false, 'disposable projection must be deleted');

      const mobScope = makeBaseScope([], { mobileSharedPaths: ['app/veyrnox/_lib', 'lib'] });
      const mobRes = runBlaCheck({ target: 'mobile', repoRoot, scopeConfig: mobScope, now: FIXED_NOW });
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
      reviewer: 'Veyrnox Security Engineer',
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
        reviewer: 'Veyrnox Security Engineer',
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
        reviewer: 'Veyrnox Security Engineer',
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
      reviewer: 'Veyrnox Security Engineer',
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
      reviewer: 'Veyrnox Security Engineer',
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
      reviewer: 'Veyrnox Security Engineer',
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
      reviewer: 'Veyrnox Security Engineer',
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
        reviewer: 'Veyrnox Security Engineer',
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
      reviewer: 'Veyrnox Security Engineer',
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

test('PASS 2 CWE-754: rejects primitive JSON and incomplete/inconsistent scanner results on both exit 0 and exit 2', () => {
  const cleanFile = 'export const ok = 1;\n';
  const hexFile = `export const digest = '${SYNTH_HEX_A}';\n`;

  // 1. Primitive JSON values & arrays on BOTH exit 0 and exit 2 must fail closed
  withTempGitRepo({ 'app/clean.js': cleanFile }, (repoRoot) => {
    for (const primitivePayload of ['null', 'true', 'false', '0', '42', '"ok"', '[]']) {
      for (const exitCode of [0, 2]) {
        const fakeBin = makeFakeBlaBin(
          repoRoot,
          `process.stdout.write(${JSON.stringify(primitivePayload)}); process.exit(${exitCode});`,
        );
        const res = runBlaCheck({
          target: 'web',
          repoRoot,
          scopeConfig: makeBaseScope(),
          now: FIXED_NOW,
          blaBinPath: fakeBin,
        });
        assert.equal(res.ok, false, `payload ${primitivePayload} on exit ${exitCode} must fail`);
        assert.ok(
          res.report.failures.some((f) => f.code === 'invalid-bla-report-schema'),
          `payload ${primitivePayload} on exit ${exitCode} must emit invalid-bla-report-schema`,
        );
      }
    }

    // 2. Incomplete / invalid members in findings[] on exit 0
    for (const badFindings of [
      [null],
      [{ gate: 'plaintext-secret' }],
      [{ gate: 'unknown-gate', path: '/tmp/app/clean.js', relativePath: 'app/clean.js', shouldRefuseBankrupt: false, findingCount: 1 }],
      [{ gate: 'plaintext-secret', path: '/tmp/app/clean.js', relativePath: '../escape.js', shouldRefuseBankrupt: false, findingCount: 1 }],
    ]) {
      const fakeBin = makeFakeBlaBin(
        repoRoot,
        `console.log(JSON.stringify(${JSON.stringify({
          schema: 'bla-packaging-gates/v1',
          intensity: 'bankrupt',
          shouldRefuseBankrupt: false,
          blocking: [],
          findings: badFindings,
        })})); process.exit(0);`,
      );
      const res = runBlaCheck({
        target: 'web',
        repoRoot,
        scopeConfig: makeBaseScope(),
        now: FIXED_NOW,
        blaBinPath: fakeBin,
      });
      assert.equal(res.ok, false);
      assert.ok(res.report.failures.some((f) => f.code === 'invalid-bla-report-schema'));
    }

    // 3. Refusing finding omitted from blocking[] on exit 0
    const omittedOnZeroBin = makeFakeBlaBin(
      repoRoot,
      `console.log(JSON.stringify(${JSON.stringify({
        schema: 'bla-packaging-gates/v1',
        intensity: 'bankrupt',
        shouldRefuseBankrupt: false,
        blocking: [],
        findings: [
          {
            gate: 'plaintext-secret',
            path: '/tmp/app/clean.js',
            relativePath: 'app/clean.js',
            shouldRefuseBankrupt: true,
            findingCount: 1,
          },
        ],
      })})); process.exit(0);`,
    );
    const rOmitted0 = runBlaCheck({
      target: 'web',
      repoRoot,
      scopeConfig: makeBaseScope(),
      now: FIXED_NOW,
      blaBinPath: omittedOnZeroBin,
    });
    assert.equal(rOmitted0.ok, false);
    assert.ok(rOmitted0.report.failures.some((f) => f.code === 'inconsistent-bla-report'));
  });

  // 4. Exit 2 malformed blocking members & bidirectional correspondence failures
  const reviewedScope = makeBaseScope([
    {
      platform: 'web',
      path: 'lib/licensedMusicCatalog.js',
      rule: 'plaintext-b64-or-hex',
      blaVersion: '3.0.1',
      sha256: sha256(hexFile),
      count: 1,
      rationale: 'Reviewed synthetic digest constant for exit 2 tests.',
      owner: 'veyrnox-web-backend-builder',
      reviewer: 'Veyrnox Security Engineer',
      expiresAt: VALID_EXPIRY,
    },
  ]);

  withTempGitRepo({ 'lib/licensedMusicCatalog.js': hexFile }, (repoRoot) => {
    const validItem = {
      gate: 'plaintext-secret',
      path: '/tmp/lib/licensedMusicCatalog.js',
      relativePath: 'lib/licensedMusicCatalog.js',
      shouldRefuseBankrupt: true,
      findingCount: 1,
    };

    // 4a. Non-positive findingCount (0) in blocking on exit 2
    const zeroCountBin = makeFakeBlaBin(
      repoRoot,
      `console.log(JSON.stringify(${JSON.stringify({
        schema: 'bla-packaging-gates/v1',
        intensity: 'bankrupt',
        shouldRefuseBankrupt: true,
        blocking: [{ ...validItem, findingCount: 0 }],
        findings: [{ ...validItem, findingCount: 0 }],
      })})); process.exit(2);`,
    );
    const rZero = runBlaCheck({ target: 'web', repoRoot, scopeConfig: reviewedScope, now: FIXED_NOW, blaBinPath: zeroCountBin });
    assert.equal(rZero.ok, false);
    assert.ok(rZero.report.failures.some((f) => f.code === 'invalid-bla-report-schema'));

    // 4b. blocking item with shouldRefuseBankrupt=false on exit 2
    const nonRefuseBlockerBin = makeFakeBlaBin(
      repoRoot,
      `console.log(JSON.stringify(${JSON.stringify({
        schema: 'bla-packaging-gates/v1',
        intensity: 'bankrupt',
        shouldRefuseBankrupt: true,
        blocking: [{ ...validItem, shouldRefuseBankrupt: false }],
        findings: [{ ...validItem, shouldRefuseBankrupt: false }],
      })})); process.exit(2);`,
    );
    const rNonRefuse = runBlaCheck({ target: 'web', repoRoot, scopeConfig: reviewedScope, now: FIXED_NOW, blaBinPath: nonRefuseBlockerBin });
    assert.equal(rNonRefuse.ok, false);
    assert.ok(rNonRefuse.report.failures.some((f) => f.code === 'invalid-bla-report-schema'));

    // 4c. Backward correspondence: blocker present in blocking[] but missing from findings[]
    const missingFromFindingsBin = makeFakeBlaBin(
      repoRoot,
      `console.log(JSON.stringify(${JSON.stringify({
        schema: 'bla-packaging-gates/v1',
        intensity: 'bankrupt',
        shouldRefuseBankrupt: true,
        blocking: [validItem],
        findings: [],
      })})); process.exit(2);`,
    );
    const rMissingFinding = runBlaCheck({
      target: 'web',
      repoRoot,
      scopeConfig: reviewedScope,
      now: FIXED_NOW,
      blaBinPath: missingFromFindingsBin,
    });
    assert.equal(rMissingFinding.ok, false);
    assert.ok(rMissingFinding.report.failures.some((f) => f.code === 'inconsistent-bla-report'));

    // 4d. Count disagreement between blocking[] and findings[] on exit 2
    const countDisagreeBin = makeFakeBlaBin(
      repoRoot,
      `console.log(JSON.stringify(${JSON.stringify({
        schema: 'bla-packaging-gates/v1',
        intensity: 'bankrupt',
        shouldRefuseBankrupt: true,
        blocking: [validItem],
        findings: [{ ...validItem, findingCount: 2 }],
      })})); process.exit(2);`,
    );
    const rCountDisagree = runBlaCheck({
      target: 'web',
      repoRoot,
      scopeConfig: reviewedScope,
      now: FIXED_NOW,
      blaBinPath: countDisagreeBin,
    });
    assert.equal(rCountDisagree.ok, false);
    assert.ok(rCountDisagree.report.failures.some((f) => f.code === 'inconsistent-bla-report'));
  });
});

test('PASS 2 CWE-345: rejects pending and placeholder reviewers in blocking mode while accepting named independent reviewer', () => {
  const nowMs = Date.parse(FIXED_NOW);
  const content = `export const digest = '${SYNTH_HEX_A}';\n`;
  const digest = sha256(content);

  // Live run fails closed when reviewer is pending-security-engineer
  withTempGitRepo({ 'lib/digests.js': content }, (repoRoot) => {
    const pendingScope = makeBaseScope([
      {
        platform: 'web',
        path: 'lib/digests.js',
        rule: 'plaintext-b64-or-hex',
        blaVersion: '3.0.1',
        sha256: digest,
        count: 1,
        rationale: 'Reviewed synthetic public content digest constant.',
        owner: 'veyrnox-web-backend-builder',
        reviewer: 'pending-security-engineer',
        expiresAt: VALID_EXPIRY,
      },
    ]);
    const badRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: pendingScope, now: FIXED_NOW });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.report.failures.some((f) => f.code === 'placeholder-baseline-reviewer' && f.path === 'lib/digests.js'));

    // Independent named reviewer passes
    const approvedScope = makeBaseScope([
      {
        platform: 'web',
        path: 'lib/digests.js',
        rule: 'plaintext-b64-or-hex',
        blaVersion: '3.0.1',
        sha256: digest,
        count: 1,
        rationale: 'Reviewed synthetic public content digest constant.',
        owner: 'veyrnox-web-backend-builder',
        reviewer: 'Veyrnox Security Engineer',
        expiresAt: VALID_EXPIRY,
      },
    ]);
    const okRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: approvedScope, now: FIXED_NOW });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.report.reviewedBaseline.matchedEntries, 1);
  });

  // Additional placeholder variants rejected by validateScopeConfig
  for (const placeholder of ['pending', 'pending_review', 'TBD', 'todo', 'unreviewed', 'placeholder', 'security-review-pending', 'auto', 'bot']) {
    const { errors } = validateScopeConfig(
      makeBaseScope([
        {
          platform: 'web',
          path: 'lib/digests.js',
          rule: 'plaintext-b64-or-hex',
          blaVersion: '3.0.1',
          sha256: digest,
          count: 1,
          rationale: 'Placeholder reviewer negative control.',
          owner: 'builder',
          reviewer: placeholder,
          expiresAt: VALID_EXPIRY,
        },
      ]),
      '3.0.1',
      nowMs,
    );
    assert.ok(
      errors.some((e) => e.code === 'placeholder-baseline-reviewer'),
      `placeholder reviewer "${placeholder}" must be rejected`,
    );
  }
});

test('PASS 2 CWE-20: resolves jsconfig.json local aliases (@/*, exact aliases, baseUrl) before exclusion and containment checks', () => {
  const jsconfigWithComments = `{
  // JSONC comment should not mangle "@/*"
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./*"],
      "custom-extra": ["./extra-shared/entry.js"],
    }
  }
}
`;
  const parsedCfg = parseJsonc(jsconfigWithComments);
  assert.deepEqual(parsedCfg.compilerOptions.paths['@/*'], ['./*']);

  // Negative control 1: shipped file imports excluded test file via @/tests/...
  withTempGitRepo(
    {
      'jsconfig.json': jsconfigWithComments,
      'app/page.js': "import { helper } from '@/tests/helper';\nexport default function Page() { return helper(); }\n",
      'tests/helper.js': `export function helper() { return '${SYNTH_FLAG}'; }\n`,
    },
    (repoRoot) => {
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(res.ok, false);
      assert.ok(res.report.failures.some((f) => f.code === 'excluded-test-imported' && f.path === 'app/page.js'));
    },
  );

  // Negative control 2: shipped file imports excluded test file via baseUrl bare path
  withTempGitRepo(
    {
      'jsconfig.json': jsconfigWithComments,
      'app/page.js': "import { helper } from 'tests/helper';\nexport default function Page() { return helper(); }\n",
      'tests/helper.js': 'export function helper() { return 1; }\n',
    },
    (repoRoot) => {
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(res.ok, false);
      assert.ok(res.report.failures.some((f) => f.code === 'excluded-test-imported' && f.path === 'app/page.js'));
    },
  );

  // Negative control 3: aliased path attempting repository escape fails closed
  withTempGitRepo(
    {
      'jsconfig.json': jsconfigWithComments,
      'app/page.js': "import x from '@/../../etc/passwd';\nexport const v = x;\n",
    },
    (repoRoot) => {
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(res.ok, false);
      assert.ok(res.report.failures.some((f) => f.code === 'escaping-import' && f.path === 'app/page.js'));
    },
  );

  // Positive control: aliased local modules outside web roots are discovered, classified, and scanned
  withTempGitRepo(
    {
      'jsconfig.json': jsconfigWithComments,
      'app/page.js': "'use client';\nimport { a } from '@/lib/shared';\nimport { b } from 'custom-extra';\nexport default () => a + b;\n",
      'app/api/ping/route.js': "import { a } from '@/lib/shared';\nexport function GET() { return a; }\n",
      'lib/shared.js': 'export const a = 1;\n',
      'extra-shared/entry.js': 'export const b = 2;\n',
    },
    (repoRoot) => {
      const okRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(okRes.ok, true);
      assert.equal(okRes.report.coverage.eligibleJsFiles, 4);
      assert.deepEqual(okRes.report.coverage.surfaces, { client: 2, server: 1, shared: 1 });
    },
  );

  // Negative control 4: secret in aliased local module outside web roots is caught
  withTempGitRepo(
    {
      'jsconfig.json': jsconfigWithComments,
      'app/page.js': "import { b } from 'custom-extra';\nexport default () => b;\n",
      'extra-shared/entry.js': `export const b = '${SYNTH_FLAG}';\n`,
    },
    (repoRoot) => {
      const badRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(badRes.ok, false);
      assert.ok(
        badRes.report.failures.some((f) => f.code === 'hard-fail-rule' && f.rule === 'plaintext-flag-literal' && f.path === 'extra-shared/entry.js'),
      );
    },
  );
});

test('PASS 2 CWE-532: complete failure redaction strips canaries from malformed scope, hostile tool output, and thrown errors', () => {
  const CANARY_SCOPE_JSON = 'INERT_CANARY_SCOPE_JSON_7193';
  const CANARY_SCOPE_FIELD = 'INERT_CANARY_SCOPE_FIELD_8241';
  const CANARY_TOOL_SCHEMA = 'INERT_CANARY_TOOL_SCHEMA_3391';
  const CANARY_TOOL_GATE = 'INERT_CANARY_TOOL_GATE_4412';
  const CANARY_TOOL_PATH = 'INERT_CANARY_TOOL_PATH_5589';
  const CANARY_TOOL_REASON = 'INERT_CANARY_TOOL_REASON_6674';
  const CANARY_THROWN_ARG = 'INERT_CANARY_THROWN_ARG_9920';
  const CANARY_OVERSIZED = 'INERT_CANARY_OVERSIZED_8831';

  withTempGitRepo({ 'app/clean.js': 'export const ok = 1;\n' }, (repoRoot) => {
    // 1. Malformed scope.json with canary inside broken JSON syntax
    const badScopePath = path.join(repoRoot, 'bad-scope.json');
    writeFileSync(badScopePath, `{ "schema": "${CANARY_SCOPE_JSON}", broken_token }`, 'utf8');
    const rBadScopeJson = runBlaCheck({ target: 'web', repoRoot, scopePath: badScopePath, now: FIXED_NOW });
    assert.equal(rBadScopeJson.ok, false);
    assert.ok(rBadScopeJson.report.failures.some((f) => f.code === 'invalid-scope-json'));
    assert.equal(JSON.stringify(rBadScopeJson.report).includes(CANARY_SCOPE_JSON), false);

    // 2. Malformed scope entries with canaries in blaVersion, path, rule, expiresAt, extra key & value
    const poisonedScope = makeBaseScope([
      {
        platform: 'web',
        path: `lib/${CANARY_SCOPE_FIELD}.js`,
        rule: CANARY_SCOPE_FIELD,
        blaVersion: CANARY_SCOPE_FIELD,
        sha256: 'not-a-sha',
        count: 1,
        rationale: CANARY_SCOPE_FIELD,
        owner: 'builder',
        reviewer: CANARY_SCOPE_FIELD,
        expiresAt: CANARY_SCOPE_FIELD,
        [CANARY_SCOPE_FIELD]: CANARY_SCOPE_FIELD,
      },
    ]);
    poisonedScope.blaVersion = CANARY_SCOPE_FIELD;
    const rBadScope = runBlaCheck({ target: 'web', repoRoot, scopeConfig: poisonedScope, now: FIXED_NOW });
    assert.equal(rBadScope.ok, false);
    assert.equal(JSON.stringify(rBadScope.report).includes(CANARY_SCOPE_FIELD), false);

    // 3. Hostile tool response with canaries in schema, intensity, gate, relativePath, reason, refuseMessage
    const hostileBin1 = makeFakeBlaBin(
      repoRoot,
      `console.log(JSON.stringify(${JSON.stringify({
        schema: CANARY_TOOL_SCHEMA,
        intensity: CANARY_TOOL_GATE,
        shouldRefuseBankrupt: true,
        blocking: [
          {
            gate: CANARY_TOOL_GATE,
            path: `/tmp/${CANARY_TOOL_PATH}`,
            relativePath: CANARY_TOOL_PATH,
            shouldRefuseBankrupt: true,
            findingCount: 1,
            reason: CANARY_TOOL_REASON,
            refuseMessage: CANARY_TOOL_REASON,
          },
        ],
        findings: [],
      })})); process.exit(2);`,
    );
    const rHostile1 = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW, blaBinPath: hostileBin1 });
    assert.equal(rHostile1.ok, false);
    const serialized1 = JSON.stringify(rHostile1.report);
    for (const c of [CANARY_TOOL_SCHEMA, CANARY_TOOL_GATE, CANARY_TOOL_PATH, CANARY_TOOL_REASON]) {
      assert.equal(serialized1.includes(c), false, `hostile tool report leaked canary ${c}`);
    }

    // 4. Valid schema but untrusted/non-inventory relativePath in structural blocker must not leak path canary
    const hostileBin2 = makeFakeBlaBin(
      repoRoot,
      `console.log(JSON.stringify(${JSON.stringify({
        schema: 'bla-packaging-gates/v1',
        intensity: 'bankrupt',
        shouldRefuseBankrupt: true,
        blocking: [
          {
            gate: 'seal-commitment',
            path: `/tmp/${CANARY_TOOL_PATH}`,
            relativePath: `app/${CANARY_TOOL_PATH}.json`,
            shouldRefuseBankrupt: true,
            findingCount: 1,
            reason: CANARY_TOOL_REASON,
          },
        ],
        findings: [
          {
            gate: 'seal-commitment',
            path: `/tmp/${CANARY_TOOL_PATH}`,
            relativePath: `app/${CANARY_TOOL_PATH}.json`,
            shouldRefuseBankrupt: true,
            findingCount: 1,
            reason: CANARY_TOOL_REASON,
          },
        ],
      })})); process.exit(2);`,
    );
    const rHostile2 = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW, blaBinPath: hostileBin2 });
    assert.equal(rHostile2.ok, false);
    const serialized2 = JSON.stringify(rHostile2.report);
    assert.equal(serialized2.includes(CANARY_TOOL_PATH), false);
    assert.equal(serialized2.includes(CANARY_TOOL_REASON), false);
  });

  // 5. Direct sanitizeReport allowlist check strips arbitrary values even on retained keys
  const sanitized = sanitizeReport(
    {
      schema: CANARY_TOOL_SCHEMA,
      status: 'fail',
      platform: CANARY_THROWN_ARG,
      blaLint: {
        schema: CANARY_TOOL_SCHEMA,
        intensity: CANARY_TOOL_GATE,
        exitCode: 2,
        shouldRefuseBankrupt: true,
        rawBlockingCount: 1,
        reconciledBlockingCount: 0,
        unreconciledBlockers: [{ gate: CANARY_TOOL_GATE, path: CANARY_TOOL_PATH, findingCount: 1, reason: CANARY_TOOL_REASON }],
      },
      failures: [
        {
          code: CANARY_TOOL_GATE,
          gate: CANARY_TOOL_GATE,
          rule: CANARY_TOOL_GATE,
          path: CANARY_TOOL_PATH,
          severity: 'error',
          reason: CANARY_TOOL_REASON,
        },
      ],
    },
    { allowedPaths: new Set(['app/clean.js']) },
  );
  const sanitizedStr = JSON.stringify(sanitized);
  for (const c of [CANARY_TOOL_SCHEMA, CANARY_TOOL_GATE, CANARY_TOOL_PATH, CANARY_TOOL_REASON, CANARY_THROWN_ARG]) {
    assert.equal(sanitizedStr.includes(c), false, `sanitizeReport leaked canary ${c}`);
  }

  // 6. CLI catch block redacts thrown errors and untrusted argv target
  const cliRun = spawnSync(process.execPath, [CHECK_SCRIPT_PATH, CANARY_THROWN_ARG], { encoding: 'utf8' });
  assert.equal(cliRun.status, 1);
  assert.equal(cliRun.stdout.includes(CANARY_THROWN_ARG), false);
  assert.equal(cliRun.stderr.includes(CANARY_THROWN_ARG), false);
  const cliReport = JSON.parse(cliRun.stdout);
  assert.equal(cliReport.failures[0].code, 'runner-error');
  assert.equal(cliReport.failures[0].reason, 'runner failed closed');

  // 7. Oversized >800k file throwing lexer error does not leak internal message or source canary
  const padLine = 'export const x = "ok";\n';
  const brokenBig = `${padLine.repeat(37_000)}\nexport const bad = "${CANARY_OVERSIZED}\n`;
  withTempGitRepo({ 'lib/brokenBig.js': brokenBig }, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, false);
    assert.ok(res.report.failures.some((f) => f.code === 'unhandled-oversized-input' && f.path === 'lib/brokenBig.js'));
    const out = JSON.stringify(res.report);
    assert.equal(out.includes(CANARY_OVERSIZED), false);
    assert.equal(out.includes('unclosed-string-literal@'), false);
  });
});

test('PASS 2 hardening: oversized plaintext deduplication uses full-literal identity beyond 200-char display truncation', () => {
  const sharedPrefix = 'a1b2c3d4e5'.repeat(21); // 210 hex chars (> BLA 200-char display truncation)
  const longHexA = `${sharedPrefix}${'1111222233334444'.repeat(2)}`; // 242 hex chars
  const longHexB = `${sharedPrefix}${'9999888877776666'.repeat(2)}`; // 242 hex chars, same first 210 chars!
  const padLine = 'export const pad = "ok";\n';
  // Put longHexA early, pad past 800k so chunks split, then put longHexB AND an exact duplicate of longHexA
  const oversizedSrc = [
    `export const first = '${longHexA}';`,
    padLine.repeat(35_000),
    `export const second = '${longHexB}';`,
    `export const duplicateOfFirst = '${longHexA}';`,
  ].join('\n');
  assert.ok(oversizedSrc.length > 800_000);

  withTempGitRepo({ 'lib/longLiterals.js': oversizedSrc }, (repoRoot) => {
    const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(res.ok, false);
    const finding = res.report.failures.find((f) => f.rule === 'plaintext-b64-or-hex' && f.path === 'lib/longLiterals.js');
    assert.ok(finding, 'expected plaintext-b64-or-hex finding on lib/longLiterals.js');
    assert.equal(finding.actualCount, 2, 'must count 2 distinct >200-char literals sharing a prefix and deduplicate the exact repeat');
  });
});

test('PASS 3 CWE-345: rejects every case-insensitive pending* prefix and enforces explicit independent reviewer allowlist', () => {
  const content = `export const digest = '${SYNTH_HEX_A}';\n`;
  const digest = sha256(content);

  withTempGitRepo({ 'lib/digests.js': content }, (repoRoot) => {
    // 1. Live negative controls: pendingReview, PENDING123, and padded pending prefix must all fail closed (exit 1)
    for (const pendingReviewer of ['pendingReview', 'PENDING123', '  PendingSignoff  ', 'pending-security-engineer']) {
      const scope = makeBaseScope([
        {
          platform: 'web',
          path: 'lib/digests.js',
          rule: 'plaintext-b64-or-hex',
          blaVersion: '3.0.1',
          sha256: digest,
          count: 1,
          rationale: 'Pending prefix reviewer negative control.',
          owner: 'veyrnox-web-backend-builder',
          reviewer: pendingReviewer,
          expiresAt: VALID_EXPIRY,
        },
      ]);
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: scope, now: FIXED_NOW });
      assert.equal(res.ok, false, `pending reviewer "${pendingReviewer}" must fail closed`);
      assert.equal(res.exitCode, 1, `pending reviewer "${pendingReviewer}" must return exit 1`);
      assert.ok(
        res.report.failures.some((f) => f.code === 'placeholder-baseline-reviewer' && f.path === 'lib/digests.js'),
        `pending reviewer "${pendingReviewer}" must report placeholder-baseline-reviewer`,
      );
    }

    // 2. Live negative controls: unapproved arbitrary reviewers fail closed (exit 1)
    for (const arbitraryReviewer of ['External Reviewer', 'security-engineer', 'Alice Example', 'veyrnox security engineer']) {
      const scope = makeBaseScope([
        {
          platform: 'web',
          path: 'lib/digests.js',
          rule: 'plaintext-b64-or-hex',
          blaVersion: '3.0.1',
          sha256: digest,
          count: 1,
          rationale: 'Unapproved reviewer negative control.',
          owner: 'veyrnox-web-backend-builder',
          reviewer: arbitraryReviewer,
          expiresAt: VALID_EXPIRY,
        },
      ]);
      const res = runBlaCheck({ target: 'web', repoRoot, scopeConfig: scope, now: FIXED_NOW });
      assert.equal(res.ok, false, `unapproved reviewer "${arbitraryReviewer}" must fail closed`);
      assert.equal(res.exitCode, 1, `unapproved reviewer "${arbitraryReviewer}" must return exit 1`);
      assert.ok(
        res.report.failures.some((f) => f.code === 'unapproved-baseline-reviewer' && f.path === 'lib/digests.js'),
        `unapproved reviewer "${arbitraryReviewer}" must report unapproved-baseline-reviewer`,
      );
    }

    // 3. Approved allowlist reviewer cannot self-approve when matching owner
    const selfApprovedScope = makeBaseScope([
      {
        platform: 'web',
        path: 'lib/digests.js',
        rule: 'plaintext-b64-or-hex',
        blaVersion: '3.0.1',
        sha256: digest,
        count: 1,
        rationale: 'Self-approval by allowlisted identity must fail closed.',
        owner: 'Veyrnox Security Engineer',
        reviewer: 'Veyrnox Security Engineer',
        expiresAt: VALID_EXPIRY,
      },
    ]);
    const selfRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: selfApprovedScope, now: FIXED_NOW });
    assert.equal(selfRes.ok, false);
    assert.equal(selfRes.exitCode, 1);
    assert.ok(selfRes.report.failures.some((f) => f.code === 'baseline-self-approval' && f.path === 'lib/digests.js'));

    // 4. All four explicit independent reviewer identities pass when distinct from owner
    for (const approvedReviewer of [
      'Veyrnox Security Engineer',
      'Veyrnox Security Architect',
      'Veyrnox QA Engineer',
      'Veyrnox Verifier',
    ]) {
      const okScope = makeBaseScope([
        {
          platform: 'web',
          path: 'lib/digests.js',
          rule: 'plaintext-b64-or-hex',
          blaVersion: '3.0.1',
          sha256: digest,
          count: 1,
          rationale: 'Approved independent reviewer positive control.',
          owner: 'veyrnox-web-backend-builder',
          reviewer: approvedReviewer,
          expiresAt: VALID_EXPIRY,
        },
      ]);
      const okRes = runBlaCheck({ target: 'web', repoRoot, scopeConfig: okScope, now: FIXED_NOW });
      assert.equal(okRes.ok, true, `approved reviewer "${approvedReviewer}" should pass`);
      assert.equal(okRes.exitCode, 0);
      assert.equal(okRes.report.reviewedBaseline.matchedEntries, 1);
    }
  });
});

test('PASS 3 CWE-532: constrains sharedPathsCheckedElsewhere to empty on web and approved tracked prefixes on mobile across exit 0 and exit 1', () => {
  const CANARY_WEB_SHARED = 'untracked/CANARY_SHARED_WEB_4019';
  const CANARY_MOBILE_SHARED = 'untracked/CANARY_SHARED_MOBILE_5028';
  const CANARY_SANITIZE_EXIT0 = 'untracked/CANARY_SANITIZE_PASS_6037';
  const CANARY_SANITIZE_EXIT1 = 'untracked/CANARY_SANITIZE_FAIL_7046';

  withTempGitRepo(
    {
      'app/clean.js': 'export const ok = 1;\n',
      'app/veyrnox/_lib/util.js': 'export const u = 1;\n',
      'lib/shared.js': 'export const s = 1;\n',
      'apps/mobile/src/index.ts': 'export const mobile = true;\n',
    },
    (repoRoot) => {
      // 1. Web scope with untracked canary in sharedPathsCheckedElsewhere fails closed (exit 1) and never leaks canary
      const poisonedWebScope = makeBaseScope();
      poisonedWebScope.targets.web.sharedPathsCheckedElsewhere = [CANARY_WEB_SHARED];
      const rWebCanary = runBlaCheck({ target: 'web', repoRoot, scopeConfig: poisonedWebScope, now: FIXED_NOW });
      assert.equal(rWebCanary.ok, false);
      assert.equal(rWebCanary.exitCode, 1);
      assert.ok(rWebCanary.report.failures.some((f) => f.code === 'invalid-scope'));
      assert.deepEqual(rWebCanary.report.coverage.sharedPathsCheckedElsewhere, []);
      assert.equal(JSON.stringify(rWebCanary.report).includes(CANARY_WEB_SHARED), false);

      // 2. Even a real tracked directory in web sharedPathsCheckedElsewhere fails closed (web must be empty)
      const nonEmptyWebScope = makeBaseScope();
      nonEmptyWebScope.targets.web.sharedPathsCheckedElsewhere = ['lib'];
      const rWebNonEmpty = runBlaCheck({ target: 'web', repoRoot, scopeConfig: nonEmptyWebScope, now: FIXED_NOW });
      assert.equal(rWebNonEmpty.ok, false);
      assert.equal(rWebNonEmpty.exitCode, 1);
      assert.ok(rWebNonEmpty.report.failures.some((f) => f.code === 'invalid-scope'));
      assert.deepEqual(rWebNonEmpty.report.coverage.sharedPathsCheckedElsewhere, []);

      // 3. Mobile scope with untracked canary in sharedPathsCheckedElsewhere fails closed (exit 1) and never leaks canary
      const poisonedMobileScope = makeBaseScope();
      poisonedMobileScope.targets.mobile.sharedPathsCheckedElsewhere = ['lib', CANARY_MOBILE_SHARED];
      const rMobCanary = runBlaCheck({ target: 'mobile', repoRoot, scopeConfig: poisonedMobileScope, now: FIXED_NOW });
      assert.equal(rMobCanary.ok, false);
      assert.equal(rMobCanary.exitCode, 1);
      assert.ok(rMobCanary.report.failures.some((f) => f.code === 'invalid-scope'));
      assert.equal(JSON.stringify(rMobCanary.report).includes(CANARY_MOBILE_SHARED), false);

      // 4. Clean exit 0 runs emit [] on web and approved tracked prefixes on mobile, never leaking any canary
      const rWebPass = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(rWebPass.ok, true);
      assert.equal(rWebPass.exitCode, 0);
      assert.deepEqual(rWebPass.report.coverage.sharedPathsCheckedElsewhere, []);
      assert.equal(JSON.stringify(rWebPass.report).includes(CANARY_WEB_SHARED), false);

      const rMobPass = runBlaCheck({
        target: 'mobile',
        repoRoot,
        scopeConfig: makeBaseScope([], { mobileSharedPaths: ['app/veyrnox/_lib', 'lib'] }),
        now: FIXED_NOW,
      });
      assert.equal(rMobPass.ok, true);
      assert.equal(rMobPass.exitCode, 0);
      assert.deepEqual(rMobPass.report.coverage.sharedPathsCheckedElsewhere, ['app/veyrnox/_lib', 'lib']);
      assert.equal(JSON.stringify(rMobPass.report).includes(CANARY_MOBILE_SHARED), false);
    },
  );

  // 5. Mobile scope referencing an approved prefix that has NO tracked files in repo fails closed (exit 1)
  withTempGitRepo(
    {
      'lib/shared.js': 'export const s = 1;\n',
      'apps/mobile/src/index.ts': 'export const mobile = true;\n',
    },
    (repoRoot) => {
      const rMissingDir = runBlaCheck({
        target: 'mobile',
        repoRoot,
        scopeConfig: makeBaseScope([], { mobileSharedPaths: ['app/veyrnox/_lib', 'lib'] }),
        now: FIXED_NOW,
      });
      assert.equal(rMissingDir.ok, false);
      assert.equal(rMissingDir.exitCode, 1);
      assert.ok(rMissingDir.report.failures.some((f) => f.code === 'invalid-scope'));
      assert.deepEqual(rMissingDir.report.coverage.sharedPathsCheckedElsewhere, ['lib']);
    },
  );

  // 6. Direct sanitizeReport defense-in-depth strips untracked canaries on BOTH pass (exit 0) and fail (exit 1) reports
  const allowedSet = new Set(['app/clean.js', 'lib/shared.js', 'apps/mobile/src/index.ts']);
  for (const [status, canary] of [
    ['pass', CANARY_SANITIZE_EXIT0],
    ['fail', CANARY_SANITIZE_EXIT1],
  ]) {
    const webSan = sanitizeReport(
      {
        status,
        platform: 'web',
        coverage: { sharedPathsCheckedElsewhere: [canary, 'lib', 'app/veyrnox/_lib'] },
        failures: [],
      },
      { allowedPaths: allowedSet },
    );
    assert.deepEqual(webSan.coverage.sharedPathsCheckedElsewhere, []);
    assert.equal(JSON.stringify(webSan).includes(canary), false, `web sanitizeReport (${status}) leaked canary`);

    const mobSan = sanitizeReport(
      {
        status,
        platform: 'mobile',
        coverage: { sharedPathsCheckedElsewhere: ['lib', canary, 'app/veyrnox/_lib'] },
        failures: [],
      },
      { allowedPaths: allowedSet },
    );
    // 'lib' is approved + tracked; canary is unapproved; 'app/veyrnox/_lib' is approved but untracked in allowedSet
    assert.deepEqual(mobSan.coverage.sharedPathsCheckedElsewhere, ['lib']);
    assert.equal(JSON.stringify(mobSan).includes(canary), false, `mobile sanitizeReport (${status}) leaked canary`);
  }
});

test('PASS 4 CWE-20: standalone validateScopeConfig rejects approved mobile sharedPathsCheckedElsewhere absent from trackedMap', () => {
  const nowMs = Date.parse(FIXED_NOW);
  const scopeWithAppLibOnly = makeBaseScope([], { mobileSharedPaths: ['app/veyrnox/_lib'] });

  // Negative control: trackedMap has only lib/mfaRecovery.js (no app/veyrnox/_lib/*) -> MUST reject with invalid-scope
  const partialTrackedMap = new Map([['lib/mfaRecovery.js', { mode: '100644', relPath: 'lib/mfaRecovery.js' }]]);
  const missingRes = validateScopeConfig(scopeWithAppLibOnly, '3.0.1', nowMs, partialTrackedMap);
  assert.ok(
    missingRes.errors.some(
      (e) =>
        e.code === 'invalid-scope' &&
        e.reason === 'sharedPathsCheckedElsewhere contains an unapproved or untracked directory prefix',
    ),
    'validateScopeConfig must reject approved mobile prefix absent from trackedMap',
  );

  // Also works when trackedMap is passed as a Set
  const missingSetRes = validateScopeConfig(scopeWithAppLibOnly, '3.0.1', nowMs, new Set(['lib/mfaRecovery.js']));
  assert.ok(missingSetRes.errors.some((e) => e.code === 'invalid-scope'));

  // Positive control: trackedMap contains a child under app/veyrnox/_lib/ -> zero errors
  const completeTrackedMap = new Map([
    ['lib/mfaRecovery.js', { mode: '100644', relPath: 'lib/mfaRecovery.js' }],
    ['app/veyrnox/_lib/account.js', { mode: '100644', relPath: 'app/veyrnox/_lib/account.js' }],
  ]);
  const okRes = validateScopeConfig(scopeWithAppLibOnly, '3.0.1', nowMs, completeTrackedMap);
  assert.deepEqual(okRes.errors, []);
});

test('scope cannot downgrade a mandatory finding and can still add a blocker', () => {
  const scope = makeBaseScope();
  scope.policy.hardFailRules = { plaintext: ['plaintext-b64-or-hex'] };
  for (const platform of ['web', 'mobile']) {
    scope.policy.baselineEligibleRules[platform] = scope.policy.baselineEligibleRules[platform]
      .filter((rule) => rule !== 'plaintext-b64-or-hex');
  }
  withTempGitRepo({
    'app/flag.js': `export const sentinel = '${SYNTH_FLAG}';\n`,
    'lib/digest.js': `export const digest = '${SYNTH_HEX_A}';\n`,
  }, (repoRoot) => {
    const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: scope, now: FIXED_NOW });
    assert.equal(result.ok, false);
    for (const rule of ['plaintext-flag-literal', 'plaintext-b64-or-hex']) {
      assert.ok(result.report.failures.some((f) => f.code === 'hard-fail-rule' && f.rule === rule), rule);
    }
  });
});

test('none of the seven mandatory blockers can become baseline exceptions', () => {
  const rules = Object.values(makeBaseScope().policy.hardFailRules).flat();
  assert.equal(rules.length, 7);
  const scope = makeBaseScope(rules.map((rule) => ({
    platform: 'web', path: 'lib/example.js', rule, blaVersion: '3.0.1',
    sha256: sha256('example'), count: 1, rationale: 'Synthetic attempted policy downgrade.',
    owner: 'veyrnox-web-backend-builder', reviewer: 'Veyrnox Security Engineer', expiresAt: VALID_EXPIRY,
  })));
  delete scope.policy.hardFailRules;
  scope.policy.baselineEligibleRules.web = rules;
  const { errors } = validateScopeConfig(scope, '3.0.1', Date.parse(FIXED_NOW));
  for (const rule of rules) {
    assert.ok(errors.some((e) => e.code === 'disallowed-baseline-rule' && e.rule === rule), rule);
  }
});

test('PASS 6 rejects reduced shipping coverage before scanning independent entries', () => {
  withTempGitRepo({
    'app/page.js': 'export const page = true;',
    'lib/independent.js': 'export const independent = true;',
    'middleware.js': 'export const middleware = true;',
  }, (repoRoot) => {
    const run = (scopeConfig) => runBlaCheck({ target: 'web', repoRoot, scopeConfig, now: FIXED_NOW });
    const control = run(makeBaseScope());
    assert.equal(control.ok, true);
    assert.equal(control.report.coverage.eligibleJsFiles, 3);

    function rejects(label, change) {
      const scope = makeBaseScope();
      change(scope.targets.web, scope.excludes);
      const result = run(scope);
      assert.equal(result.exitCode, 1, label);
      assert.equal(result.projectionDir, null, label);
      assert.equal(result.report.coverage, undefined, label);
      assert.ok(result.report.failures.some((f) =>
        f.gate === 'scope-policy' && f.code === 'unsafe-scan-coverage'), label);
    }

    for (const key of ['roots', 'rootFiles']) {
      for (const entry of makeBaseScope().targets.web[key]) {
        rejects(entry, (web) => { web[key] = web[key].filter((item) => item !== entry); });
      }
    }
    rejects('root segment', (_, excludes) => excludes.pathSegments.push('lib'));
    rejects('root file', (_, excludes) => excludes.fileGlobs.push('middleware.js'));
    rejects('all JS', (_, excludes) => excludes.fileGlobs.push('*.js'));
    rejects('disabled traversal', (web) => { web.followLocalImports = false; });
    rejects('omitted traversal', (web) => { delete web.followLocalImports; });
  });
});

test('PASS 6 permits expanding coverage with additional roots and fewer exclusions', () => {
  withTempGitRepo({
    'app/page.js': 'export const page = true;',
    'app/example.spec.js': 'export const example = true;',
    'extra/module.js': 'export const extra = true;',
  }, (repoRoot) => {
    const scope = makeBaseScope();
    scope.targets.web.roots.push('extra');
    scope.excludes.fileGlobs = scope.excludes.fileGlobs.filter((glob) => glob !== '*.spec.*');
    const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: scope, now: FIXED_NOW });
    assert.equal(result.ok, true);
    assert.equal(result.report.coverage.eligibleJsFiles, 3);
  });
});

test('PASS 7 rejects advisory reclassification and every pair of overlapping rule classes before inventory', () => {
  const samples = {
    'plaintext-b64-or-hex': `export const digest = '${SYNTH_HEX_A}';`,
    'per-lane-byte-compare-array': 'export const key = [1, 2, 3, 4];',
    'independent-lane-and-reduce': 'export const check = lanes => lanes.every(Boolean);',
  };
  assert.deepEqual(makeBaseScope().policy.baselineEligibleRules.web, Object.keys(samples));
  withTempGitRepo({
    'app/sample.js': Object.values(samples).join('\n'),
    'app/split.js': "const parts = key.split('-'); export const ok = parts[0] === 'A' && parts[1] === 'B';",
  }, (repoRoot) => {
    const run = (scopeConfig) => runBlaCheck({ target: 'web', repoRoot, scopeConfig, now: FIXED_NOW });
    const control = run(makeBaseScope());
    function rejects(change, reason) {
      const scope = makeBaseScope();
      change(scope.policy);
      const result = run(scope);
      assert.equal(result.exitCode, 1);
      assert.equal(result.projectionDir, null);
      assert.equal(result.report.coverage, undefined);
      assert.ok(result.report.failures.some((f) =>
        f.gate === 'scope-policy' && f.code === 'invalid-rule-policy' && f.reason === reason), reason);
    }
    const unauthorized = 'advisory rule is not approved';
    const overlap = 'rule classifications must be disjoint string lists';
    for (const rule of Object.keys(samples)) {
      assert.ok(control.report.failures.some((f) => f.rule === rule && f.code === 'unreviewed-finding'), rule);
      rejects((policy) => policy.advisoryRules.push(rule), unauthorized);
      rejects((policy) => {
        for (const platform of ['web', 'mobile']) {
          policy.baselineEligibleRules[platform] = policy.baselineEligibleRules[platform].filter((r) => r !== rule);
        }
        policy.advisoryRules.push(rule);
      }, unauthorized);
    }
    assert.ok(control.report.failures.some((f) =>
      f.rule === 'split-segment-lane-compare' && f.code === 'hard-fail-rule'));
    rejects((p) => p.advisoryRules.push('split-segment-lane-compare'), unauthorized);
    rejects((p) => p.advisoryRules.push('unknown-rule'), unauthorized);
    rejects((p) => p.advisoryRules.push('plaintext-url-endpoint'), unauthorized);
    rejects((p) => {
      delete p.hardFailRules;
      p.advisoryRules.push('plaintext-flag-literal');
    }, overlap);
    rejects((p) => p.hardFailRules.plaintext.push('plaintext-high-entropy'), overlap);
    rejects((p) => p.baselineEligibleRules.mobile.push('plaintext-url-endpoint'), overlap);
    rejects((p) => p.baselineEligibleRules.mobile.push('split-segment-lane-compare'), overlap);
  });
});

test('PASS 7 approved advisory findings remain visible without blocking', () => {
  withTempGitRepo({
    'app/config.js': `export const config = ['${SYNTH_HIGH_ENTROPY}', 'https://example.invalid/test'];`,
  }, (repoRoot) => {
    const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(result.ok, true);
    for (const rule of ['plaintext-high-entropy', 'plaintext-url-endpoint']) {
      assert.equal(result.report.advisory.byRule[rule].findings, 1);
    }
  });
});

test('PASS 7 declared roots, root files and standalone routes cannot disappear under excluded segments', () => {
  withTempGitRepo({
    'lib/ok.js': 'export const ok = true;',
    'extra/build/site/index.js': 'export const site = true;',
    'dist/entry.js': 'export const entry = true;',
    'app/build/page.js': 'export default function Page() {}',
  }, (repoRoot) => {
    const run = (scopeConfig) => runBlaCheck({ target: 'web', repoRoot, scopeConfig, now: FIXED_NOW });
    for (const [key, entry] of [['roots', 'extra/build/site'], ['rootFiles', 'dist/entry.js']]) {
      const scope = makeBaseScope();
      scope.targets.web[key].push(entry);
      const result = run(scope);
      assert.equal(result.exitCode, 1);
      assert.equal(result.projectionDir, null);
      assert.ok(result.report.failures.some((f) => f.code === 'unsafe-scan-coverage'));
    }
    const route = run(makeBaseScope());
    assert.ok(route.report.failures.some((f) => f.code === 'unsafe-scan-coverage' && f.path === 'app/build/page.js'));
    const expanded = makeBaseScope();
    expanded.excludes.pathSegments = expanded.excludes.pathSegments.filter((s) => s !== 'build' && s !== 'dist');
    expanded.targets.web.roots.push('extra/build/site');
    expanded.targets.web.rootFiles.push('dist/entry.js');
    const result = run(expanded);
    assert.equal(result.ok, true);
    assert.equal(result.report.coverage.eligibleJsFiles, 4);
  });
});

test('PASS 8 executable metadata matches root scope, extensions and image numbering', () => {
  for (const ext of ['js', 'jsx', 'ts', 'tsx']) {
    for (const name of ['robots', 'manifest']) {
      assert.equal(isExecutableAppEntry(`app/${name}.${ext}`), true);
      assert.equal(isExecutableAppEntry(`app/build/${name}.${ext}`), false);
    }
    for (const name of ['icon', 'apple-icon', 'opengraph-image', 'twitter-image']) {
      for (const suffix of ['', '0', '9']) {
        assert.equal(isExecutableAppEntry(`app/blog/dist/${name}${suffix}.${ext}`), true);
      }
    }
  }
  for (const file of ['icon10.ts', 'sitemap1.ts', 'sitemap.xml', 'favicon.ico', 'icon.png', 'twitter-image.test.tsx']) {
    assert.equal(isExecutableAppEntry(`app/build/${file}`), false, file);
  }
  assert.equal(isExecutableAppEntry('lib/build/sitemap.ts'), false);
});

for (const filename of ['sitemap.ts', 'opengraph-image.tsx', 'opengraph-image2.ts', 'icon1.tsx', 'apple-icon3.jsx', 'twitter-image9.js']) {
  test(`PASS 8 unimported ${filename} fails when excluded and receives both scans when included`, () => {
    const entry = `app/build/${filename}`;
    withTempGitRepo({
      'lib/control.js': 'export const control = true;',
      [entry]: 'export default function metadata() { return []; }',
    }, (repoRoot) => {
      const scopeConfig = makeBaseScope();
      const run = () => runBlaCheck({ target: 'web', repoRoot, scopeConfig, now: FIXED_NOW });
      const excluded = run();
      assert.equal(excluded.exitCode, 1);
      assert.ok(excluded.report.failures.some((f) =>
        f.code === 'unsafe-scan-coverage' && f.gate === 'scope-policy' && f.path === entry));

      scopeConfig.excludes.pathSegments = scopeConfig.excludes.pathSegments.filter((segment) => segment !== 'build');
      const included = run();
      assert.equal(included.exitCode, 0);
      const { coverage } = included.report;
      assert.equal(coverage.excludedInRoots, 0);
      assert.equal(coverage.eligibleJsFiles, 2);
      for (const check of ['blaLintProjection', 'plaintextSecret', 'laneIndependence']) {
        assert.equal(coverage.checks[check].expected, 2);
        assert.equal(coverage.checks[check].processed, 2);
      }
    });
  });
}

test('PASS 9 sensitive paths stay out of projection with missing, empty, reduced or extended lists', () => {
  const protectedPaths = [
    'app/Credentials/value.js', 'app/signing/value.js', 'app/.env', 'app/.ENV.local',
    'app/.dev.vars', 'app/.dev.vars.preview', 'app/.pem',
    ...['pem', 'p12', 'p8', 'mobileprovision', 'keystore', 'jks', 'xcarchive', 'ipa', 'apk', 'aab',
      'zip', 'tar', 'tgz', 'gz'].map((ext) => 'lib/sample.' + ext),
  ];
  const extra = ['app/private/value.js', 'app/local-only.js', 'app/sample.custom'];
  const files = Object.fromEntries([...protectedPaths, ...extra].map((name) => [name, '/* inert */']));
  withTempGitRepo({ ...files, 'lib/control.js': 'export const ok = true;' }, (repoRoot) => {
    for (const mode of ['missing', 'empty', 'reduced', 'extended']) {
      const scopeConfig = makeBaseScope();
      const ex = scopeConfig.excludes;
      for (const key of ['forbiddenPathSegments', 'forbiddenBasenames', 'forbiddenExtensions']) {
        if (mode === 'missing') delete ex[key];
        if (mode === 'empty') ex[key] = [];
        if (mode === 'reduced') ex[key] = ex[key].slice(0, 1);
      }
      if (mode === 'extended') {
        ex.forbiddenPathSegments.push('private');
        ex.forbiddenBasenames.push('local-only.*');
        ex.forbiddenExtensions.push('.custom');
      }
      const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig, now: FIXED_NOW });
      assert.equal(result.exitCode, 1, mode);
      const refused = result.report.failures.filter((f) => f.code === 'forbidden-sensitive-file').map((f) => f.path);
      assert.deepEqual(new Set(refused), new Set(mode === 'extended' ? [...protectedPaths, ...extra] : protectedPaths), mode);
      assert.equal(result.report.coverage.eligibleFiles, mode === 'extended' ? 1 : 4, mode);
    }
  });
});

test('PASS 9 file-backed approvals bind all records despite copied reviewer strings', () => {
  const reviewed = JSON.parse(readFileSync(new URL('./scope.json', import.meta.url), 'utf8'));
  assert.equal(reviewed.reviewedFindings.length, 74);
  assert.equal(sha256(JSON.stringify(reviewed.reviewedFindings)), '865eb525264d0fe8a58a02c38c213a43921a50f3ce7cd97d864b636b0bd0cace');
  withTempGitRepo({ 'app/control.js': 'export const ok = true;' }, (repoRoot) => {
    const scopePath = path.join(repoRoot, 'scope.json');
    const run = (scope) => {
      writeFileSync(scopePath, JSON.stringify(scope));
      // The live list carries real dates, so it is checked on the real clock.
      return checkWithPinnedBaseline({ target: 'web', repoRoot, scopePath });
    };
    // The real approved files are absent in this fixture, so stale checks must still run.
    const approved = run(reviewed);
    assert.ok(approved.report.failures.some((f) => f.code === 'stale-baseline-entry'));
    assert.ok(!approved.report.failures.some((f) => f.code === 'untrusted-baseline'));
    for (const mutate of [
      (rows) => rows.push({ ...rows[0], path: 'app/control.js' }),
      (rows) => { rows[0].count += 1; },
      (rows) => { rows[0].sha256 = sha256('different bytes'); },
      (rows) => { rows[0].rationale = 'Different approval rationale'; },
      (rows) => rows.pop(),
    ]) {
      const changed = structuredClone(reviewed);
      mutate(changed.reviewedFindings);
      const rejected = run(changed);
      assert.equal(rejected.exitCode, 1);
      assert.equal(rejected.projectionDir, null);
      assert.ok(rejected.report.failures.some((f) => f.code === 'untrusted-baseline' && f.gate === 'scope-policy'));
    }
  });
});

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const scopeFile = 'tools/bla/scope.json';
const ciFile = '.github/workflows/ci.yml';
const scannerFile = 'tools/bla/check.mjs';
const testFile = 'tools/bla/check.test.mjs';
const originalScope = JSON.parse(readFileSync(new URL('./scope.json', import.meta.url), 'utf8'));
const originalPin = sha256(JSON.stringify(originalScope.reviewedFindings));

test('policy gates each install and preserves clean isolated scan before tests', () => {
  const guard = workflow.slice(workflow.indexOf('  bla-policy:'), workflow.indexOf('  quality:'));
  for (const line of ['fetch-depth: 0', 'persist-credentials: false', 'submodules: false', 'contents: read']) {
    assert.ok(guard.includes(line));
  }
  assert.doesNotMatch(guard, /npm ci|secrets\.|PR_NUMBER|3263/);
  for (const name of ['quality', 'unit-tests', 'signed-callback-tests', 'application-build']) {
    const job = workflow.split('  ' + name + ':\n')[1].split(/\n  [\w-]+:\n/)[0];
    assert.match(job, /needs: bla-policy[\s\S]*needs\.bla-policy\.result == 'success'[\s\S]*npm ci/);
  }
  for (const name of ['worker-smoke', 'bla-web']) {
    const job = workflow.split('  ' + name + ':\n')[1].split(/\n  [\w-]+:\n/)[0];
    assert.match(job, /needs: bla-policy[\s\S]*!cancelled\(\)[\s\S]*needs.bla-policy.result != 'success'\s+run: exit 1[\s\S]*npm ci/);
  }
  assert.match(workflow.split('  bla-web:\n')[1], /--ignore-scripts[\s\S]*git status --porcelain[\s\S]*git diff --quiet HEAD\s+npm run check:bla:web[\s\S]*node --test tools\/bla\/check.test.mjs/);
});

const fixtureExpiry = new Date(Date.now() + 86400000).toISOString().slice(0, 10) + 'T17:00:00Z';
function candidate(first = 'one', second = 'two', edit = () => {}) {
  const scope = structuredClone(originalScope);
  scope.reviewedFindings = [first, second].map((value, i) => ({
    ...scope.reviewedFindings[0], path: 'app/' + i + '.js', sha256: sha256(value),
    expiresAt: fixtureExpiry,
  }));
  edit(scope.reviewedFindings, scope);
  const digest = sha256(JSON.stringify(scope.reviewedFindings));
  const files = {
    'app/0.js': first, 'app/1.js': second,
    [scopeFile]: JSON.stringify(scope, null, 2) + '\n',
    [ciFile]: workflow.replace(originalPin, digest),
  };
  for (const file of [scannerFile, testFile]) {
    const source = readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
    files[file] = source.split('\n').find(line => line.includes(originalPin)).replace(originalPin, digest) + '\n';
  }
  return files;
}

function policyRepo(run, initial = candidate()) {
  withTempGitRepo(initial, cwd => {
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    const base = git('rev-parse', 'HEAD');
    function commit(files, parents = [base], mode) {
      git('read-tree', '--empty');
      for (const [file, value] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
        writeFileSync(path.join(cwd, file), value);
      }
      git('add', '--', ...Object.keys(files));
      if (mode) git('update-index', '--chmod=+x', mode);
      return git('commit-tree', git('write-tree'), ...parents.flatMap(id => ['-p', id]), '-m', 'fixture');
    }
    function verify(files, tested, env = {}, pass = false) {
      git('update-ref', 'HEAD', tested);
      const script = files[ciFile].match(/node --input-type=module <<'NODE'\n([\s\S]+?)\n          NODE/);
      assert.ok(script);
      const result = spawnSync(process.execPath, ['--input-type=module'], {
        cwd, input: script[1], encoding: 'utf8',
        env: { PATH: process.env.PATH, GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: tested,
          GITHUB_REF: 'refs/heads/main', BASE_SHA: base, ...env },
      });
      assert.equal(result.status, pass ? 0 : 1, result.stderr || result.stdout);
      return result;
    }
    function pr(files, pass = false, { b = base, parent = b, merge = files, mode, env } = {}) {
      const h = commit(files, [parent], mode);
      const m = commit(merge, [b, h]);
      return verify(merge, m, { BASE_SHA: b, HEAD_SHA: h, ...env }, pass);
    }
    run({ git, base, commit, verify, pr });
  });
}

test('policy handles unchanged scope, same-count refreshes requiring review, squash succession and main events', () => {
  policyRepo(({ base, commit, verify, pr }) => {
    const unchanged = candidate();
    pr({ ...unchanged, [testFile]: unchanged[testFile] + '// policy tests\n' }, true);
    const one = candidate('replacement');
    assert.match(pr(one, true).stdout, /independent Code Owner review/);
    const squash = commit(one, [base]);
    const two = { ...candidate('next', 'other'), 'tests/feature.js': 'ok' };
    pr(two, true);
    pr(two, true, { b: squash });
    for (const event of ['push', 'workflow_dispatch']) {
      verify(one, squash, { GITHUB_EVENT_NAME: event }, true);
      verify(one, squash, { GITHUB_EVENT_NAME: event, GITHUB_REF: 'refs/heads/topic' });
    }
    verify(one, squash, { GITHUB_EVENT_NAME: 'other' });
  });
});

test('policy rejects missing or stale objects, obsolete bootstrap, wrong ancestry and inconsistent merge', () => {
  policyRepo(({ base, commit, verify, pr, git }) => {
    const files = candidate('changed');
    const h = commit(files);
    const m = commit(files, [base, h]);
    for (const id of ['', 'main', 'f'.repeat(40), git('rev-parse', 'HEAD:' + scopeFile)]) {
      verify(files, m, { BASE_SHA: id, HEAD_SHA: h, PR_NUMBER: '3263' });
    }
    pr(files, false, { b: commit({ 'README.md': 'empty' }), env: { PR_NUMBER: '3263' } });
    verify(files, m, { HEAD_SHA: base });
    verify(files, m, { HEAD_SHA: h, GITHUB_SHA: h });
    verify(files, commit(files, [h, base]), { HEAD_SHA: h });
    pr(files, false, { b: commit(candidate()), parent: base });
    pr(files, false, { merge: candidate('other') });
    pr(files, false, { merge: candidate() });
  });
});

test('policy rejects malformed scopes, drift, policy edits and missing or nonregular inputs', () => {
  policyRepo(({ pr }) => {
    const files = candidate();
    for (const path of [scopeFile, 'app/0.js', scannerFile]) {
      const missing = { ...files };
      delete missing[path];
      pr(missing);
      pr(files, false, { mode: path });
    }
    pr({ ...files, 'app/0.js': 'source only' });
    pr({ ...files, [scopeFile]: files[scopeFile].replace('{\n', '{\n  "schema": "duplicate",\n') });
    for (const mutate of [
      rows => { rows[0].sha256 = sha256('hash only'); },
      rows => { rows[0].path = 'app/../app/0.js'; },
      rows => { rows[0].expiresAt = '2000-01-01T00:00:00Z'; },
      rows => rows.push(rows[0]),
      rows => rows.push({ ...rows[0], rule: 'plaintext-b64-or-hex' }),
      rows => rows.reverse(),
      rows => rows.pop(),
      rows => { rows[0].count++; },
      rows => { rows[0].rationale += ' changed'; },
      (_, scope) => { scope.maxReviewWindowDays++; },
    ]) pr(candidate('one', 'two', mutate));
  });
});

test('policy rejects wrong and duplicate pins and freezes verification inputs on refresh', () => {
  policyRepo(({ pr }) => {
    const files = candidate('changed');
    for (const path of [ciFile, scannerFile, testFile]) {
      const line = files[path].split('\n').find(value => value.includes(sha256(JSON.stringify(JSON.parse(files[scopeFile]).reviewedFindings))));
      pr({ ...files, [path]: files[path].replace(line, line.replace(/[a-f0-9]{64}/, originalPin)) });
      pr({ ...files, [path]: files[path] + line + '\n' });
      pr({ ...files, [path]: files[path] + '\n' });
    }
    for (const path of ['.github/CODEOWNERS', '.github/workflows/extra.yml', 'scripts/check.js',
      'tools/bla/package-lock.json', 'tools/bla/helper.js', 'package.json', '.npmrc']) {
      pr({ ...files, [path]: 'edit' });
    }
    pr(files, false, { merge: { ...files, 'scripts/extra.js': 'edit' } });
  });
});

test('policy accepts a renewal only as one later date on every record, in its own pull request', () => {
  const day = (offset) => new Date(Date.parse(fixtureExpiry) + offset * 86400000).toISOString().replace('.000Z', 'Z');
  const dated = (date, edit = () => {}, first) => candidate(first, undefined, rows => {
    for (const row of rows) row.expiresAt = date;
    edit(rows);
  });
  policyRepo(({ pr }) => {
    assert.match(pr(dated(day(1)), true).stdout, /review of every finding/);
    for (const files of [
      { ...dated(day(1)), 'tests/feature.js': 'ok' },
      dated(day(1), undefined, 'changed source'),
      dated(day(1), rows => { rows[0].expiresAt = day(2); }),
      dated(day(1), rows => { rows[1].expiresAt = fixtureExpiry; }),
      dated(day(1), rows => { rows[0].rationale += ' changed'; }),
      dated(day(1), rows => { rows[0].count++; }),
      dated(day(1), rows => rows.pop()),
      dated(day(-1)),
      dated(day(31)),
    ]) pr(files);
  });
  const overdue = dated('2000-01-01T00:00:00Z');
  policyRepo(({ pr }) => {
    pr(dated(day(1)), true);
    pr({ ...overdue, 'README.md': 'unrelated' });
    pr(dated('2000-01-02T00:00:00Z'));
  }, overdue);
  policyRepo(({ pr }) => pr(dated(day(3))), dated(day(0), rows => { rows[1].expiresAt = day(5); }));
});

for (const loader of ['import', 'require']) {
  test('static template ' + loader + ' rejects excluded dependencies', () => {
    withTempGitRepo({
      'app/page.js': loader + '(`./__tests__/helper.js`);',
      'app/__tests__/helper.js': 'export const value = 1;',
    }, (repoRoot) => {
      const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(result.ok, false);
      assert.ok(result.report.failures.some((f) => f.code === 'excluded-test-imported' && f.path === 'app/page.js'));
    });
  });

  test('static template ' + loader + ' follows escaped paths outside shipping roots', () => {
    withTempGitRepo({
      'app/page.js': loader + '(`../extra/\\x65ntry.js`);',
      'extra/entry.js': 'export const value = 1;',
    }, (repoRoot) => {
      const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
      assert.equal(result.ok, true);
      assert.equal(result.report.coverage.eligibleJsFiles, 2);
    });
  });
}

test('static template imports cook escapes once and preserve nested expression imports', () => {
  const source = [
    'import(`./\\u0061\\u{62}\\`\\${c}\\\r\n.js`);',
    'require(`./\\\\n.js`);',
    'import(`./${require(`./nested.js`)}.js`);',
    'import("./after.js");',
  ].join('\n');
  assert.deepEqual(lexJsSource(source, { extractImports: true }).imports,
    ['./ab`${c}.js', './\\n.js', './nested.js', './after.js']);
});

for (const loader of ['import', 'require']) {
  for (const quote of ["'", '`']) {
    const label = loader + (quote === "'" ? ' grouped string' : ' grouped template');
    const literal = (target) => quote + target + quote;
    test(label + ' rejects excluded dependencies', () => {
      withTempGitRepo({
        'app/page.js': loader + '((' + literal('./__tests__/helper.js') + '));',
        'app/__tests__/helper.js': 'export const value = 1;',
      }, (repoRoot) => {
        const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
        assert.equal(result.ok, false);
        assert.ok(result.report.failures.some((f) => f.code === 'excluded-test-imported' && f.path === 'app/page.js'));
      });
    });

    test(label + ' follows nested groups with comments outside roots', () => {
      withTempGitRepo({
        'app/page.js': loader + ' /* a */ ( ( // b\n (/* c */' + literal('../extra/entry.js') + ' /* d */) ) /* e */);',
        'extra/entry.js': 'export const value = 1;',
      }, (repoRoot) => {
        const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
        assert.equal(result.ok, true);
        assert.equal(result.report.coverage.eligibleJsFiles, 2);
      });
    });
  }

  test(loader + ' grouped expressions discard partial paths but retain nested calls', () => {
    const args = [
      '("./prefix" + suffix)', '((`./prefix`) + suffix)', '("condition" ? "./a" : "./b")',
      '("./first", "./last")', '(`./${name}.js`)', '("./object").name',
      '("./x" + require((`./nested.js`)))', '(`./${import(("./inner.js"))}`)',
      '(("./after.js"))',
    ];
    const source = args.map((arg) => loader + '(' + arg + ');').join('\n');
    assert.deepEqual(lexJsSource(source, { extractImports: true }).imports,
      ['./nested.js', './inner.js', './after.js']);
  });
}

for (const loader of ['import', 'require']) {
  for (const wrapper of ['VALUE as const', 'VALUE as string', '(VALUE satisfies string)', '(VALUE)!', '<string>VALUE']) {
    test(loader + ' preserves dependency coverage for ' + wrapper, () => {
      const call = (literal) => loader + '(' + wrapper.replace('VALUE', literal) + ');';
      const source = call('"./__tests__/helper.js"') + call('((`../extra/entry.js`))');
      const plain = loader + '("./__tests__/helper.js");' + loader + '("../extra/entry.js");';
      const imports = (text) => lexJsSource(text, { extractImports: true }).imports;
      assert.deepEqual(imports(source), imports(plain));
      withTempGitRepo({
        'app/page.ts': source,
        'app/__tests__/helper.js': 'export const helper = 1;',
        'extra/entry.js': 'export const entry = 1;',
      }, (repoRoot) => {
        const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
        assert.equal(result.ok, false);
        assert.deepEqual(result.report.failures.map((f) => [f.code, f.path]), [['excluded-test-imported', 'app/page.ts']]);
        assert.equal(result.report.coverage.eligibleJsFiles, 2);
      });
    });
  }

  test(loader + ' ignores computed targets inside type assertions', () => {
    const args = ['("a" + name) as string', '(flag ? "a" : "b")!', '("a", "b") satisfies string',
      '(`./${name}` as const)', 'paths[key]!', '((require("./nested" as const)) as string)'];
    const source = args.map((arg) => loader + '(' + arg + ');').join('\n');
    assert.deepEqual(lexJsSource(source, { extractImports: true }).imports, ['./nested']);
  });
}

test('line comments end at every JavaScript line terminator', () => {
  for (const eol of ['\r', '\n', '\r\n', '\u2028', '\u2029']) {
    const source = '// hidden' + eol + 'import("./a" // close' + eol + '); // next' + eol + 'require(`./b`);';
    const result = lexJsSource(source, { extractImports: true, extractLiterals: true });
    assert.deepEqual(result.imports, ['./a', './b']);
    assert.deepEqual(result.literals, ['"./a"', '`./b`']);
  }
});

test('module syntax errors block the graph without exposing source diagnostics', () => {
  withTempGitRepo({ 'app/broken.ts': 'import("private-syntax-canary" as );' }, (repoRoot) => {
    const result = runBlaCheck({ target: 'web', repoRoot, scopeConfig: makeBaseScope(), now: FIXED_NOW });
    assert.equal(result.ok, false);
    assert.ok(result.report.failures.some((f) => f.code === 'module-parse-failed' && f.path === 'app/broken.ts'));
    assert.equal(JSON.stringify(result.report).includes('private-syntax-canary'), false);
  });
});
