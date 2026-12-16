#!/usr/bin/env node
/**
 * Isolated BLA (Blind LLM Agents) CI check wrapper for Veyrnox web & mobile.
 *
 * Enforces complete tracked-file coverage (bypassing BLA's 48/64 directory caps
 * and JSX exclusion), syntax-aware >800k-char literal scanning, disposable CI-only
 * `bla lint --intensity bankrupt --json` projection with strict reconciliation,
 * fail-closed expiring per-file SHA-256 reviewed baselines, and strict redaction.
 *
 * Never mutates repository source or emits raw literals / source excerpts.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  existsSync,
  openSync,
  statSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  lintLaneIndependence,
  lintPlaintextSecretsSource,
} from './node_modules/bla-agents/dist/index.js';

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(TOOLS_DIR, '../..');
const DEFAULT_SCOPE_PATH = path.join(TOOLS_DIR, 'scope.json');
const LOCK_PATH = path.join(TOOLS_DIR, 'package-lock.json');
const BLA_PKG_PATH = path.join(TOOLS_DIR, 'node_modules/bla-agents/package.json');
const DEFAULT_BLA_BIN = path.join(TOOLS_DIR, 'node_modules/.bin/bla');

export const CHECK_REPORT_SCHEMA = 'veyrnox-bla-check/v1';
export const BLA_PACKAGING_SCHEMA = 'bla-packaging-gates/v1';
export const PLAINTEXT_CAP_CHARS = 800_000;
export const PLAINTEXT_CHUNK_MAX_CHARS = 750_000;
export const LANE_CAP_CHARS = 400_000;
export const LANE_WINDOW_CHARS = 380_000;
export const LANE_WINDOW_STEP = 360_000;

const JS_FAMILY_RE = /\.(?:[cm]?[jt]sx?)$/i;
const DECLARATION_RE = /\.d\.[cm]?ts$/i;
const PACKAGING_EXTRA_RE = /\.(?:html?|json|wasm)$/i;
const SHA256_RE = /^[0-9a-f]{64}$/;
const GIT_SHA_RE = /^[0-9a-f]{40}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SAFE_EXT_RE = /^(?:\.[a-z0-9_-]{1,16}|<none>)$/;
const STRICT_UTC_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const GLOB_CHAR_RE = /[*?{}]|\[[^\]]*(?:-|!|\^)[^\]]*\]/;

const PENDING_PREFIX_RE = /^pending/i;
const PLACEHOLDER_REVIEWER_RE =
  /^(?:pending.*|tbd|tba|todo|fixme|wip|draft|none|n\/a|na|unknown|unreviewed|unapproved|placeholder|auto|automated|self|bot|system)$/i;
const PLACEHOLDER_REVIEWER_TOKEN_RE =
  /\b(?:pending|tbd|tba|todo|fixme|unreviewed|unapproved|placeholder)\b/i;

export const APPROVED_INDEPENDENT_REVIEWERS = new Set([
  'Veyrnox Security Engineer',
  'Veyrnox Security Architect',
  'Veyrnox QA Engineer',
  'Veyrnox Verifier',
]);

export const APPROVED_SHARED_PATH_PREFIXES = {
  web: new Set([]),
  mobile: new Set(['app/veyrnox/_lib', 'lib']),
};

export const KNOWN_PACKAGING_GATES = new Set([
  'seal-commitment',
  'wasm-param-carrier',
  'js-aes-unwrap',
  'js-wasm-hydrate-dump',
  'wasm-xor-mask-sidecar',
  'wasm-seal-xor-known-plaintext',
  'lane-independence',
  'panel-derive',
  'plaintext-secret',
  'integrity-coverage',
  'bind-scope',
]);

export const KNOWN_BLA_RULES = new Set([
  // Plaintext secret rules
  'plaintext-flag-literal',
  'plaintext-pem-header',
  'plaintext-derive-keyname',
  'plaintext-b64-or-hex',
  'plaintext-high-entropy',
  'plaintext-url-endpoint',
  // Lane-independence rules
  'indexed-lane-oracle-loop',
  'per-byte-wasm-lane-oracle',
  'chained-per-index-compare',
  'split-segment-lane-compare',
  'per-lane-byte-compare-array',
  'independent-lane-and-reduce',
  // Packaging gate IDs (used as rule on structural refusals)
  ...KNOWN_PACKAGING_GATES,
]);

const ALLOWED_REPORT_GATES = new Set([
  'scope-policy',
  'inventory',
  'import-graph',
  'bla-lint',
  'runner',
  ...KNOWN_PACKAGING_GATES,
]);

const ALLOWED_FAILURE_CODES = new Set([
  'invalid-scope',
  'invalid-scope-json',
  'unsafe-scan-coverage',
  'invalid-rule-policy',
  'untrusted-baseline',
  'bla-version-mismatch',
  'malformed-baseline-entry',
  'disallowed-baseline-rule',
  'disallowed-baseline-path',
  'baseline-version-mismatch',
  'baseline-self-approval',
  'placeholder-baseline-reviewer',
  'unapproved-baseline-reviewer',
  'expired-baseline-entry',
  'baseline-expiry-exceeds-window',
  'duplicate-baseline-entry',
  'stale-baseline-entry',
  'escaping-path',
  'symlink-rejected',
  'submodule-in-scope',
  'forbidden-sensitive-file',
  'unreadable-file',
  'non-regular-file',
  'invalid-alias-config',
  'escaping-alias-config',
  'escaping-import',
  'excluded-test-imported',
  'empty-target-set',
  'hard-fail-rule',
  'unreviewed-finding',
  'baseline-sha256-mismatch',
  'baseline-count-mismatch',
  'unknown-rule',
  'unhandled-oversized-input',
  'lane-scan-error',
  'incomplete-coverage',
  'tool-execution-error',
  'invalid-json-output',
  'invalid-bla-report-schema',
  'inconsistent-cli-exit',
  'inconsistent-bla-report',
  'structural-packaging-refusal',
  'unreconciled-bla-blocker',
  'runner-error',
]);

const ALLOWED_FAILURE_REASONS = new Set([
  'scope configuration must be an object',
  'scope configuration could not be parsed as valid JSON',
  'unexpected scope schema',
  'web scan must include all shipping roots and root files',
  'web scan must follow local imports',
  'scan exclusions exceed the approved list',
  'shipping entry point conflicts with scan exclusions',
  'rule classifications must be disjoint string lists',
  'advisory rule is not approved',
  'scope blaVersion does not match installed bla-agents',
  'maxReviewWindowDays must be between 1 and 30',
  'reviewedFindings must be an array',
  'baseline does not match the reviewed exception set',
  'reviewed baseline entry must be an object',
  'reviewed baseline entry has missing or disallowed keys',
  'invalid platform',
  'path must be normalized relative path without globs',
  'hard-fail rule cannot be baselined',
  'advisory rule does not belong in reviewedFindings',
  'rule is not baseline-eligible for platform',
  'path is not eligible for rule baseline',
  'blaVersion does not match installed version',
  'sha256 must be 64 lowercase hex characters',
  'count must be a positive integer',
  'rationale must be a concise non-empty explanation',
  'owner is required',
  'reviewer is required',
  'reviewer must be independent of owner',
  'placeholder or pending reviewer is not allowed in blocking mode',
  'reviewer is not an approved independent reviewer identity',
  'web sharedPathsCheckedElsewhere must be empty',
  'sharedPathsCheckedElsewhere contains an unapproved or untracked directory prefix',
  'expiresAt must be strict UTC ISO-8601 (YYYY-MM-DDTHH:MM:SSZ)',
  'expiresAt is not a valid date',
  'reviewed baseline entry has expired',
  'reviewed baseline expiresAt exceeds maximum review window',
  'duplicate (platform, path, rule) entry',
  'reviewed baseline entry no longer matches any finding in scope; remove resolved entry',
  'target configuration is missing or invalid',
  'unsafe relative path in git tree',
  'git symlink in shipping scope',
  'git submodule in shipping scope',
  'dotenv, archive, credentials, or signing file inside shipping scope',
  'tracked file missing or unreadable on disk',
  'filesystem symlink in shipping scope',
  'non-regular file in shipping scope',
  'resolved realpath escapes repository root',
  'failed to read file bytes',
  'alias configuration file is invalid or unreadable',
  'alias configuration baseUrl or path target escapes repository root',
  'local import escapes repository root',
  'shipped module imports excluded path',
  'no eligible JS/TS/JSX files found for target',
  'hard-fail rule triggered',
  'unreviewed finding requires removal or independent security review',
  'file bytes changed since reviewed sha256 (even if finding count is unchanged)',
  'finding count does not match reviewed baseline count',
  'unclassified scanner rule failed closed',
  'per-file plaintext scan failed',
  'per-file lane scan failed',
  'per-file scan coverage incomplete',
  'failed to spawn bla CLI binary',
  'bla CLI terminated by signal',
  'bla lint exited with unexpected status',
  'bla lint stdout is not valid JSON',
  'bla lint report failed schema, intensity, or finding validation',
  'bla lint exit code disagrees with refusal state or blocking count',
  'bla lint findings and blocking arrays are inconsistent',
  'bla lint structural packaging refusal',
  'blocker path missing from reconciled per-file inventory',
  'projected file bytes differ from per-file scanned sha256',
  'bla lint findingCount mismatches per-file count',
  'constituent finding failed per-file policy (hard-fail, unreviewed, or baseline mismatch)',
  'runner failed closed',
  'policy check failed',
]);

const ALLOWED_SURFACES = new Set(['client', 'server', 'shared', 'mobile-client']);

const ALLOWED_BASELINE_KEYS = new Set([
  'platform',
  'path',
  'rule',
  'blaVersion',
  'sha256',
  'count',
  'rationale',
  'owner',
  'reviewer',
  'expiresAt',
]);

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

const RESOLVE_SUFFIXES = [
  '',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '/index.js',
  '/index.jsx',
  '/index.mjs',
  '/index.cjs',
  '/index.ts',
  '/index.tsx',
];

const REGEX_PREV_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'in',
  'of',
  'typeof',
  'void',
  'delete',
  'new',
  'yield',
  'await',
  'else',
  'do',
]);

function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

function normalizePosix(relPath) {
  return String(relPath).split(path.sep).join('/');
}

function isSafeRelativePosixPath(p) {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (p.includes('\\') || p.includes('\0') || p.startsWith('/')) return false;
  const parts = p.split('/');
  return parts.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

function compileFileGlob(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

// Scope may add protections, but cannot remove the sensitive-file floor.
const SENSITIVE_SEGMENTS = ['credentials', 'signing'];
const SENSITIVE_BASENAMES = ['.env', '.env.*', '.dev.vars', '.dev.vars.*'];
const SENSITIVE_EXTENSIONS = [
  '.pem', '.p12', '.p8', '.mobileprovision', '.keystore', '.jks', '.xcarchive',
  '.ipa', '.apk', '.aab', '.zip', '.tar', '.tgz', '.gz',
];

function buildExclusionMatchers(excludes) {
  const segSet = new Set(excludes.pathSegments || []);
  const globRes = (excludes.fileGlobs || []).map(compileFileGlob);
  const combined = (floor, additions = []) => new Set([...floor, ...additions.map((s) => s.toLowerCase())]);
  const forbiddenSegSet = combined(SENSITIVE_SEGMENTS, excludes.forbiddenPathSegments);
  const forbiddenBaseRes = [...combined(SENSITIVE_BASENAMES, excludes.forbiddenBasenames)].map(compileFileGlob);
  const forbiddenExtSet = combined(SENSITIVE_EXTENSIONS, excludes.forbiddenExtensions);

  function isExcluded(relPath) {
    const parts = relPath.split('/');
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (segSet.has(parts[i])) return true;
    }
    const base = parts[parts.length - 1];
    if (segSet.has(base)) return true;
    return globRes.some((re) => re.test(base));
  }

  function isForbiddenSensitive(relPath) {
    const parts = relPath.split('/');
    for (const seg of parts) {
      if (forbiddenSegSet.has(seg.toLowerCase())) return true;
    }
    const base = parts[parts.length - 1];
    if (forbiddenBaseRes.some((re) => re.test(base))) return true;
    const ext = path.posix.extname(base).toLowerCase();
    return forbiddenExtSet.has(ext || base.toLowerCase());
  }

  return { isExcluded, isForbiddenSensitive };
}

// Keep this floor independent of scope.json. Additional roots and fewer
// exclusions expand coverage. Changes to the floor require checker review.
const WEB_ROOTS = [
  'app', 'components', 'lib', 'packages', 'workers', 'public/audio-worklets', 'public/photo-studio/vendor',
];
const WEB_ROOT_FILES = ['middleware.js', 'worker.js', 'worker-entry.js', 'instrumentation.js'];
const ALLOWED_EXCLUDED_SEGMENTS = new Set([
  '__tests__', '__fixtures__', 'tests', 'fixtures', 'e2e', '__mocks__', 'node_modules',
  '.git', '.next', '.open-next', 'coverage', 'dist', 'build', 'Pods',
]);
const ALLOWED_EXCLUDED_GLOBS = new Set(['*.test.*', '*.spec.*', '*.stories.*', '*.snap', '*.map']);

function validateScanCoverage(scope, errors) {
  const web = scope.targets?.web;
  const reject = (reason) => errors.push({ code: 'unsafe-scan-coverage', path: null, rule: null, reason });
  const covers = (paths, required) => Array.isArray(paths)
    && paths.every(isSafeRelativePosixPath)
    && required.every((entry) => paths.includes(entry));
  if (!covers(web?.roots, WEB_ROOTS) || !covers(web?.rootFiles, WEB_ROOT_FILES)) {
    reject('web scan must include all shipping roots and root files');
  }
  if (web?.followLocalImports !== true) reject('web scan must follow local imports');

  const allowed = (values, approved) => Array.isArray(values) && values.every((v) => approved.has(v));
  if (!allowed(scope.excludes?.pathSegments, ALLOWED_EXCLUDED_SEGMENTS)
      || !allowed(scope.excludes?.fileGlobs, ALLOWED_EXCLUDED_GLOBS)) {
    reject('scan exclusions exceed the approved list');
    return;
  }

  // A declared entry must never disappear behind a generic exclusion.
  const { isExcluded } = buildExclusionMatchers({
    pathSegments: scope.excludes.pathSegments, fileGlobs: scope.excludes.fileGlobs,
  });
  for (const target of [web, scope.targets?.mobile]) {
    if (!target) continue;
    for (const entries of [target.roots, target.rootFiles]) {
      if (Array.isArray(entries) && entries.some((entry) => isSafeRelativePosixPath(entry) && isExcluded(entry))) {
        reject('shipping entry point conflicts with scan exclusions');
      }
    }
  }
}

// Mirror Next's strict source-file matcher without requiring Next in the isolated BLA job.
// Robots and manifest are app-root only. Image names accept one optional digit.
const APP_ENTRY = /^(?:page|route|layout|template|loading|error|global-error|not-found|default)\.[jt]sx?$/;
const METADATA_ENTRY = /^(?:sitemap|(?:icon|apple-icon|opengraph-image|twitter-image)\d?)\.[jt]sx?$/;
const ROOT_METADATA_ENTRY = /^app\/(?:robots|manifest)\.[jt]sx?$/;

export function isExecutableAppEntry(relPath) {
  if (!relPath.startsWith('app/')) return false;
  const file = path.posix.basename(relPath);
  return APP_ENTRY.test(file) || METADATA_ENTRY.test(file) || ROOT_METADATA_ENTRY.test(relPath);
}

function matchesTargetRoot(relPath, targetCfg) {
  if ((targetCfg.rootFiles || []).includes(relPath)) return true;
  for (const root of targetCfg.roots || []) {
    const prefix = root.endsWith('/') ? root : `${root}/`;
    if (relPath.startsWith(prefix)) return true;
  }
  return false;
}

/**
 * Lightweight deterministic JS/TS/JSX lexer that:
 * 1) Extracts complete quote/template string literals for oversized (>800k) files
 *    without ever splitting a literal mid-token.
 * 2) Strips comments outside strings/templates/regexes for accurate import extraction.
 *
 * Throws if an oversized file contains an unclosed literal or a single literal
 * exceeding `maxChunkChars` (fail-closed per Security Architect contract).
 */
export function lexJsSource(source, { extractLiterals = false, extractImports = false } = {}) {
  const len = source.length;
  const literals = [];
  const imports = [];
  let firstStringDirective = null;
  let sawAnyToken = false;
  let i = 0;
  let prevTokenKind = 'start'; // 'exprEnd' | 'start' | 'op' | 'kw'
  let prevIdent = '';
  let importExpect = null; // null | 'spec' | 'callParen' | 'callSpec'
  let callGroups = 0;
  let pendingArgument = null;
  const templateBraceDepths = [];

  function canStartRegex() {
    if (prevTokenKind === 'start' || prevTokenKind === 'op') return true;
    if (prevTokenKind === 'kw' && REGEX_PREV_KEYWORDS.has(prevIdent)) return true;
    return false;
  }

  function unquoteSimpleString(raw) {
    return raw.slice(1, -1);
  }

  // Decode substitution-free import arguments. Keep literal
  // extraction raw and never interpret a decoded backslash a second time.
  function cookCallSpecifier(raw) {
    const controls = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' };
    return raw.replace(/\r\n?/g, '\n').replace(
      /\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g,
      (_, escape) => {
        if (/^[\n\u2028\u2029]$/.test(escape)) return '';
        if (escape.length === 1) return controls[escape] ?? escape;
        const digits = escape[1] === '{' ? escape.slice(2, -1) : escape.slice(1);
        return String.fromCodePoint(Number.parseInt(digits, 16));
      },
    );
  }

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      let closed = false;
      while (i + 1 < len) {
        if (source[i] === '*' && source[i + 1] === '/') {
          i += 2;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) {
        if (extractLiterals) throw new Error(`unclosed-block-comment@${start}`);
        i = len;
      }
      continue;
    }

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // After a literal, only closing groups and an argument boundary prove
    // a static target. Process every token normally so nested calls survive.
    if (pendingArgument !== null) {
      if (callGroups > 0 && ch === ')') {
        callGroups -= 1;
      } else {
        if (callGroups === 0 && (ch === ')' || ch === ',')) imports.push(pendingArgument);
        pendingArgument = null;
      }
    }

    // Single- or double-quoted string literal
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const start = i;
      i += 1;
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          closed = true;
          break;
        }
        if (c === '\n' || c === '\r') break;
        i += 1;
      }
      if (!closed) {
        if (extractLiterals) throw new Error(`unclosed-string-literal@${start}`);
      } else {
        const raw = source.slice(start, i);
        if (!sawAnyToken) {
          firstStringDirective = unquoteSimpleString(raw);
        }
        if (extractLiterals) literals.push(raw);
        if (extractImports && (importExpect === 'spec' || importExpect === 'callSpec')) {
          const val = unquoteSimpleString(raw);
          if (val && importExpect === 'callSpec') pendingArgument = cookCallSpecifier(val);
          else if (val) imports.push(val);
        }
      }
      sawAnyToken = true;
      importExpect = null;
      prevTokenKind = 'exprEnd';
      prevIdent = '';
      continue;
    }

    // Template literal start (or continuation handled on closing `}`)
    if (ch === '`') {
      const start = i;
      i += 1;
      let quasiStart = i;
      let closed = false;
      let hitExpr = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === '$' && i + 1 < len && source[i + 1] === '{') {
          if (extractLiterals && i > quasiStart) {
            literals.push('`' + source.slice(quasiStart, i) + '`');
          }
          i += 2;
          templateBraceDepths.push(0);
          hitExpr = true;
          break;
        }
        if (c === '`') {
          if (extractImports && importExpect === 'callSpec') {
            const spec = cookCallSpecifier(source.slice(quasiStart, i));
            if (spec) pendingArgument = spec;
          }
          if (extractLiterals) {
            literals.push('`' + source.slice(quasiStart, i) + '`');
          }
          i += 1;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed && !hitExpr) {
        if (extractLiterals) throw new Error(`unclosed-template-literal@${start}`);
      }
      sawAnyToken = true;
      importExpect = null;
      prevTokenKind = hitExpr ? 'op' : 'exprEnd';
      prevIdent = '';
      continue;
    }

    // Braces inside template `${...}` expressions
    if (templateBraceDepths.length > 0) {
      if (ch === '{') {
        templateBraceDepths[templateBraceDepths.length - 1] += 1;
        sawAnyToken = true;
        importExpect = null;
        prevTokenKind = 'op';
        prevIdent = '';
        i += 1;
        continue;
      }
      if (ch === '}') {
        const depth = templateBraceDepths[templateBraceDepths.length - 1];
        if (depth > 0) {
          templateBraceDepths[templateBraceDepths.length - 1] = depth - 1;
          sawAnyToken = true;
          importExpect = null;
          prevTokenKind = 'exprEnd';
          prevIdent = '';
          i += 1;
          continue;
        }
        // Resume template literal after `${...}`
        templateBraceDepths.pop();
        const resumeStart = i;
        i += 1;
        let quasiStart = i;
        let closed = false;
        let hitExpr = false;
        while (i < len) {
          const c = source[i];
          if (c === '\\') {
            i += 2;
            continue;
          }
          if (c === '$' && i + 1 < len && source[i + 1] === '{') {
            if (extractLiterals && i > quasiStart) {
              literals.push('`' + source.slice(quasiStart, i) + '`');
            }
            i += 2;
            templateBraceDepths.push(0);
            hitExpr = true;
            break;
          }
          if (c === '`') {
            if (extractLiterals && i > quasiStart) {
              literals.push('`' + source.slice(quasiStart, i) + '`');
            }
            i += 1;
            closed = true;
            break;
          }
          i += 1;
        }
        if (!closed && !hitExpr) {
          if (extractLiterals) throw new Error(`unclosed-template-literal@${resumeStart}`);
        }
        sawAnyToken = true;
        importExpect = null;
        prevTokenKind = hitExpr ? 'op' : 'exprEnd';
        prevIdent = '';
        continue;
      }
    }

    // Regex literal vs division operator
    if (ch === '/' && canStartRegex()) {
      const start = i;
      i += 1;
      let inClass = false;
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === '[') {
          inClass = true;
          i += 1;
          continue;
        }
        if (c === ']') {
          inClass = false;
          i += 1;
          continue;
        }
        if (c === '/' && !inClass) {
          i += 1;
          while (i < len && /[a-z]/i.test(source[i])) i += 1;
          closed = true;
          break;
        }
        if (c === '\n' || c === '\r') break;
        i += 1;
      }
      if (closed) {
        sawAnyToken = true;
        importExpect = null;
        prevTokenKind = 'exprEnd';
        prevIdent = '';
        continue;
      }
      i = start + 1;
      sawAnyToken = true;
      importExpect = null;
      prevTokenKind = 'op';
      prevIdent = '';
      continue;
    }

    // Identifier / keyword
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(source[i])) i += 1;
      const ident = source.slice(start, i);
      sawAnyToken = true;
      if (extractImports) {
        if (ident === 'from' || ident === 'import') {
          importExpect = 'spec';
        } else if (ident === 'require') {
          importExpect = 'callParen';
        } else {
          importExpect = null;
        }
      }
      prevTokenKind = REGEX_PREV_KEYWORDS.has(ident) ? 'kw' : 'exprEnd';
      prevIdent = ident;
      continue;
    }

    // Numeric literal
    if (ch >= '0' && ch <= '9') {
      i += 1;
      while (i < len && /[0-9a-fA-FxXoObBn._]/.test(source[i])) i += 1;
      sawAnyToken = true;
      importExpect = null;
      prevTokenKind = 'exprEnd';
      prevIdent = '';
      continue;
    }

    // Punctuation / operators
    sawAnyToken = true;
    if (extractImports) {
      if (ch === '(' && (importExpect === 'callParen' || (importExpect === 'spec' && prevIdent === 'import'))) {
        importExpect = 'callSpec';
        callGroups = 0;
      } else if (ch === '(' && importExpect === 'callSpec') {
        callGroups += 1;
      } else {
        importExpect = null;
      }
    }
    prevTokenKind = ch === ')' || ch === ']' || ch === '}' ? 'exprEnd' : 'op';
    prevIdent = '';
    i += 1;
  }

  const uniqueImports = [...new Set(imports)];
  return {
    literals,
    imports: uniqueImports,
    relativeImports: uniqueImports.filter((s) => s.startsWith('.')),
    isUseClient: firstStringDirective === 'use client',
  };
}

function unescapePlaintextLiteral(raw) {
  let inner = raw.slice(1, -1);
  try {
    inner = inner
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\'/g, "'")
      .replace(/\\"/g, '"')
      .replace(/\\`/g, '`')
      .replace(/\\\\/g, '\\');
  } catch {
    /* keep raw inner */
  }
  return inner;
}

/**
 * Partition an oversized (>800k char) JS/TS/JSX source into syntax-aware chunks
 * of complete string/template literals, each <= maxChunkChars.
 * Deduplicates by full-literal SHA-256 identity before chunking so >200-char
 * literals sharing a prefix are never collapsed by scanner display truncation.
 * Throws if any single literal exceeds maxChunkChars or syntax cannot be closed.
 */
export function extractOversizedLiteralChunks(source, maxChunkChars = PLAINTEXT_CHUNK_MAX_CHARS) {
  const { literals } = lexJsSource(source, { extractLiterals: true });
  const chunks = [];
  const seenFullLiterals = new Set();
  let current = [];
  let currentLen = 0;

  for (const lit of literals) {
    if (lit.length > maxChunkChars) {
      throw new Error(`oversized-single-literal:${lit.length}`);
    }
    const fullIdentity = sha256Hex(unescapePlaintextLiteral(lit));
    if (seenFullLiterals.has(fullIdentity)) continue;
    seenFullLiterals.add(fullIdentity);

    const added = lit.length + (current.length > 0 ? 1 : 0);
    if (currentLen + added > maxChunkChars) {
      chunks.push(current.join('\n'));
      current = [lit];
      currentLen = lit.length;
    } else {
      current.push(lit);
      currentLen += added;
    }
  }
  if (current.length > 0) {
    chunks.push(current.join('\n'));
  }
  return chunks;
}

function inspectModuleSyntax(source) {
  return lexJsSource(source, { extractImports: true });
}

/**
 * String-aware JSONC parser (strips // and /* comments outside quoted strings
 * and trailing commas before } or ]).
 */
export function parseJsonc(raw) {
  let out = '';
  let i = 0;
  const len = raw.length;
  while (i < len) {
    const ch = raw[i];
    const next = i + 1 < len ? raw[i + 1] : '';
    if (ch === '"') {
      out += ch;
      i += 1;
      while (i < len) {
        const c = raw[i];
        out += c;
        if (c === '\\' && i + 1 < len) {
          out += raw[i + 1];
          i += 2;
          continue;
        }
        i += 1;
        if (c === '"') break;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && raw[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i + 1 < len) {
        if (raw[i] === '*' && raw[i + 1] === '/') {
          i += 2;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) throw new Error('unclosed-jsonc-comment');
      continue;
    }
    out += ch;
    i += 1;
  }

  // Strip trailing commas outside strings
  let cleaned = '';
  i = 0;
  while (i < out.length) {
    const ch = out[i];
    if (ch === '"') {
      cleaned += ch;
      i += 1;
      while (i < out.length) {
        const c = out[i];
        cleaned += c;
        if (c === '\\' && i + 1 < out.length) {
          cleaned += out[i + 1];
          i += 2;
          continue;
        }
        i += 1;
        if (c === '"') break;
      }
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j += 1;
      if (j < out.length && (out[j] === '}' || out[j] === ']')) {
        i += 1;
        continue;
      }
    }
    cleaned += ch;
    i += 1;
  }

  return JSON.parse(cleaned);
}

// Validate and read the same open file. Never reopen the path for lint or projection.
function readRepoFile(absPath, repoRealRoot) {
  const fd = openSync(absPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile()) return { error: 'non-regular-file' };
    const resolved = realpathSync(absPath);
    if (!resolved.startsWith(repoRealRoot + path.sep)) return { error: 'escaping-path' };
    const current = statSync(resolved, { bigint: true });
    if (current.dev !== opened.dev || current.ino !== opened.ino) return { error: 'unreadable-file' };
    return { buffer: readFileSync(fd) };
  } finally {
    closeSync(fd);
  }
}

function loadLocalAliasConfigs(repoRoot, repoRealRoot, target, trackedMap, failures) {
  const candidateConfigs =
    target === 'mobile'
      ? ['apps/mobile/tsconfig.json', 'apps/mobile/jsconfig.json']
      : ['tsconfig.json', 'jsconfig.json'];

  const configs = [];

  for (const configRelPath of candidateConfigs) {
    const entry = trackedMap.get(configRelPath);
    if (!entry) continue;

    if (entry.mode === '120000' || entry.mode === '160000') {
      failures.push({
        code: 'invalid-alias-config',
        gate: 'import-graph',
        rule: null,
        path: configRelPath,
        severity: 'error',
        reason: 'alias configuration file is invalid or unreadable',
      });
      continue;
    }

    const absPath = path.resolve(repoRoot, configRelPath);
    let parsed;
    try {
      const file = readRepoFile(absPath, repoRealRoot);
      if (file.error === 'escaping-path') {
        failures.push({
          code: 'escaping-alias-config', gate: 'import-graph', rule: null, path: configRelPath,
          severity: 'error', reason: 'alias configuration escapes repository root',
        });
        continue;
      }
      if (file.error) throw new Error('Invalid alias file');
      parsed = parseJsonc(file.buffer.toString('utf8'));
    } catch {
      failures.push({
        code: 'invalid-alias-config',
        gate: 'import-graph',
        rule: null,
        path: configRelPath,
        severity: 'error',
        reason: 'alias configuration file is invalid or unreadable',
      });
      continue;
    }

    if (!isPlainObject(parsed)) {
      failures.push({
        code: 'invalid-alias-config',
        gate: 'import-graph',
        rule: null,
        path: configRelPath,
        severity: 'error',
        reason: 'alias configuration file is invalid or unreadable',
      });
      continue;
    }

    const compilerOptions = parsed.compilerOptions;
    if (compilerOptions === undefined) continue;
    if (!isPlainObject(compilerOptions)) {
      failures.push({
        code: 'invalid-alias-config',
        gate: 'import-graph',
        rule: null,
        path: configRelPath,
        severity: 'error',
        reason: 'alias configuration file is invalid or unreadable',
      });
      continue;
    }

    const configDirRaw = path.posix.dirname(configRelPath);
    const configDir = configDirRaw === '.' ? '' : configDirRaw;
    let baseDir = configDir;
    let hasBaseUrl = false;

    if (compilerOptions.baseUrl !== undefined) {
      if (typeof compilerOptions.baseUrl !== 'string' || compilerOptions.baseUrl.trim().length === 0) {
        failures.push({
          code: 'invalid-alias-config',
          gate: 'import-graph',
          rule: null,
          path: configRelPath,
          severity: 'error',
          reason: 'alias configuration file is invalid or unreadable',
        });
        continue;
      }
      const rawBaseUrl = compilerOptions.baseUrl.trim();
      if (rawBaseUrl.includes('\\') || rawBaseUrl.startsWith('/') || rawBaseUrl.includes('\0')) {
        failures.push({
          code: 'escaping-alias-config',
          gate: 'import-graph',
          rule: null,
          path: configRelPath,
          severity: 'error',
          reason: 'alias configuration baseUrl or path target escapes repository root',
        });
        continue;
      }
      const joinedBase = path.posix.normalize(configDir ? path.posix.join(configDir, rawBaseUrl) : rawBaseUrl);
      if (joinedBase === '.') {
        baseDir = '';
      } else if (!isSafeRelativePosixPath(joinedBase)) {
        failures.push({
          code: 'escaping-alias-config',
          gate: 'import-graph',
          rule: null,
          path: configRelPath,
          severity: 'error',
          reason: 'alias configuration baseUrl or path target escapes repository root',
        });
        continue;
      } else {
        baseDir = joinedBase;
      }
      hasBaseUrl = true;
    }

    const pathRules = [];
    if (compilerOptions.paths !== undefined) {
      if (!isPlainObject(compilerOptions.paths)) {
        failures.push({
          code: 'invalid-alias-config',
          gate: 'import-graph',
          rule: null,
          path: configRelPath,
          severity: 'error',
          reason: 'alias configuration file is invalid or unreadable',
        });
        continue;
      }
      let badPaths = false;
      for (const [pattern, targetList] of Object.entries(compilerOptions.paths)) {
        if (typeof pattern !== 'string' || pattern.length === 0 || !Array.isArray(targetList)) {
          badPaths = true;
          break;
        }
        const starParts = pattern.split('*');
        if (starParts.length > 2) {
          badPaths = true;
          break;
        }
        const targets = [];
        for (const t of targetList) {
          if (typeof t !== 'string' || t.length === 0 || t.includes('\0')) {
            badPaths = true;
            break;
          }
          targets.push(t);
        }
        if (badPaths) break;
        pathRules.push({
          pattern,
          isWildcard: starParts.length === 2,
          prefix: starParts[0],
          suffix: starParts.length === 2 ? starParts[1] : '',
          targets,
        });
      }
      if (badPaths) {
        failures.push({
          code: 'invalid-alias-config',
          gate: 'import-graph',
          rule: null,
          path: configRelPath,
          severity: 'error',
          reason: 'alias configuration file is invalid or unreadable',
        });
        continue;
      }
    }

    // Exact matches first, then longest wildcard prefix/suffix (TypeScript resolution order)
    pathRules.sort((a, b) => {
      if (a.isWildcard !== b.isWildcard) return a.isWildcard ? 1 : -1;
      if (a.prefix.length !== b.prefix.length) return b.prefix.length - a.prefix.length;
      return b.suffix.length - a.suffix.length;
    });

    configs.push({ configRelPath, baseDir, hasBaseUrl, pathRules });
  }

  return configs;
}

function resolveTrackedCandidate(joined, trackedMap) {
  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = `${joined}${suffix}`;
    if (trackedMap.has(candidate)) {
      return candidate;
    }
  }
  // TypeScript ESM extension remapping (.js -> .ts/.tsx/.jsx, .mjs -> .mts, .cjs -> .cts)
  if (/\.js$/i.test(joined)) {
    const stem = joined.slice(0, -3);
    for (const ext of ['.ts', '.tsx', '.jsx']) {
      if (trackedMap.has(`${stem}${ext}`)) return `${stem}${ext}`;
    }
  } else if (/\.mjs$/i.test(joined)) {
    const candidate = `${joined.slice(0, -4)}.mts`;
    if (trackedMap.has(candidate)) return candidate;
  } else if (/\.cjs$/i.test(joined)) {
    const candidate = `${joined.slice(0, -4)}.cts`;
    if (trackedMap.has(candidate)) return candidate;
  }
  return null;
}

function resolveLocalImport(fromRelPath, rawSpecifier, trackedMap, aliasConfigs) {
  const specifier = rawSpecifier.split(/[?#]/, 1)[0];
  if (!specifier || specifier.includes('\0')) return { escaping: false, resolved: null };

  // 1. Relative imports (./ or ../ or . or ..)
  if (specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../')) {
    if (specifier.includes('\\')) return { escaping: true, resolved: null };
    const joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromRelPath), specifier));
    if (!isSafeRelativePosixPath(joined)) return { escaping: true, resolved: null };
    return { escaping: false, resolved: resolveTrackedCandidate(joined, trackedMap) };
  }

  // 2. Configured jsconfig/tsconfig paths aliases & baseUrl
  for (const cfg of aliasConfigs) {
    let matchedPathRule = false;
    for (const rule of cfg.pathRules) {
      let matched = false;
      let wildcard = '';
      if (!rule.isWildcard) {
        matched = specifier === rule.pattern;
      } else if (
        specifier.startsWith(rule.prefix) &&
        specifier.endsWith(rule.suffix) &&
        specifier.length >= rule.prefix.length + rule.suffix.length
      ) {
        matched = true;
        wildcard = specifier.slice(rule.prefix.length, specifier.length - rule.suffix.length);
      }
      if (!matched) continue;
      matchedPathRule = true;

      for (const targetPattern of rule.targets) {
        const substituted = rule.isWildcard && targetPattern.includes('*')
          ? targetPattern.replaceAll('*', () => wildcard)
          : targetPattern;
        if (substituted.includes('\\') || substituted.startsWith('/') || substituted.includes('\0')) {
          return { escaping: true, resolved: null };
        }
        const joined = path.posix.normalize(cfg.baseDir ? path.posix.join(cfg.baseDir, substituted) : substituted);
        if (!isSafeRelativePosixPath(joined)) {
          return { escaping: true, resolved: null };
        }
        const hit = resolveTrackedCandidate(joined, trackedMap);
        if (hit) return { escaping: false, resolved: hit };
      }
    }

    if (!matchedPathRule && cfg.hasBaseUrl && !specifier.startsWith('/')) {
      if (specifier.includes('\\')) return { escaping: true, resolved: null };
      const joined = path.posix.normalize(cfg.baseDir ? path.posix.join(cfg.baseDir, specifier) : specifier);
      if (!isSafeRelativePosixPath(joined)) {
        return { escaping: true, resolved: null };
      }
      const hit = resolveTrackedCandidate(joined, trackedMap);
      if (hit) return { escaping: false, resolved: hit };
    }
  }

  return { escaping: false, resolved: null };
}

function runPlaintextCheckOnFile(absPath, source) {
  if (source.length <= PLAINTEXT_CAP_CHARS) {
    const rep = lintPlaintextSecretsSource(source, { path: absPath });
    const byRule = {};
    for (const f of rep.findings) {
      byRule[f.id] = (byRule[f.id] || 0) + 1;
    }
    return {
      oversized: false,
      totalFindings: rep.findings.length,
      firstWindowFindings: rep.findings.length,
      byRule,
      originalSeverityByRule: Object.fromEntries(rep.findings.map((f) => [f.id, f.severity])),
    };
  }

  // >800,000 chars: syntax-aware complete literal chunking using exported lintPlaintextSecretsSource.
  // Chunks are already deduplicated by full-literal SHA-256 identity prior to scanning so
  // distinct >200-char literals sharing a prefix are never collapsed by truncated display strings.
  const chunks = extractOversizedLiteralChunks(source, PLAINTEXT_CHUNK_MAX_CHARS);
  const byRule = {};
  const originalSeverityByRule = {};
  let totalFindings = 0;

  for (const chunk of chunks) {
    const rep = lintPlaintextSecretsSource(chunk, { path: absPath });
    for (const f of rep.findings) {
      byRule[f.id] = (byRule[f.id] || 0) + 1;
      originalSeverityByRule[f.id] = f.severity;
      totalFindings += 1;
    }
  }

  // Exact count BLA's own 800k-capped lintPlaintextSecretsFile sees (for bla lint reconciliation)
  const firstWindowRep = lintPlaintextSecretsSource(source, { path: absPath });
  return {
    oversized: true,
    totalFindings,
    firstWindowFindings: firstWindowRep.findings.length,
    byRule,
    originalSeverityByRule,
  };
}

function runLaneCheckOnFile(source) {
  if (source.length <= LANE_CAP_CHARS) {
    const rep = lintLaneIndependence(source);
    const byRule = {};
    const originalSeverityByRule = {};
    for (const f of rep.findings) {
      byRule[f.id] = (byRule[f.id] || 0) + 1;
      originalSeverityByRule[f.id] = f.severity;
    }
    return {
      oversized: false,
      totalFindings: rep.findings.length,
      firstWindowFindings: rep.findings.length,
      byRule,
      originalSeverityByRule,
    };
  }

  // >400,000 chars: overlapping windows via exported lintLaneIndependence
  const byRule = {};
  const originalSeverityByRule = {};
  for (let pos = 0; pos < source.length; pos += LANE_WINDOW_STEP) {
    const slice = source.slice(pos, pos + LANE_WINDOW_CHARS);
    const rep = lintLaneIndependence(slice);
    for (const f of rep.findings) {
      if (!byRule[f.id]) {
        byRule[f.id] = 1;
        originalSeverityByRule[f.id] = f.severity;
      }
    }
    if (pos + LANE_WINDOW_CHARS >= source.length) break;
  }

  const firstWindowRep = lintLaneIndependence(source);
  const totalFindings = Object.values(byRule).reduce((sum, n) => sum + n, 0);
  return {
    oversized: true,
    totalFindings,
    firstWindowFindings: firstWindowRep.findings.length,
    byRule,
    originalSeverityByRule,
  };
}

const ALLOWED_ADVISORY_RULES = new Set(['plaintext-high-entropy', 'plaintext-url-endpoint']);

// PR-controlled policy may extend this minimum, including for baseline validation.
function blockingRules(scope) {
  return new Set([
    'plaintext-flag-literal',
    'plaintext-pem-header',
    'plaintext-derive-keyname',
    'indexed-lane-oracle-loop',
    'per-byte-wasm-lane-oracle',
    'chained-per-index-compare',
    'split-segment-lane-compare',
    ...(scope.policy?.hardFailRules?.plaintext || []),
    ...(scope.policy?.hardFailRules?.lane || []),
  ]);
}

export function validateScopeConfig(scope, installedBlaVersion, nowMs, trackedMap = null) {
  const errors = [];
  const entriesByPlatform = { web: new Map(), mobile: new Map() };
  if (!isPlainObject(scope)) {
    return {
      errors: [{ code: 'invalid-scope', path: null, rule: null, reason: 'scope configuration must be an object' }],
      entriesByPlatform,
    };
  }
  validateScanCoverage(scope, errors);
  if (scope.schema !== 'veyrnox-bla-scope/v1') {
    errors.push({ code: 'invalid-scope', path: null, rule: null, reason: 'unexpected scope schema' });
  }
  if (scope.blaVersion !== installedBlaVersion) {
    errors.push({
      code: 'bla-version-mismatch',
      path: null,
      rule: null,
      reason: 'scope blaVersion does not match installed bla-agents',
    });
  }
  const maxDays = Number(scope.maxReviewWindowDays);
  if (!Number.isFinite(maxDays) || maxDays <= 0 || maxDays > 30) {
    errors.push({ code: 'invalid-scope', path: null, rule: null, reason: 'maxReviewWindowDays must be between 1 and 30' });
  }

  if (isPlainObject(scope.targets)) {
    for (const targetName of ['web', 'mobile']) {
      const tCfg = scope.targets[targetName];
      if (!isPlainObject(tCfg) || tCfg.sharedPathsCheckedElsewhere === undefined) continue;
      if (!Array.isArray(tCfg.sharedPathsCheckedElsewhere)) {
        errors.push({
          code: 'invalid-scope',
          path: null,
          rule: null,
          reason:
            targetName === 'web'
              ? 'web sharedPathsCheckedElsewhere must be empty'
              : 'sharedPathsCheckedElsewhere contains an unapproved or untracked directory prefix',
        });
        continue;
      }
      if (targetName === 'web') {
        if (tCfg.sharedPathsCheckedElsewhere.length > 0) {
          errors.push({
            code: 'invalid-scope',
            path: null,
            rule: null,
            reason: 'web sharedPathsCheckedElsewhere must be empty',
          });
        }
      } else {
        const allowedSet = APPROVED_SHARED_PATH_PREFIXES[targetName] || new Set();
        const seenShared = new Set();
        let invalidMobileShared = false;
        for (const entryPath of tCfg.sharedPathsCheckedElsewhere) {
          if (
            typeof entryPath !== 'string' ||
            !isSafeRelativePosixPath(entryPath) ||
            GLOB_CHAR_RE.test(entryPath) ||
            !allowedSet.has(entryPath) ||
            seenShared.has(entryPath) ||
            (trackedMap && !hasTrackedDirectoryPrefix(entryPath, trackedMap))
          ) {
            invalidMobileShared = true;
            break;
          }
          seenShared.add(entryPath);
        }
        if (invalidMobileShared) {
          errors.push({
            code: 'invalid-scope',
            path: null,
            rule: null,
            reason: 'sharedPathsCheckedElsewhere contains an unapproved or untracked directory prefix',
          });
        }
      }
    }
  }

  const maxWindowMs = Math.min(maxDays > 0 && maxDays <= 30 ? maxDays : 30, 30) * 24 * 60 * 60 * 1000;
  const policy = scope.policy;
  const invalidRules = (reason) => errors.push({ code: 'invalid-rule-policy', path: null, rule: null, reason });
  const lists = [
    policy?.hardFailRules?.plaintext, policy?.hardFailRules?.lane, policy?.advisoryRules,
    policy?.baselineEligibleRules?.web, policy?.baselineEligibleRules?.mobile,
  ];
  if (lists.some((list) => list !== undefined && (!Array.isArray(list) || list.some((r) => typeof r !== 'string')))) {
    invalidRules('rule classifications must be disjoint string lists');
    return { errors, entriesByPlatform };
  }
  const hardFailSet = blockingRules(scope);
  const advisorySet = new Set(scope.policy?.advisoryRules || []);
  const eligibleByPlatform = {
    web: new Set(scope.policy?.baselineEligibleRules?.web || []),
    mobile: new Set(scope.policy?.baselineEligibleRules?.mobile || []),
  };
  if (advisorySet.size !== (policy?.advisoryRules?.length ?? 0)
      || [...advisorySet].some((rule) => !ALLOWED_ADVISORY_RULES.has(rule))) {
    invalidRules('advisory rule is not approved');
  }
  const eligible = new Set([...eligibleByPlatform.web, ...eligibleByPlatform.mobile]);
  if ([...advisorySet].some((rule) => hardFailSet.has(rule) || eligible.has(rule))
      || [...eligible].some((rule) => hardFailSet.has(rule))) {
    invalidRules('rule classifications must be disjoint string lists');
  }
  const pathRestrictions = isPlainObject(scope.policy?.baselinePathRestrictions)
    ? scope.policy.baselinePathRestrictions
    : {};

  function safeErrorPath(candidate) {
    if (typeof candidate !== 'string' || !isSafeRelativePosixPath(candidate) || GLOB_CHAR_RE.test(candidate)) {
      return null;
    }
    if (trackedMap && !trackedMap.has(candidate)) return null;
    return candidate;
  }

  function safeErrorRule(candidate) {
    return typeof candidate === 'string' && KNOWN_BLA_RULES.has(candidate) ? candidate : null;
  }

  const seenKeys = new Set();

  if (!Array.isArray(scope.reviewedFindings)) {
    errors.push({ code: 'invalid-scope', path: null, rule: null, reason: 'reviewedFindings must be an array' });
    return { errors, entriesByPlatform };
  }

  for (let idx = 0; idx < scope.reviewedFindings.length; idx += 1) {
    const entry = scope.reviewedFindings[idx];
    if (!isPlainObject(entry)) {
      errors.push({ code: 'malformed-baseline-entry', path: null, rule: null, reason: 'reviewed baseline entry must be an object' });
      continue;
    }

    const keys = Object.keys(entry);
    const missingKeys = [...ALLOWED_BASELINE_KEYS].filter((k) => !(k in entry));
    const extraKeys = keys.filter((k) => !ALLOWED_BASELINE_KEYS.has(k));
    if (missingKeys.length > 0 || extraKeys.length > 0) {
      errors.push({
        code: 'malformed-baseline-entry',
        path: safeErrorPath(entry.path),
        rule: safeErrorRule(entry.rule),
        reason: 'reviewed baseline entry has missing or disallowed keys',
      });
      continue;
    }

    const { platform, path: relPath, rule, blaVersion, sha256, count, rationale, owner, reviewer, expiresAt } = entry;
    const safePath = safeErrorPath(relPath);
    const safeRule = safeErrorRule(rule);

    if (platform !== 'web' && platform !== 'mobile') {
      errors.push({ code: 'malformed-baseline-entry', path: safePath, rule: safeRule, reason: 'invalid platform' });
      continue;
    }
    if (!isSafeRelativePosixPath(relPath) || GLOB_CHAR_RE.test(relPath)) {
      errors.push({ code: 'malformed-baseline-entry', path: null, rule: safeRule, reason: 'path must be normalized relative path without globs' });
      continue;
    }
    if (typeof rule !== 'string' || hardFailSet.has(rule) || !eligibleByPlatform[platform].has(rule)) {
      errors.push({
        code: 'disallowed-baseline-rule',
        path: safePath,
        rule: safeRule,
        reason: hardFailSet.has(rule)
          ? 'hard-fail rule cannot be baselined'
          : advisorySet.has(rule)
            ? 'advisory rule does not belong in reviewedFindings'
            : 'rule is not baseline-eligible for platform',
      });
      continue;
    }

    const restrictionKey = `${platform}:${rule}`;
    if (Array.isArray(pathRestrictions[restrictionKey]) && !pathRestrictions[restrictionKey].includes(relPath)) {
      errors.push({
        code: 'disallowed-baseline-path',
        path: safePath,
        rule: safeRule,
        reason: 'path is not eligible for rule baseline',
      });
      continue;
    }

    if (blaVersion !== installedBlaVersion) {
      errors.push({ code: 'baseline-version-mismatch', path: safePath, rule: safeRule, reason: 'blaVersion does not match installed version' });
      continue;
    }
    if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) {
      errors.push({ code: 'malformed-baseline-entry', path: safePath, rule: safeRule, reason: 'sha256 must be 64 lowercase hex characters' });
      continue;
    }
    if (!Number.isInteger(count) || count < 1) {
      errors.push({ code: 'malformed-baseline-entry', path: safePath, rule: safeRule, reason: 'count must be a positive integer' });
      continue;
    }
    if (typeof rationale !== 'string' || rationale.trim().length < 10) {
      errors.push({ code: 'malformed-baseline-entry', path: safePath, rule: safeRule, reason: 'rationale must be a concise non-empty explanation' });
      continue;
    }
    if (typeof owner !== 'string' || owner.trim().length === 0) {
      errors.push({ code: 'malformed-baseline-entry', path: safePath, rule: safeRule, reason: 'owner is required' });
      continue;
    }
    if (typeof reviewer !== 'string' || reviewer.trim().length < 2) {
      errors.push({ code: 'malformed-baseline-entry', path: safePath, rule: safeRule, reason: 'reviewer is required' });
      continue;
    }
    const trimmedReviewer = reviewer.trim();
    if (trimmedReviewer.toLowerCase() === owner.trim().toLowerCase()) {
      errors.push({ code: 'baseline-self-approval', path: safePath, rule: safeRule, reason: 'reviewer must be independent of owner' });
      continue;
    }
    if (
      PENDING_PREFIX_RE.test(trimmedReviewer) ||
      PLACEHOLDER_REVIEWER_RE.test(trimmedReviewer) ||
      PLACEHOLDER_REVIEWER_TOKEN_RE.test(trimmedReviewer)
    ) {
      errors.push({
        code: 'placeholder-baseline-reviewer',
        path: safePath,
        rule: safeRule,
        reason: 'placeholder or pending reviewer is not allowed in blocking mode',
      });
      continue;
    }
    if (!APPROVED_INDEPENDENT_REVIEWERS.has(trimmedReviewer)) {
      errors.push({
        code: 'unapproved-baseline-reviewer',
        path: safePath,
        rule: safeRule,
        reason: 'reviewer is not an approved independent reviewer identity',
      });
      continue;
    }
    if (typeof expiresAt !== 'string' || !STRICT_UTC_ISO_RE.test(expiresAt)) {
      errors.push({ code: 'malformed-baseline-entry', path: safePath, rule: safeRule, reason: 'expiresAt must be strict UTC ISO-8601 (YYYY-MM-DDTHH:MM:SSZ)' });
      continue;
    }
    const expMs = Date.parse(expiresAt);
    if (!Number.isFinite(expMs)) {
      errors.push({ code: 'malformed-baseline-entry', path: safePath, rule: safeRule, reason: 'expiresAt is not a valid date' });
      continue;
    }
    if (expMs <= nowMs) {
      errors.push({ code: 'expired-baseline-entry', path: safePath, rule: safeRule, reason: 'reviewed baseline entry has expired' });
      continue;
    }
    if (expMs > nowMs + maxWindowMs) {
      errors.push({ code: 'baseline-expiry-exceeds-window', path: safePath, rule: safeRule, reason: 'reviewed baseline expiresAt exceeds maximum review window' });
      continue;
    }

    const dedupKey = `${platform}|${relPath}|${rule}`;
    if (seenKeys.has(dedupKey)) {
      errors.push({ code: 'duplicate-baseline-entry', path: safePath, rule: safeRule, reason: 'duplicate (platform, path, rule) entry' });
      continue;
    }
    seenKeys.add(dedupKey);
    entriesByPlatform[platform].set(`${relPath}|${rule}`, entry);
  }

  return { errors, entriesByPlatform };
}

function enumerateTrackedAtHead(repoRoot) {
  const run = spawnSync('git', ['ls-tree', '-r', '-z', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error) {
    throw new Error(`git ls-tree failed: ${run.error.message}`);
  }
  if (run.status !== 0) {
    throw new Error(`git ls-tree exited ${run.status}`);
  }
  const map = new Map();
  for (const record of run.stdout.split('\0')) {
    if (!record) continue;
    const tabIdx = record.indexOf('\t');
    if (tabIdx === -1) continue;
    const meta = record.slice(0, tabIdx).split(' ');
    const mode = meta[0];
    const relPath = record.slice(tabIdx + 1);
    map.set(relPath, { mode, relPath });
  }
  return map;
}

function resolveGitCommit(repoRoot) {
  const run = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' });
  if (run.error || run.status !== 0) {
    throw new Error('unable to resolve git HEAD commit');
  }
  return run.stdout.trim();
}

function classifyWebSurfaces(jsFiles, fileMap, importEdges, useClientSet) {
  const clientSeeds = new Set();
  const serverSeeds = new Set();

  for (const relPath of jsFiles) {
    const isUseClient = useClientSet.has(relPath);
    if (
      isUseClient ||
      relPath.startsWith('components/') ||
      relPath.startsWith('app/veyrnox/_components/') ||
      relPath.startsWith('public/')
    ) {
      clientSeeds.add(relPath);
    } else if (
      relPath.startsWith('app/api/') ||
      relPath.startsWith('workers/') ||
      relPath.startsWith('packages/db/') ||
      relPath.startsWith('packages/adapters/') ||
      relPath.startsWith('packages/provider-sdk/') ||
      relPath === 'middleware.js' ||
      relPath === 'worker.js' ||
      relPath === 'worker-entry.js' ||
      relPath === 'instrumentation.js' ||
      /^app\/.*\/route\.[cm]?[jt]sx?$/.test(relPath)
    ) {
      serverSeeds.add(relPath);
    }
  }

  function propagate(seeds) {
    const visited = new Set(seeds);
    const queue = [...seeds];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const next of importEdges.get(cur) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    return visited;
  }

  const clientReachable = propagate(clientSeeds);
  const serverReachable = propagate(serverSeeds);
  const surfaceByFile = new Map();
  const counts = { client: 0, server: 0, shared: 0 };

  for (const relPath of jsFiles) {
    const inClient = clientReachable.has(relPath);
    const inServer = serverReachable.has(relPath);
    let surface = 'server';
    if (inClient && inServer) surface = 'shared';
    else if (inClient) surface = 'client';
    surfaceByFile.set(relPath, surface);
    counts[surface] += 1;
  }

  return { surfaceByFile, counts };
}

function sanitizePath(p, allowedPaths) {
  if (typeof p !== 'string' || !isSafeRelativePosixPath(p)) return null;
  if (allowedPaths && !allowedPaths.has(p)) return null;
  return p;
}

function hasTrackedDirectoryPrefix(dirPrefix, allowedPaths) {
  if (!allowedPaths) return false;
  const prefixWithSlash = `${dirPrefix}/`;
  const iter = typeof allowedPaths.keys === 'function' ? allowedPaths.keys() : allowedPaths;
  for (const relPath of iter) {
    if (typeof relPath === 'string' && relPath.startsWith(prefixWithSlash)) return true;
  }
  return false;
}

function isApprovedTrackedSharedPrefix(candidate, platform, allowedPaths) {
  if (typeof candidate !== 'string' || !isSafeRelativePosixPath(candidate) || GLOB_CHAR_RE.test(candidate)) {
    return false;
  }
  const allowedForPlatform = APPROVED_SHARED_PATH_PREFIXES[platform];
  if (!allowedForPlatform || !allowedForPlatform.has(candidate)) {
    return false;
  }
  return hasTrackedDirectoryPrefix(candidate, allowedPaths);
}

function sanitizeFailure(item, allowedPaths) {
  if (!isPlainObject(item)) {
    return {
      code: 'runner-error',
      gate: 'runner',
      rule: null,
      path: null,
      severity: 'error',
      reason: 'policy check failed',
    };
  }
  const out = {
    code: typeof item.code === 'string' && ALLOWED_FAILURE_CODES.has(item.code) ? item.code : 'runner-error',
    gate: typeof item.gate === 'string' && ALLOWED_REPORT_GATES.has(item.gate) ? item.gate : 'runner',
    rule: typeof item.rule === 'string' && KNOWN_BLA_RULES.has(item.rule) ? item.rule : null,
    path: sanitizePath(item.path, allowedPaths),
    severity: item.severity === 'warning' ? 'warning' : 'error',
    reason: typeof item.reason === 'string' && ALLOWED_FAILURE_REASONS.has(item.reason)
      ? item.reason
      : 'policy check failed',
  };
  if (typeof item.surface === 'string' && ALLOWED_SURFACES.has(item.surface)) {
    out.surface = item.surface;
  } else if (item.surface === null) {
    out.surface = null;
  }
  if (Number.isInteger(item.expectedCount) && item.expectedCount >= 0) {
    out.expectedCount = item.expectedCount;
  }
  if (Number.isInteger(item.actualCount) && item.actualCount >= 0) {
    out.actualCount = item.actualCount;
  }
  return out;
}

function sanitizeNonNegInt(val) {
  return Number.isInteger(val) && val >= 0 ? val : 0;
}

/**
 * Strict allowlist report sanitizer: never passes through raw exception messages,
 * JSON parse excerpts, unknown keys, untrusted report strings, or unvalidated paths.
 */
export function sanitizeReport(obj, { allowedPaths = null } = {}) {
  const src = isPlainObject(obj) ? obj : {};
  const out = {
    schema: CHECK_REPORT_SCHEMA,
    status: src.status === 'pass' ? 'pass' : 'fail',
    platform: src.platform === 'web' || src.platform === 'mobile' ? src.platform : null,
  };

  if (typeof src.commit === 'string' && GIT_SHA_RE.test(src.commit)) {
    out.commit = src.commit;
  }
  if (typeof src.checkedAtUtc === 'string' && STRICT_UTC_ISO_RE.test(src.checkedAtUtc)) {
    out.checkedAtUtc = src.checkedAtUtc;
  }
  if (typeof src.blaVersion === 'string' && SEMVER_RE.test(src.blaVersion)) {
    out.blaVersion = src.blaVersion;
  }
  if (typeof src.lockDigest === 'string' && SHA256_RE.test(src.lockDigest)) {
    out.lockDigest = src.lockDigest;
  }
  if (typeof src.scopeDigest === 'string' && SHA256_RE.test(src.scopeDigest)) {
    out.scopeDigest = src.scopeDigest;
  }

  if (isPlainObject(src.coverage)) {
    const cov = src.coverage;
    const unsupportedFilesByExt = {};
    if (isPlainObject(cov.unsupportedFilesByExt)) {
      for (const [ext, count] of Object.entries(cov.unsupportedFilesByExt)) {
        const safeExt = SAFE_EXT_RE.test(ext) ? ext : '<other>';
        unsupportedFilesByExt[safeExt] = (unsupportedFilesByExt[safeExt] || 0) + sanitizeNonNegInt(count);
      }
    }
    const surfaces = {};
    if (isPlainObject(cov.surfaces)) {
      for (const [surface, count] of Object.entries(cov.surfaces)) {
        if (ALLOWED_SURFACES.has(surface)) {
          surfaces[surface] = sanitizeNonNegInt(count);
        }
      }
    }
    const seenSharedPaths = new Set();
    const sharedPathsCheckedElsewhere = [];
    if (out.platform !== 'web' && Array.isArray(cov.sharedPathsCheckedElsewhere)) {
      for (const p of cov.sharedPathsCheckedElsewhere) {
        if (isApprovedTrackedSharedPrefix(p, out.platform, allowedPaths) && !seenSharedPaths.has(p)) {
          seenSharedPaths.add(p);
          sharedPathsCheckedElsewhere.push(p);
        }
      }
    }
    const checks = isPlainObject(cov.checks) ? cov.checks : {};
    out.coverage = {
      trackedRepoTotal: sanitizeNonNegInt(cov.trackedRepoTotal),
      excludedInRoots: sanitizeNonNegInt(cov.excludedInRoots),
      eligibleFiles: sanitizeNonNegInt(cov.eligibleFiles),
      eligibleJsFiles: sanitizeNonNegInt(cov.eligibleJsFiles),
      projectedFiles: sanitizeNonNegInt(cov.projectedFiles),
      unsupportedFilesByExt,
      surfaces,
      sharedPathsCheckedElsewhere,
      checks: {
        blaLintProjection: {
          expected: sanitizeNonNegInt(checks.blaLintProjection?.expected),
          processed: sanitizeNonNegInt(checks.blaLintProjection?.processed),
        },
        plaintextSecret: {
          expected: sanitizeNonNegInt(checks.plaintextSecret?.expected),
          processed: sanitizeNonNegInt(checks.plaintextSecret?.processed),
          oversizedSyntaxAware: sanitizeNonNegInt(checks.plaintextSecret?.oversizedSyntaxAware),
        },
        laneIndependence: {
          expected: sanitizeNonNegInt(checks.laneIndependence?.expected),
          processed: sanitizeNonNegInt(checks.laneIndependence?.processed),
          oversizedWindowed: sanitizeNonNegInt(checks.laneIndependence?.oversizedWindowed),
        },
      },
    };
  }

  if (isPlainObject(src.blaLint)) {
    const bl = src.blaLint;
    const unreconciledBlockers = Array.isArray(bl.unreconciledBlockers)
      ? bl.unreconciledBlockers
          .filter(isPlainObject)
          .map((u) => ({
            gate: typeof u.gate === 'string' && ALLOWED_REPORT_GATES.has(u.gate) ? u.gate : 'bla-lint',
            path: sanitizePath(u.path, allowedPaths),
            findingCount: Number.isInteger(u.findingCount) && u.findingCount >= 0 ? u.findingCount : null,
            code: typeof u.code === 'string' && ALLOWED_FAILURE_CODES.has(u.code) ? u.code : 'unreconciled-bla-blocker',
          }))
      : [];
    out.blaLint = {
      schema: bl.schema === BLA_PACKAGING_SCHEMA ? BLA_PACKAGING_SCHEMA : null,
      intensity: bl.intensity === 'bankrupt' ? 'bankrupt' : null,
      exitCode: Number.isInteger(bl.exitCode) ? bl.exitCode : null,
      shouldRefuseBankrupt: typeof bl.shouldRefuseBankrupt === 'boolean' ? bl.shouldRefuseBankrupt : null,
      rawBlockingCount: sanitizeNonNegInt(bl.rawBlockingCount),
      reconciledBlockingCount: sanitizeNonNegInt(bl.reconciledBlockingCount),
      unreconciledBlockers,
    };
  }

  if (isPlainObject(src.advisory)) {
    const byRule = {};
    if (isPlainObject(src.advisory.byRule)) {
      for (const [rule, stats] of Object.entries(src.advisory.byRule)) {
        if (!KNOWN_BLA_RULES.has(rule) || !isPlainObject(stats)) continue;
        byRule[rule] = {
          originalSeverity:
            stats.originalSeverity === 'error' || stats.originalSeverity === 'warning'
              ? stats.originalSeverity
              : null,
          findings: sanitizeNonNegInt(stats.findings),
          files: sanitizeNonNegInt(stats.files),
        };
      }
    }
    out.advisory = {
      totalFindings: sanitizeNonNegInt(src.advisory.totalFindings),
      byRule,
    };
  }

  if (isPlainObject(src.reviewedBaseline)) {
    const rb = src.reviewedBaseline;
    out.reviewedBaseline = {
      activeEntries: sanitizeNonNegInt(rb.activeEntries),
      matchedEntries: sanitizeNonNegInt(rb.matchedEntries),
      mismatchedEntries: sanitizeNonNegInt(rb.mismatchedEntries),
      staleEntries: sanitizeNonNegInt(rb.staleEntries),
      scopeValidationErrors: sanitizeNonNegInt(rb.scopeValidationErrors),
    };
  }

  out.failures = Array.isArray(src.failures)
    ? src.failures.map((f) => sanitizeFailure(f, allowedPaths))
    : [];

  return out;
}

function validatePackagingFinding(item, { requireRefuse }) {
  if (!isPlainObject(item)) return null;
  if (typeof item.gate !== 'string' || !KNOWN_PACKAGING_GATES.has(item.gate)) return null;
  if (typeof item.relativePath !== 'string' || item.relativePath.length === 0) return null;
  const relPath = normalizePosix(item.relativePath);
  if (!isSafeRelativePosixPath(relPath)) return null;
  if (typeof item.path !== 'string' || item.path.length === 0) return null;
  if (typeof item.shouldRefuseBankrupt !== 'boolean') return null;
  if (requireRefuse && item.shouldRefuseBankrupt !== true) return null;
  const minCount = requireRefuse || item.shouldRefuseBankrupt ? 1 : 0;
  if (!Number.isInteger(item.findingCount) || item.findingCount < minCount) return null;
  return {
    gate: item.gate,
    relPath,
    shouldRefuseBankrupt: item.shouldRefuseBankrupt,
    findingCount: item.findingCount,
  };
}

// Pin the complete reviewed records, including owner, reviewer and expiry.
// CI independently checks committed Git objects before running repository code.
const REVIEWED_FINDINGS_SHA256 = '193b8efd971ef4f6904e6479b5ad9471011b2ed7c19191cda1a1905880c1ebcc';

export function runBlaCheck(options = {}) {
  const target = options.target;
  if (target !== 'web' && target !== 'mobile') {
    throw new Error('Usage: node tools/bla/check.mjs <web|mobile>');
  }

  const repoRoot = path.resolve(options.repoRoot || DEFAULT_REPO_ROOT);
  const scopePath = options.scopePath ? path.resolve(options.scopePath) : DEFAULT_SCOPE_PATH;
  const blaBinPath = options.blaBinPath ? path.resolve(options.blaBinPath) : DEFAULT_BLA_BIN;
  const nowDate = options.now ? new Date(options.now) : new Date();
  const nowMs = nowDate.getTime();
  if (!Number.isFinite(nowMs)) throw new Error('invalid now timestamp');

  const failures = [];

  // 1. Validate local pinned tool metadata & digests
  if (!existsSync(BLA_PKG_PATH)) {
    throw new Error('tools/bla/node_modules/bla-agents is not installed (run npm ci --prefix tools/bla --ignore-scripts)');
  }
  if (!existsSync(LOCK_PATH)) {
    throw new Error('tools/bla/package-lock.json is missing');
  }
  if (!existsSync(blaBinPath)) {
    throw new Error('BLA binary not found');
  }

  const blaPkg = JSON.parse(readFileSync(BLA_PKG_PATH, 'utf8'));
  const installedBlaVersion = String(blaPkg.version || '');
  const lockDigest = sha256Hex(readFileSync(LOCK_PATH));
  const commit = resolveGitCommit(repoRoot);
  const repoRealRoot = realpathSync(repoRoot);
  const trackedMap = enumerateTrackedAtHead(repoRoot);
  const checkedAtUtc = nowDate.toISOString().replace(/\.\d{3}Z$/, 'Z');

  let scopeRaw;
  let scope;
  try {
    scopeRaw = options.scopeConfig !== undefined ? JSON.stringify(options.scopeConfig) : readFileSync(scopePath, 'utf8');
    scope = options.scopeConfig !== undefined ? options.scopeConfig : JSON.parse(scopeRaw);
  } catch {
    const scopeDigest = typeof scopeRaw === 'string' ? sha256Hex(scopeRaw) : null;
    const report = sanitizeReport(
      {
        schema: CHECK_REPORT_SCHEMA,
        status: 'fail',
        platform: target,
        commit,
        checkedAtUtc,
        blaVersion: installedBlaVersion,
        lockDigest,
        scopeDigest,
        failures: [
          {
            code: 'invalid-scope-json',
            gate: 'scope-policy',
            rule: null,
            path: null,
            severity: 'error',
            reason: 'scope configuration could not be parsed as valid JSON',
          },
        ],
      },
      { allowedPaths: trackedMap },
    );
    return { ok: false, exitCode: 1, projectionDir: null, report };
  }

  const scopeDigest = sha256Hex(scopeRaw);

  // 2. Validate scope & reviewed baseline schema/expiry/integrity
  const { errors: scopeErrors, entriesByPlatform } = validateScopeConfig(scope, installedBlaVersion, nowMs, trackedMap);
  // An injected test scope must also have an independently supplied expectation.
  // File-backed scopes and the project checkout always use the fixed pin.
  const expectedDigest = options.scopeConfig !== undefined && repoRealRoot !== realpathSync(DEFAULT_REPO_ROOT)
    ? options.fixtureDigest ?? REVIEWED_FINDINGS_SHA256
    : REVIEWED_FINDINGS_SHA256;
  if (!Array.isArray(scope?.reviewedFindings)
      || sha256Hex(JSON.stringify(scope.reviewedFindings)) !== expectedDigest) {
    scopeErrors.push({
      code: 'untrusted-baseline', path: null, rule: null,
      reason: 'baseline does not match the reviewed exception set',
    });
  }
  for (const err of scopeErrors) {
    failures.push({
      code: err.code,
      gate: 'scope-policy',
      rule: err.rule || null,
      path: err.path || null,
      severity: 'error',
      reason: err.reason,
    });
  }

  const targetCfg = isPlainObject(scope) && isPlainObject(scope.targets) ? scope.targets[target] : null;
  if (!isPlainObject(targetCfg)) {
    failures.push({
      code: 'invalid-scope',
      gate: 'scope-policy',
      rule: null,
      path: null,
      severity: 'error',
      reason: 'target configuration is missing or invalid',
    });
  }
  if (!isPlainObject(targetCfg) || scopeErrors.some((err) =>
    err.code === 'unsafe-scan-coverage' || err.code === 'invalid-rule-policy' || err.code === 'untrusted-baseline')) {
    const report = sanitizeReport(
      {
        schema: CHECK_REPORT_SCHEMA,
        status: 'fail',
        platform: target,
        commit,
        checkedAtUtc,
        blaVersion: installedBlaVersion,
        lockDigest,
        scopeDigest,
        failures,
      },
      { allowedPaths: trackedMap },
    );
    return { ok: false, exitCode: 1, projectionDir: null, report };
  }

  const { isExcluded, isForbiddenSensitive } = buildExclusionMatchers(scope.excludes || {});

  const validatedSharedPathsCheckedElsewhere = [];
  if (target !== 'web' && Array.isArray(targetCfg.sharedPathsCheckedElsewhere)) {
    const allowedSet = APPROVED_SHARED_PATH_PREFIXES[target] || new Set();
    const seenTargetShared = new Set();
    let untrackedApprovedShared = false;
    for (const p of targetCfg.sharedPathsCheckedElsewhere) {
      if (typeof p !== 'string' || !allowedSet.has(p) || seenTargetShared.has(p)) continue;
      seenTargetShared.add(p);
      if (hasTrackedDirectoryPrefix(p, trackedMap)) {
        validatedSharedPathsCheckedElsewhere.push(p);
      } else {
        untrackedApprovedShared = true;
      }
    }
    if (untrackedApprovedShared) {
      failures.push({
        code: 'invalid-scope',
        gate: 'scope-policy',
        rule: null,
        path: null,
        severity: 'error',
        reason: 'sharedPathsCheckedElsewhere contains an unapproved or untracked directory prefix',
      });
    }
  }

  // 3. Enumerate & validate tracked regular files at HEAD
  const eligibleFileMap = new Map(); // relPath -> { relPath, absPath, buffer, source, sha256, isJs, isPackaging }
  const unsupportedFilesByExt = {};
  const excludedTrackedInRoots = [];

  function inspectAndAddFile(relPath, { allowOutsideRoot = false } = {}) {
    if (eligibleFileMap.has(relPath)) return true;
    const entry = trackedMap.get(relPath);
    if (!entry) return false;

    if (!isSafeRelativePosixPath(relPath)) {
      failures.push({ code: 'escaping-path', gate: 'inventory', rule: null, path: null, severity: 'error', reason: 'unsafe relative path in git tree' });
      return false;
    }
    if (entry.mode === '120000') {
      failures.push({ code: 'symlink-rejected', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'git symlink in shipping scope' });
      return false;
    }
    if (entry.mode === '160000') {
      failures.push({ code: 'submodule-in-scope', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'git submodule in shipping scope' });
      return false;
    }
    if (isForbiddenSensitive(relPath)) {
      failures.push({ code: 'forbidden-sensitive-file', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'dotenv, archive, credentials, or signing file inside shipping scope' });
      return false;
    }
    if (isExcluded(relPath)) {
      // Next.js discovers these entries even without an import from another module.
      if (target === 'web' && isExecutableAppEntry(relPath)) {
        failures.push({
          code: 'unsafe-scan-coverage', gate: 'scope-policy', rule: null, path: relPath,
          severity: 'error', reason: 'shipping entry point conflicts with scan exclusions',
        });
      }
      if (!allowOutsideRoot) excludedTrackedInRoots.push(relPath);
      return false;
    }

    const absPath = path.resolve(repoRoot, relPath);
    let file;
    try {
      file = readRepoFile(absPath, repoRealRoot);
    } catch (err) {
      file = { error: err.code === 'ELOOP' ? 'symlink-rejected' : 'unreadable-file' };
    }
    if (file.error) {
      failures.push({
        code: file.error, gate: 'inventory', rule: null, path: relPath, severity: 'error',
        reason: 'expected a readable regular file inside the repository',
      });
      return false;
    }
    const { buffer } = file;

    const isJs = JS_FAMILY_RE.test(relPath);
    const isPackaging = PACKAGING_EXTRA_RE.test(relPath);
    if (!isJs) {
      const ext = path.posix.extname(relPath).toLowerCase() || '<none>';
      unsupportedFilesByExt[ext] = (unsupportedFilesByExt[ext] || 0) + 1;
    }

    eligibleFileMap.set(relPath, {
      relPath,
      absPath,
      buffer,
      source: isJs ? buffer.toString('utf8') : null,
      sha256: sha256Hex(buffer),
      isJs,
      isPackaging,
    });
    return true;
  }

  for (const relPath of [...trackedMap.keys()].sort()) {
    if (!matchesTargetRoot(relPath, targetCfg)) continue;
    inspectAndAddFile(relPath);
  }

  // 4. Follow local imports (relative + configured jsconfig/tsconfig paths & baseUrl):
  //    - Fail if any shipped file imports an excluded test/fixture/mock file.
  //    - If followLocalImports=true, pull in shipped local source modules outside roots.
  const aliasConfigs = loadLocalAliasConfigs(repoRoot, repoRealRoot, target, trackedMap, failures);
  const importEdges = new Map();
  const useClientSet = new Set();
  const importQueue = [...eligibleFileMap.values()]
    .filter((f) => f.isJs && !DECLARATION_RE.test(f.relPath))
    .map((f) => f.relPath);
  const visitedImports = new Set(importQueue);

  while (importQueue.length > 0) {
    const curPath = importQueue.shift();
    const fileObj = eligibleFileMap.get(curPath);
    if (!fileObj || !fileObj.isJs || DECLARATION_RE.test(curPath)) continue;

    const { imports: specs, isUseClient } = inspectModuleSyntax(fileObj.source);
    if (isUseClient) useClientSet.add(curPath);
    const edges = [];
    for (const spec of specs) {
      const { escaping, resolved } = resolveLocalImport(curPath, spec, trackedMap, aliasConfigs);
      if (escaping) {
        failures.push({
          code: 'escaping-import',
          gate: 'import-graph',
          rule: null,
          path: curPath,
          severity: 'error',
          reason: 'local import escapes repository root',
        });
        continue;
      }
      if (!resolved) continue;
      if (isExcluded(resolved)) {
        failures.push({
          code: 'excluded-test-imported',
          gate: 'import-graph',
          rule: null,
          path: curPath,
          severity: 'error',
          reason: 'shipped module imports excluded path',
        });
        continue;
      }
      if (targetCfg.followLocalImports && JS_FAMILY_RE.test(resolved) && !DECLARATION_RE.test(resolved)) {
        if (!eligibleFileMap.has(resolved)) {
          inspectAndAddFile(resolved, { allowOutsideRoot: true });
        }
        if (eligibleFileMap.has(resolved) && !visitedImports.has(resolved)) {
          visitedImports.add(resolved);
          importQueue.push(resolved);
        }
      }
      if (eligibleFileMap.has(resolved)) {
        edges.push(resolved);
      }
    }
    importEdges.set(curPath, edges);
  }

  const eligibleJsFiles = [...eligibleFileMap.values()]
    .filter((f) => f.isJs)
    .map((f) => f.relPath)
    .sort();

  if (eligibleJsFiles.length === 0) {
    failures.push({
      code: 'empty-target-set',
      gate: 'inventory',
      rule: null,
      path: null,
      severity: 'error',
      reason: 'no eligible JS/TS/JSX files found for target',
    });
  }

  // Classify client vs server surfaces
  let surfaceByFile = new Map();
  let surfaceCounts;
  if (target === 'web') {
    const classified = classifyWebSurfaces(eligibleJsFiles, eligibleFileMap, importEdges, useClientSet);
    surfaceByFile = classified.surfaceByFile;
    surfaceCounts = classified.counts;
  } else {
    for (const p of eligibleJsFiles) surfaceByFile.set(p, 'mobile-client');
    surfaceCounts = { 'mobile-client': eligibleJsFiles.length };
  }

  // 5. Run complete per-file checks across 100% of eligible JS/TS/JSX files
  const hardFailSet = blockingRules(scope);
  const baselineEligible = new Set(scope.policy?.baselineEligibleRules?.[target] || []);
  const advisoryRules = new Set(scope.policy?.advisoryRules || []);
  const activeBaseline = entriesByPlatform[target] || new Map();

  const perFilePlaintext = new Map();
  const perFileLane = new Map();
  const filePolicyFailures = new Map(); // relPath -> number of blocking policy failures
  const matchedBaselineKeys = new Set();
  const advisoryStats = {};
  for (const r of advisoryRules) {
    if (KNOWN_BLA_RULES.has(r)) {
      advisoryStats[r] = { originalSeverity: null, findings: 0, files: 0 };
    }
  }

  let plaintextProcessed = 0;
  let plaintextOversizedCount = 0;
  let laneProcessed = 0;
  let laneOversizedCount = 0;
  let baselineMismatched = 0;

  function recordFileFailure(relPath, item) {
    failures.push({ ...item, path: relPath, surface: surfaceByFile.get(relPath) || null });
    filePolicyFailures.set(relPath, (filePolicyFailures.get(relPath) || 0) + 1);
  }

  function evaluateRuleMap(relPath, sha256, gateName, ruleMap, originalSeverityByRule) {
    for (const [rule, actualCount] of Object.entries(ruleMap)) {
      const origSev = originalSeverityByRule[rule] === 'warning' ? 'warning' : 'error';

      if (hardFailSet.has(rule) && KNOWN_BLA_RULES.has(rule)) {
        recordFileFailure(relPath, {
          code: 'hard-fail-rule',
          gate: gateName,
          rule,
          severity: origSev,
          actualCount,
          reason: 'hard-fail rule triggered',
        });
        continue;
      }

      if (advisoryRules.has(rule) && KNOWN_BLA_RULES.has(rule)) {
        advisoryStats[rule].originalSeverity = advisoryStats[rule].originalSeverity || origSev;
        advisoryStats[rule].findings += actualCount;
        advisoryStats[rule].files += 1;
        continue;
      }

      if (baselineEligible.has(rule) && KNOWN_BLA_RULES.has(rule)) {
        const key = `${relPath}|${rule}`;
        const entry = activeBaseline.get(key);
        if (!entry) {
          recordFileFailure(relPath, {
            code: 'unreviewed-finding',
            gate: gateName,
            rule,
            severity: origSev,
            actualCount,
            reason: 'unreviewed finding requires removal or independent security review',
          });
          continue;
        }
        if (entry.sha256 !== sha256) {
          baselineMismatched += 1;
          matchedBaselineKeys.add(key);
          recordFileFailure(relPath, {
            code: 'baseline-sha256-mismatch',
            gate: gateName,
            rule,
            severity: origSev,
            expectedCount: entry.count,
            actualCount,
            reason: 'file bytes changed since reviewed sha256 (even if finding count is unchanged)',
          });
          continue;
        }
        if (entry.count !== actualCount) {
          baselineMismatched += 1;
          matchedBaselineKeys.add(key);
          recordFileFailure(relPath, {
            code: 'baseline-count-mismatch',
            gate: gateName,
            rule,
            severity: origSev,
            expectedCount: entry.count,
            actualCount,
            reason: 'finding count does not match reviewed baseline count',
          });
          continue;
        }
        matchedBaselineKeys.add(key);
        continue;
      }

      // Unknown rule -> fail closed without echoing unknown rule name
      recordFileFailure(relPath, {
        code: 'unknown-rule',
        gate: gateName,
        rule: KNOWN_BLA_RULES.has(rule) ? rule : null,
        severity: origSev,
        actualCount,
        reason: 'unclassified scanner rule failed closed',
      });
    }
  }

  for (const relPath of eligibleJsFiles) {
    const fileObj = eligibleFileMap.get(relPath);
    try {
      const ptRes = runPlaintextCheckOnFile(fileObj.absPath, fileObj.source);
      perFilePlaintext.set(relPath, ptRes);
      plaintextProcessed += 1;
      if (ptRes.oversized) plaintextOversizedCount += 1;
      evaluateRuleMap(relPath, fileObj.sha256, 'plaintext-secret', ptRes.byRule, ptRes.originalSeverityByRule);
    } catch {
      recordFileFailure(relPath, {
        code: 'unhandled-oversized-input',
        gate: 'plaintext-secret',
        rule: null,
        severity: 'error',
        reason: 'per-file plaintext scan failed',
      });
    }

    try {
      const lnRes = runLaneCheckOnFile(fileObj.source);
      perFileLane.set(relPath, lnRes);
      laneProcessed += 1;
      if (lnRes.oversized) laneOversizedCount += 1;
      evaluateRuleMap(relPath, fileObj.sha256, 'lane-independence', lnRes.byRule, lnRes.originalSeverityByRule);
    } catch {
      recordFileFailure(relPath, {
        code: 'lane-scan-error',
        gate: 'lane-independence',
        rule: null,
        severity: 'error',
        reason: 'per-file lane scan failed',
      });
    }
  }

  if (plaintextProcessed !== eligibleJsFiles.length) {
    failures.push({
      code: 'incomplete-coverage',
      gate: 'plaintext-secret',
      rule: null,
      path: null,
      severity: 'error',
      reason: 'per-file scan coverage incomplete',
    });
  }
  if (laneProcessed !== eligibleJsFiles.length) {
    failures.push({
      code: 'incomplete-coverage',
      gate: 'lane-independence',
      rule: null,
      path: null,
      severity: 'error',
      reason: 'per-file scan coverage incomplete',
    });
  }

  // Check for stale baseline entries on active platform (file removed, out of scope, or finding resolved)
  let staleCount = 0;
  for (const [key, entry] of activeBaseline.entries()) {
    if (!matchedBaselineKeys.has(key)) {
      staleCount += 1;
      failures.push({
        code: 'stale-baseline-entry',
        gate: 'scope-policy',
        rule: KNOWN_BLA_RULES.has(entry.rule) ? entry.rule : null,
        path: trackedMap.has(entry.path) ? entry.path : null,
        severity: 'error',
        reason: 'reviewed baseline entry no longer matches any finding in scope; remove resolved entry',
      });
    }
  }

  // 6. Project disposable CI-only directory and run `bla lint <projection> --intensity bankrupt --json`
  const projectedFiles = [...eligibleFileMap.values()]
    .filter((f) => f.isJs || f.isPackaging)
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  const projectionDir = mkdtempSync(path.join(tmpdir(), 'veyrnox-bla-proj-'));
  const projectionRealRoot = realpathSync(projectionDir);
  const blaLintSummary = {
    schema: null,
    intensity: null,
    exitCode: null,
    shouldRefuseBankrupt: null,
    rawBlockingCount: 0,
    reconciledBlockingCount: 0,
    unreconciledBlockers: [],
  };

  try {
    for (const f of projectedFiles) {
      const dest = path.join(projectionDir, f.relPath);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, f.buffer, { flag: 'wx' });
    }

    const cliRun = spawnSync(blaBinPath, ['lint', projectionDir, '--intensity', 'bankrupt', '--json'], {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 120_000,
    });

    if (cliRun.error || cliRun.signal) {
      failures.push({
        code: 'tool-execution-error',
        gate: 'bla-lint',
        rule: null,
        path: null,
        severity: 'error',
        reason: cliRun.error ? 'failed to spawn bla CLI binary' : 'bla CLI terminated by signal',
      });
    } else if (cliRun.status !== 0 && cliRun.status !== 2) {
      blaLintSummary.exitCode = cliRun.status;
      failures.push({
        code: 'tool-execution-error',
        gate: 'bla-lint',
        rule: null,
        path: null,
        severity: 'error',
        reason: 'bla lint exited with unexpected status',
      });
    } else {
      blaLintSummary.exitCode = cliRun.status;
      let parsed;
      let parsedOk = false;
      try {
        parsed = JSON.parse(cliRun.stdout);
        parsedOk = true;
      } catch {
        failures.push({
          code: 'invalid-json-output',
          gate: 'bla-lint',
          rule: null,
          path: null,
          severity: 'error',
          reason: 'bla lint stdout is not valid JSON',
        });
      }

      if (parsedOk) {
        if (!isPlainObject(parsed)) {
          failures.push({
            code: 'invalid-bla-report-schema',
            gate: 'bla-lint',
            rule: null,
            path: null,
            severity: 'error',
            reason: 'bla lint report failed schema, intensity, or finding validation',
          });
        } else {
          // Never copy untrusted strings; only emit known validated schema/intensity tokens
          blaLintSummary.schema = parsed.schema === BLA_PACKAGING_SCHEMA ? BLA_PACKAGING_SCHEMA : null;
          blaLintSummary.intensity = parsed.intensity === 'bankrupt' ? 'bankrupt' : null;
          blaLintSummary.shouldRefuseBankrupt =
            typeof parsed.shouldRefuseBankrupt === 'boolean' ? parsed.shouldRefuseBankrupt : null;

          const validTopLevel =
            parsed.schema === BLA_PACKAGING_SCHEMA &&
            parsed.intensity === 'bankrupt' &&
            typeof parsed.shouldRefuseBankrupt === 'boolean' &&
            Array.isArray(parsed.blocking) &&
            Array.isArray(parsed.findings);

          if (!validTopLevel) {
            failures.push({
              code: 'invalid-bla-report-schema',
              gate: 'bla-lint',
              rule: null,
              path: null,
              severity: 'error',
              reason: 'bla lint report failed schema, intensity, or finding validation',
            });
          } else {
            // Strictly validate every member of findings[] and blocking[]
            const validatedFindings = [];
            const validatedBlocking = [];
            let membersValid = true;

            for (const item of parsed.findings) {
              const v = validatePackagingFinding(item, { requireRefuse: false });
              if (!v) {
                membersValid = false;
                break;
              }
              validatedFindings.push(v);
            }

            if (membersValid) {
              for (const item of parsed.blocking) {
                const v = validatePackagingFinding(item, { requireRefuse: true });
                if (!v) {
                  membersValid = false;
                  break;
                }
                validatedBlocking.push(v);
              }
            }

            if (!membersValid) {
              failures.push({
                code: 'invalid-bla-report-schema',
                gate: 'bla-lint',
                rule: null,
                path: null,
                severity: 'error',
                reason: 'bla lint report failed schema, intensity, or finding validation',
              });
            } else {
              blaLintSummary.rawBlockingCount = validatedBlocking.length;

              const exitMatchesRefusal =
                (cliRun.status === 0 && parsed.shouldRefuseBankrupt === false && validatedBlocking.length === 0) ||
                (cliRun.status === 2 && parsed.shouldRefuseBankrupt === true && validatedBlocking.length > 0);

              if (!exitMatchesRefusal) {
                failures.push({
                  code: 'inconsistent-cli-exit',
                  gate: 'bla-lint',
                  rule: null,
                  path: null,
                  severity: 'error',
                  reason: 'bla lint exit code disagrees with refusal state or blocking count',
                });
              }

              // Build unique key maps & enforce exact bidirectional refusal/blocking correspondence
              const findingsMap = new Map();
              const blockingMap = new Map();
              let duplicateFound = false;

              for (const f of validatedFindings) {
                const k = `${f.gate}|${f.relPath}`;
                if (findingsMap.has(k)) {
                  duplicateFound = true;
                  break;
                }
                findingsMap.set(k, f);
              }
              if (!duplicateFound) {
                for (const b of validatedBlocking) {
                  const k = `${b.gate}|${b.relPath}`;
                  if (blockingMap.has(k)) {
                    duplicateFound = true;
                    break;
                  }
                  blockingMap.set(k, b);
                }
              }

              if (duplicateFound) {
                failures.push({
                  code: 'inconsistent-bla-report',
                  gate: 'bla-lint',
                  rule: null,
                  path: null,
                  severity: 'error',
                  reason: 'bla lint findings and blocking arrays are inconsistent',
                });
              }

              // Forward: every refusing finding in findings[] must match blocking[] with exact findingCount
              let refusingFindingsCount = 0;
              for (const [k, f] of findingsMap.entries()) {
                if (!f.shouldRefuseBankrupt) continue;
                refusingFindingsCount += 1;
                const b = blockingMap.get(k);
                if (!b || b.findingCount !== f.findingCount) {
                  failures.push({
                    code: 'inconsistent-bla-report',
                    gate: f.gate,
                    rule: null,
                    path: trackedMap.has(f.relPath) ? f.relPath : null,
                    severity: 'error',
                    reason: 'bla lint findings and blocking arrays are inconsistent',
                  });
                }
              }

              // Backward: every blocker in blocking[] must exist in findings[] with shouldRefuseBankrupt=true and exact findingCount
              for (const [k, b] of blockingMap.entries()) {
                const f = findingsMap.get(k);
                if (!f || f.shouldRefuseBankrupt !== true || f.findingCount !== b.findingCount) {
                  failures.push({
                    code: 'inconsistent-bla-report',
                    gate: b.gate,
                    rule: null,
                    path: trackedMap.has(b.relPath) ? b.relPath : null,
                    severity: 'error',
                    reason: 'bla lint findings and blocking arrays are inconsistent',
                  });
                }
              }

              if (refusingFindingsCount !== validatedBlocking.length) {
                failures.push({
                  code: 'inconsistent-bla-report',
                  gate: 'bla-lint',
                  rule: null,
                  path: null,
                  severity: 'error',
                  reason: 'bla lint findings and blocking arrays are inconsistent',
                });
              }

              // Reconcile every validated blocker against complete per-file results
              for (const blocker of validatedBlocking) {
                const { gate, relPath, findingCount } = blocker;
                const safeInventoryPath = trackedMap.has(relPath) ? relPath : null;

                if (gate !== 'plaintext-secret' && gate !== 'lane-independence') {
                  blaLintSummary.unreconciledBlockers.push({
                    gate,
                    path: safeInventoryPath,
                    findingCount,
                    code: 'structural-packaging-refusal',
                  });
                  failures.push({
                    code: 'structural-packaging-refusal',
                    gate,
                    rule: gate,
                    path: safeInventoryPath,
                    severity: 'error',
                    actualCount: findingCount,
                    reason: 'bla lint structural packaging refusal',
                  });
                  continue;
                }

                const fileObj = eligibleFileMap.get(relPath);
                const projFilePath = path.join(projectionDir, relPath);
                let projInsideRoot = false;
                if (fileObj && existsSync(projFilePath)) {
                  try {
                    const realProjFile = realpathSync(projFilePath);
                    projInsideRoot =
                      realProjFile !== projectionRealRoot &&
                      realProjFile.startsWith(`${projectionRealRoot}${path.sep}`);
                  } catch {
                    projInsideRoot = false;
                  }
                }

                if (!fileObj || !projInsideRoot) {
                  blaLintSummary.unreconciledBlockers.push({
                    gate,
                    path: safeInventoryPath,
                    findingCount,
                    code: 'unreconciled-bla-blocker',
                  });
                  failures.push({
                    code: 'unreconciled-bla-blocker',
                    gate,
                    rule: null,
                    path: safeInventoryPath,
                    severity: 'error',
                    reason: 'blocker path missing from reconciled per-file inventory',
                  });
                  continue;
                }

                const projSha256 = sha256Hex(readFileSync(projFilePath));
                if (projSha256 !== fileObj.sha256) {
                  blaLintSummary.unreconciledBlockers.push({
                    gate,
                    path: relPath,
                    findingCount,
                    code: 'unreconciled-bla-blocker',
                  });
                  failures.push({
                    code: 'unreconciled-bla-blocker',
                    gate,
                    rule: null,
                    path: relPath,
                    severity: 'error',
                    reason: 'projected file bytes differ from per-file scanned sha256',
                  });
                  continue;
                }

                const perFileRes = gate === 'plaintext-secret' ? perFilePlaintext.get(relPath) : perFileLane.get(relPath);
                const expectedCountForBla = perFileRes ? perFileRes.firstWindowFindings : -1;
                const countMatches =
                  perFileRes &&
                  findingCount >= 1 &&
                  expectedCountForBla >= 1 &&
                  findingCount === expectedCountForBla &&
                  findingCount <= perFileRes.totalFindings;

                if (!countMatches) {
                  blaLintSummary.unreconciledBlockers.push({
                    gate,
                    path: relPath,
                    findingCount,
                    code: 'unreconciled-bla-blocker',
                  });
                  failures.push({
                    code: 'unreconciled-bla-blocker',
                    gate,
                    rule: null,
                    path: relPath,
                    severity: 'error',
                    expectedCount: expectedCountForBla >= 0 ? expectedCountForBla : undefined,
                    actualCount: findingCount,
                    reason: 'bla lint findingCount mismatches per-file count',
                  });
                  continue;
                }

                // Every constituent finding in this file must have passed policy (advisory or exact current reviewed match)
                if ((filePolicyFailures.get(relPath) || 0) > 0) {
                  blaLintSummary.unreconciledBlockers.push({
                    gate,
                    path: relPath,
                    findingCount,
                    code: 'unreconciled-bla-blocker',
                  });
                  failures.push({
                    code: 'unreconciled-bla-blocker',
                    gate,
                    rule: null,
                    path: relPath,
                    severity: 'error',
                    actualCount: findingCount,
                    reason: 'constituent finding failed per-file policy (hard-fail, unreviewed, or baseline mismatch)',
                  });
                  continue;
                }

                blaLintSummary.reconciledBlockingCount += 1;
              }
            }
          }
        }
      }
    }
  } finally {
    rmSync(projectionDir, { recursive: true, force: true });
  }

  const totalAdvisoryFindings = Object.values(advisoryStats).reduce((sum, s) => sum + s.findings, 0);

  const report = sanitizeReport(
    {
      schema: CHECK_REPORT_SCHEMA,
      status: failures.length === 0 ? 'pass' : 'fail',
      platform: target,
      commit,
      checkedAtUtc,
      blaVersion: installedBlaVersion,
      lockDigest,
      scopeDigest,
      coverage: {
        trackedRepoTotal: trackedMap.size,
        excludedInRoots: excludedTrackedInRoots.length,
        eligibleFiles: eligibleFileMap.size,
        eligibleJsFiles: eligibleJsFiles.length,
        projectedFiles: projectedFiles.length,
        unsupportedFilesByExt,
        surfaces: surfaceCounts,
        sharedPathsCheckedElsewhere: validatedSharedPathsCheckedElsewhere,
        checks: {
          blaLintProjection: {
            expected: projectedFiles.length,
            processed: projectedFiles.length,
          },
          plaintextSecret: {
            expected: eligibleJsFiles.length,
            processed: plaintextProcessed,
            oversizedSyntaxAware: plaintextOversizedCount,
          },
          laneIndependence: {
            expected: eligibleJsFiles.length,
            processed: laneProcessed,
            oversizedWindowed: laneOversizedCount,
          },
        },
      },
      blaLint: blaLintSummary,
      advisory: {
        totalFindings: totalAdvisoryFindings,
        byRule: advisoryStats,
      },
      reviewedBaseline: {
        activeEntries: activeBaseline.size,
        matchedEntries: matchedBaselineKeys.size - baselineMismatched,
        mismatchedEntries: baselineMismatched,
        staleEntries: staleCount,
        scopeValidationErrors: scopeErrors.length,
      },
      failures,
    },
    { allowedPaths: trackedMap },
  );

  return {
    ok: failures.length === 0,
    exitCode: failures.length === 0 ? 0 : 1,
    projectionDir,
    report,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rawTarget = process.argv[2];
  const safeTarget = rawTarget === 'web' || rawTarget === 'mobile' ? rawTarget : null;
  try {
    const result = runBlaCheck({ target: rawTarget });
    process.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`);
    process.exit(result.exitCode);
  } catch {
    const safeError = sanitizeReport({
      schema: CHECK_REPORT_SCHEMA,
      status: 'fail',
      platform: safeTarget,
      failures: [
        {
          code: 'runner-error',
          gate: 'runner',
          rule: null,
          path: null,
          severity: 'error',
          reason: 'runner failed closed',
        },
      ],
    });
    process.stdout.write(`${JSON.stringify(safeError, null, 2)}\n`);
    process.exit(1);
  }
}
