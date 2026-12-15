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
  copyFileSync,
  existsSync,
  lstatSync,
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
  lintLaneIndependenceFile,
  lintPlaintextSecretsFile,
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
const STRICT_UTC_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const GLOB_CHAR_RE = /[*?{}]|\[[^\]]*(?:-|!|\^)[^\]]*\]/;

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

const FORBIDDEN_OUTPUT_KEYS = new Set([
  'literal',
  'evidence',
  'excerpt',
  'snippet',
  'source',
  'refuseMessage',
  'oneLineAdvice',
  'remediationRecipe',
  'sourceRefactorRecipe',
  'rawStdout',
  'rawStderr',
]);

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

function buildExclusionMatchers(excludes) {
  const segSet = new Set(excludes.pathSegments || []);
  const globRes = (excludes.fileGlobs || []).map(compileFileGlob);
  const forbiddenSegSet = new Set((excludes.forbiddenPathSegments || []).map((s) => s.toLowerCase()));
  const forbiddenBaseRes = (excludes.forbiddenBasenames || []).map(compileFileGlob);
  const forbiddenExtSet = new Set((excludes.forbiddenExtensions || []).map((e) => e.toLowerCase()));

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
    return ext.length > 0 && forbiddenExtSet.has(ext);
  }

  return { isExcluded, isForbiddenSensitive };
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
  const relativeImports = [];
  let firstStringDirective = null;
  let sawAnyToken = false;
  let i = 0;
  let prevTokenKind = 'start'; // 'exprEnd' | 'start' | 'op' | 'kw'
  let prevIdent = '';
  let importExpect = null; // null | 'spec' | 'callParen' | 'callSpec'
  const templateBraceDepths = [];

  function canStartRegex() {
    if (prevTokenKind === 'start' || prevTokenKind === 'op') return true;
    if (prevTokenKind === 'kw' && REGEX_PREV_KEYWORDS.has(prevIdent)) return true;
    return false;
  }

  function unquoteSimpleString(raw) {
    return raw.slice(1, -1);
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
          if (val.startsWith('.')) relativeImports.push(val);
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

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v') {
      i += 1;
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
      } else {
        importExpect = null;
      }
    }
    prevTokenKind = ch === ')' || ch === ']' || ch === '}' ? 'exprEnd' : 'op';
    prevIdent = '';
    i += 1;
  }

  return {
    literals,
    relativeImports: [...new Set(relativeImports)],
    isUseClient: firstStringDirective === 'use client',
  };
}

/**
 * Partition an oversized (>800k char) JS/TS/JSX source into syntax-aware chunks
 * of complete string/template literals, each <= maxChunkChars.
 * Throws if any single literal exceeds maxChunkChars or syntax cannot be closed.
 */
export function extractOversizedLiteralChunks(source, maxChunkChars = PLAINTEXT_CHUNK_MAX_CHARS) {
  const { literals } = lexJsSource(source, { extractLiterals: true });
  const chunks = [];
  let current = [];
  let currentLen = 0;

  for (const lit of literals) {
    if (lit.length > maxChunkChars) {
      throw new Error(`oversized-single-literal:${lit.length}`);
    }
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

function resolveRelativeTracked(fromRelPath, specifier, trackedMap) {
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromRelPath), specifier));
  if (!isSafeRelativePosixPath(joined)) return { escaping: true, resolved: joined };
  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = `${joined}${suffix}`;
    if (trackedMap.has(candidate)) {
      return { escaping: false, resolved: candidate };
    }
  }
  return { escaping: false, resolved: null };
}

function runPlaintextCheckOnFile(absPath, source) {
  if (source.length <= PLAINTEXT_CAP_CHARS) {
    const rep = lintPlaintextSecretsFile(absPath);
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

  // >800,000 chars: syntax-aware complete literal chunking using exported lintPlaintextSecretsSource
  const chunks = extractOversizedLiteralChunks(source, PLAINTEXT_CHUNK_MAX_CHARS);
  const seenKeys = new Set();
  const byRule = {};
  const originalSeverityByRule = {};
  let totalFindings = 0;

  for (const chunk of chunks) {
    const rep = lintPlaintextSecretsSource(chunk, { path: absPath });
    for (const f of rep.findings) {
      const dedupKey = `${f.id}:${sha256Hex(String(f.literal ?? f.evidence ?? ''))}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      byRule[f.id] = (byRule[f.id] || 0) + 1;
      originalSeverityByRule[f.id] = f.severity;
      totalFindings += 1;
    }
  }

  // Exact count BLA's own 800k-capped lintPlaintextSecretsFile sees (for bla lint reconciliation)
  const firstWindowRep = lintPlaintextSecretsFile(absPath);
  return {
    oversized: true,
    totalFindings,
    firstWindowFindings: firstWindowRep.findings.length,
    byRule,
    originalSeverityByRule,
  };
}

function runLaneCheckOnFile(absPath, source) {
  if (source.length <= LANE_CAP_CHARS) {
    const rep = lintLaneIndependenceFile(absPath);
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

  const firstWindowRep = lintLaneIndependenceFile(absPath);
  const totalFindings = Object.values(byRule).reduce((sum, n) => sum + n, 0);
  return {
    oversized: true,
    totalFindings,
    firstWindowFindings: firstWindowRep.findings.length,
    byRule,
    originalSeverityByRule,
  };
}

export function validateScopeConfig(scope, installedBlaVersion, nowMs) {
  const errors = [];
  if (!scope || typeof scope !== 'object') {
    return { errors: [{ code: 'invalid-scope', reason: 'scope.json must be an object' }], activeEntries: new Map() };
  }
  if (scope.schema !== 'veyrnox-bla-scope/v1') {
    errors.push({ code: 'invalid-scope', reason: 'unexpected scope schema' });
  }
  if (scope.blaVersion !== installedBlaVersion) {
    errors.push({
      code: 'bla-version-mismatch',
      reason: `scope blaVersion (${scope.blaVersion}) does not match installed bla-agents (${installedBlaVersion})`,
    });
  }
  const maxDays = Number(scope.maxReviewWindowDays);
  if (!Number.isFinite(maxDays) || maxDays <= 0 || maxDays > 30) {
    errors.push({ code: 'invalid-scope', reason: 'maxReviewWindowDays must be between 1 and 30' });
  }

  const maxWindowMs = Math.min(maxDays || 30, 30) * 24 * 60 * 60 * 1000;
  const hardFailSet = new Set([
    ...(scope.policy?.hardFailRules?.plaintext || []),
    ...(scope.policy?.hardFailRules?.lane || []),
  ]);
  const advisorySet = new Set(scope.policy?.advisoryRules || []);
  const eligibleByPlatform = {
    web: new Set(scope.policy?.baselineEligibleRules?.web || []),
    mobile: new Set(scope.policy?.baselineEligibleRules?.mobile || []),
  };
  const pathRestrictions = scope.policy?.baselinePathRestrictions || {};

  const seenKeys = new Set();
  const entriesByPlatform = { web: new Map(), mobile: new Map() };

  if (!Array.isArray(scope.reviewedFindings)) {
    errors.push({ code: 'invalid-scope', reason: 'reviewedFindings must be an array' });
    return { errors, entriesByPlatform };
  }

  for (let idx = 0; idx < scope.reviewedFindings.length; idx += 1) {
    const entry = scope.reviewedFindings[idx];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push({ code: 'malformed-baseline-entry', reason: `reviewedFindings[${idx}] is not an object` });
      continue;
    }

    const keys = Object.keys(entry);
    const missingKeys = [...ALLOWED_BASELINE_KEYS].filter((k) => !(k in entry));
    const extraKeys = keys.filter((k) => !ALLOWED_BASELINE_KEYS.has(k));
    if (missingKeys.length > 0 || extraKeys.length > 0) {
      errors.push({
        code: 'malformed-baseline-entry',
        path: typeof entry.path === 'string' ? entry.path : undefined,
        rule: typeof entry.rule === 'string' ? entry.rule : undefined,
        reason: `invalid keys (missing: ${missingKeys.join(',') || 'none'}; extra: ${extraKeys.join(',') || 'none'})`,
      });
      continue;
    }

    const { platform, path: relPath, rule, blaVersion, sha256, count, rationale, owner, reviewer, expiresAt } = entry;
    if (platform !== 'web' && platform !== 'mobile') {
      errors.push({ code: 'malformed-baseline-entry', path: relPath, rule, reason: 'invalid platform' });
      continue;
    }
    if (!isSafeRelativePosixPath(relPath) || GLOB_CHAR_RE.test(relPath)) {
      errors.push({ code: 'malformed-baseline-entry', path: String(relPath), rule, reason: 'path must be normalized relative path without globs' });
      continue;
    }
    if (typeof rule !== 'string' || !eligibleByPlatform[platform].has(rule)) {
      errors.push({
        code: 'disallowed-baseline-rule',
        path: relPath,
        rule: String(rule),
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
        path: relPath,
        rule,
        reason: `path is not eligible for ${restrictionKey} baseline`,
      });
      continue;
    }

    if (blaVersion !== installedBlaVersion) {
      errors.push({ code: 'baseline-version-mismatch', path: relPath, rule, reason: 'blaVersion does not match installed version' });
      continue;
    }
    if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) {
      errors.push({ code: 'malformed-baseline-entry', path: relPath, rule, reason: 'sha256 must be 64 lowercase hex characters' });
      continue;
    }
    if (!Number.isInteger(count) || count < 1) {
      errors.push({ code: 'malformed-baseline-entry', path: relPath, rule, reason: 'count must be a positive integer' });
      continue;
    }
    if (typeof rationale !== 'string' || rationale.trim().length < 10) {
      errors.push({ code: 'malformed-baseline-entry', path: relPath, rule, reason: 'rationale must be a concise non-empty explanation' });
      continue;
    }
    if (typeof owner !== 'string' || owner.trim().length === 0) {
      errors.push({ code: 'malformed-baseline-entry', path: relPath, rule, reason: 'owner is required' });
      continue;
    }
    if (typeof reviewer !== 'string' || reviewer.trim().length === 0) {
      errors.push({ code: 'malformed-baseline-entry', path: relPath, rule, reason: 'reviewer is required' });
      continue;
    }
    if (reviewer.trim().toLowerCase() === owner.trim().toLowerCase()) {
      errors.push({ code: 'baseline-self-approval', path: relPath, rule, reason: 'reviewer must be independent of owner' });
      continue;
    }
    if (typeof expiresAt !== 'string' || !STRICT_UTC_ISO_RE.test(expiresAt)) {
      errors.push({ code: 'malformed-baseline-entry', path: relPath, rule, reason: 'expiresAt must be strict UTC ISO-8601 (YYYY-MM-DDTHH:MM:SSZ)' });
      continue;
    }
    const expMs = Date.parse(expiresAt);
    if (!Number.isFinite(expMs)) {
      errors.push({ code: 'malformed-baseline-entry', path: relPath, rule, reason: 'expiresAt is not a valid date' });
      continue;
    }
    if (expMs <= nowMs) {
      errors.push({ code: 'expired-baseline-entry', path: relPath, rule, reason: `baseline expired at ${expiresAt}` });
      continue;
    }
    if (expMs > nowMs + maxWindowMs) {
      errors.push({ code: 'baseline-expiry-exceeds-window', path: relPath, rule, reason: `expiresAt exceeds ${maxDays}-day ceiling` });
      continue;
    }

    const dedupKey = `${platform}|${relPath}|${rule}`;
    if (seenKeys.has(dedupKey)) {
      errors.push({ code: 'duplicate-baseline-entry', path: relPath, rule, reason: 'duplicate (platform, path, rule) entry' });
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

export function sanitizeReport(obj) {
  function walk(val) {
    if (Array.isArray(val)) return val.map(walk);
    if (val && typeof val === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (FORBIDDEN_OUTPUT_KEYS.has(k)) continue;
        out[k] = walk(v);
      }
      return out;
    }
    return val;
  }
  return walk(obj);
}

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
    throw new Error(`BLA binary not found at ${blaBinPath}`);
  }

  const blaPkg = JSON.parse(readFileSync(BLA_PKG_PATH, 'utf8'));
  const installedBlaVersion = String(blaPkg.version || '');
  const lockDigest = sha256Hex(readFileSync(LOCK_PATH));
  const scopeRaw = options.scopeConfig ? JSON.stringify(options.scopeConfig) : readFileSync(scopePath, 'utf8');
  const scopeDigest = sha256Hex(scopeRaw);
  const scope = options.scopeConfig || JSON.parse(scopeRaw);
  const commit = resolveGitCommit(repoRoot);

  // 2. Validate scope & reviewed baseline schema/expiry/integrity
  const { errors: scopeErrors, entriesByPlatform } = validateScopeConfig(scope, installedBlaVersion, nowMs);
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

  const targetCfg = scope.targets?.[target];
  if (!targetCfg) {
    throw new Error(`Target "${target}" is not defined in scope.json`);
  }

  const { isExcluded, isForbiddenSensitive } = buildExclusionMatchers(scope.excludes || {});
  const repoRealRoot = realpathSync(repoRoot);
  const trackedMap = enumerateTrackedAtHead(repoRoot);

  // 3. Enumerate & validate tracked regular files at HEAD
  const eligibleFileMap = new Map(); // relPath -> { relPath, absPath, buffer, source, sha256, isJs, isPackaging }
  const unsupportedFilesByExt = {};
  const excludedTrackedInRoots = [];

  function inspectAndAddFile(relPath, { allowOutsideRoot = false } = {}) {
    if (eligibleFileMap.has(relPath)) return true;
    const entry = trackedMap.get(relPath);
    if (!entry) return false;

    if (!isSafeRelativePosixPath(relPath)) {
      failures.push({ code: 'escaping-path', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'unsafe relative path in git tree' });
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
      if (!allowOutsideRoot) excludedTrackedInRoots.push(relPath);
      return false;
    }

    const absPath = path.resolve(repoRoot, relPath);
    let st;
    try {
      st = lstatSync(absPath);
    } catch {
      failures.push({ code: 'unreadable-file', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'tracked file missing or unreadable on disk' });
      return false;
    }
    if (st.isSymbolicLink()) {
      failures.push({ code: 'symlink-rejected', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'filesystem symlink in shipping scope' });
      return false;
    }
    if (!st.isFile()) {
      failures.push({ code: 'non-regular-file', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'non-regular file in shipping scope' });
      return false;
    }

    const realAbs = realpathSync(absPath);
    if (realAbs !== repoRealRoot && !realAbs.startsWith(`${repoRealRoot}${path.sep}`)) {
      failures.push({ code: 'escaping-path', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'resolved realpath escapes repository root' });
      return false;
    }

    let buffer;
    try {
      buffer = readFileSync(absPath);
    } catch {
      failures.push({ code: 'unreadable-file', gate: 'inventory', rule: null, path: relPath, severity: 'error', reason: 'failed to read file bytes' });
      return false;
    }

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

  // 4. Follow local imports from JS/TS/JSX files:
  //    - Fail if any shipped file imports an excluded test/fixture/mock file.
  //    - If followLocalImports=true, pull in shipped local source modules outside roots.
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

    const { relativeImports: specs, isUseClient } = inspectModuleSyntax(fileObj.source);
    if (isUseClient) useClientSet.add(curPath);
    const edges = [];
    for (const spec of specs) {
      const { escaping, resolved } = resolveRelativeTracked(curPath, spec, trackedMap);
      if (escaping) {
        failures.push({
          code: 'escaping-import',
          gate: 'import-graph',
          rule: null,
          path: curPath,
          severity: 'error',
          reason: 'relative import escapes repository root',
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
          reason: `shipped module imports excluded path ${resolved}`,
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
      reason: `no eligible JS/TS/JSX files found for target "${target}"`,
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
  const hardFailPlaintext = new Set(scope.policy?.hardFailRules?.plaintext || []);
  const hardFailLane = new Set(scope.policy?.hardFailRules?.lane || []);
  const baselineEligible = new Set(scope.policy?.baselineEligibleRules?.[target] || []);
  const advisoryRules = new Set(scope.policy?.advisoryRules || []);
  const activeBaseline = entriesByPlatform[target] || new Map();

  const perFilePlaintext = new Map();
  const perFileLane = new Map();
  const filePolicyFailures = new Map(); // relPath -> number of blocking policy failures
  const matchedBaselineKeys = new Set();
  const advisoryStats = {};
  for (const r of advisoryRules) {
    advisoryStats[r] = { originalSeverity: null, findings: 0, files: 0 };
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

  function evaluateRuleMap(relPath, sha256, gateName, ruleMap, originalSeverityByRule, hardFailSet) {
    for (const [rule, actualCount] of Object.entries(ruleMap)) {
      const origSev = originalSeverityByRule[rule] || 'error';

      if (hardFailSet.has(rule)) {
        recordFileFailure(relPath, {
          code: 'hard-fail-rule',
          gate: gateName,
          rule,
          severity: origSev,
          actualCount,
          reason: `hard-fail rule ${rule} triggered`,
        });
        continue;
      }

      if (advisoryRules.has(rule)) {
        advisoryStats[rule].originalSeverity = advisoryStats[rule].originalSeverity || origSev;
        advisoryStats[rule].findings += actualCount;
        advisoryStats[rule].files += 1;
        continue;
      }

      if (baselineEligible.has(rule)) {
        const key = `${relPath}|${rule}`;
        const entry = activeBaseline.get(key);
        if (!entry) {
          recordFileFailure(relPath, {
            code: 'unreviewed-finding',
            gate: gateName,
            rule,
            severity: origSev,
            actualCount,
            reason: `unreviewed ${rule} finding requires removal or independent Security Engineer review`,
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
            reason: `finding count (${actualCount}) does not match reviewed count (${entry.count})`,
          });
          continue;
        }
        matchedBaselineKeys.add(key);
        continue;
      }

      // Unknown rule -> fail closed
      recordFileFailure(relPath, {
        code: 'unknown-rule',
        gate: gateName,
        rule,
        severity: origSev,
        actualCount,
        reason: `unclassified BLA rule ${rule} failed closed`,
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
      evaluateRuleMap(relPath, fileObj.sha256, 'plaintext-secret', ptRes.byRule, ptRes.originalSeverityByRule, hardFailPlaintext);
    } catch (err) {
      recordFileFailure(relPath, {
        code: 'unhandled-oversized-input',
        gate: 'plaintext-secret',
        rule: null,
        severity: 'error',
        reason: `per-file plaintext scan failed: ${err.message}`,
      });
    }

    try {
      const lnRes = runLaneCheckOnFile(fileObj.absPath, fileObj.source);
      perFileLane.set(relPath, lnRes);
      laneProcessed += 1;
      if (lnRes.oversized) laneOversizedCount += 1;
      evaluateRuleMap(relPath, fileObj.sha256, 'lane-independence', lnRes.byRule, lnRes.originalSeverityByRule, hardFailLane);
    } catch (err) {
      recordFileFailure(relPath, {
        code: 'lane-scan-error',
        gate: 'lane-independence',
        rule: null,
        severity: 'error',
        reason: `per-file lane scan failed: ${err.message}`,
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
      reason: `processed ${plaintextProcessed} of ${eligibleJsFiles.length} files`,
    });
  }
  if (laneProcessed !== eligibleJsFiles.length) {
    failures.push({
      code: 'incomplete-coverage',
      gate: 'lane-independence',
      rule: null,
      path: null,
      severity: 'error',
      reason: `processed ${laneProcessed} of ${eligibleJsFiles.length} files`,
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
        rule: entry.rule,
        path: entry.path,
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
      copyFileSync(f.absPath, dest);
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
        reason: cliRun.error ? 'failed to spawn bla CLI binary' : `bla CLI terminated by signal ${cliRun.signal}`,
      });
    } else if (cliRun.status !== 0 && cliRun.status !== 2) {
      blaLintSummary.exitCode = cliRun.status;
      failures.push({
        code: 'tool-execution-error',
        gate: 'bla-lint',
        rule: null,
        path: null,
        severity: 'error',
        reason: `bla lint exited with unexpected status ${cliRun.status}`,
      });
    } else {
      blaLintSummary.exitCode = cliRun.status;
      let parsed = null;
      try {
        parsed = JSON.parse(cliRun.stdout);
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

      if (parsed && typeof parsed === 'object') {
        blaLintSummary.schema = typeof parsed.schema === 'string' ? parsed.schema : null;
        blaLintSummary.intensity = typeof parsed.intensity === 'string' ? parsed.intensity : null;
        blaLintSummary.shouldRefuseBankrupt = typeof parsed.shouldRefuseBankrupt === 'boolean' ? parsed.shouldRefuseBankrupt : null;

        const validShape =
          parsed.schema === BLA_PACKAGING_SCHEMA &&
          parsed.intensity === 'bankrupt' &&
          typeof parsed.shouldRefuseBankrupt === 'boolean' &&
          Array.isArray(parsed.blocking) &&
          Array.isArray(parsed.findings);

        if (!validShape) {
          failures.push({
            code: 'invalid-bla-report-schema',
            gate: 'bla-lint',
            rule: null,
            path: null,
            severity: 'error',
            reason: 'bla lint report failed schema, intensity, or blocking-array validation',
          });
        } else {
          blaLintSummary.rawBlockingCount = parsed.blocking.length;

          const exitMatchesRefusal =
            (cliRun.status === 0 && parsed.shouldRefuseBankrupt === false && parsed.blocking.length === 0) ||
            (cliRun.status === 2 && parsed.shouldRefuseBankrupt === true && parsed.blocking.length > 0);

          if (!exitMatchesRefusal) {
            failures.push({
              code: 'inconsistent-cli-exit',
              gate: 'bla-lint',
              rule: null,
              path: null,
              severity: 'error',
              reason: `exit code ${cliRun.status} disagrees with shouldRefuseBankrupt=${parsed.shouldRefuseBankrupt} and blocking=${parsed.blocking.length}`,
            });
          }

          // Cross-check findings: any refusing finding under bankrupt must be present in blocking
          const blockingKeySet = new Set(
            parsed.blocking.map((b) => `${b?.gate || ''}|${normalizePosix(b?.relativePath || '')}`),
          );
          for (const f of parsed.findings) {
            if (f?.shouldRefuseBankrupt === true) {
              const fKey = `${f?.gate || ''}|${normalizePosix(f?.relativePath || '')}`;
              if (!blockingKeySet.has(fKey)) {
                failures.push({
                  code: 'inconsistent-bla-report',
                  gate: typeof f?.gate === 'string' ? f.gate : 'bla-lint',
                  rule: null,
                  path: typeof f?.relativePath === 'string' ? normalizePosix(f.relativePath) : null,
                  severity: 'error',
                  reason: 'finding marked shouldRefuseBankrupt=true was omitted from blocking array',
                });
              }
            }
          }

          // Reconcile every blocker in `bla lint` against complete per-file results
          for (const blocker of parsed.blocking) {
            const gate = typeof blocker?.gate === 'string' ? blocker.gate : 'unknown';
            const relPath = typeof blocker?.relativePath === 'string' ? normalizePosix(blocker.relativePath) : '';
            const findingCount = Number.isInteger(blocker?.findingCount) ? blocker.findingCount : -1;

            if (gate !== 'plaintext-secret' && gate !== 'lane-independence') {
              const entry = { gate, path: relPath || null, findingCount, reason: 'structural packaging refusal cannot be reconciled' };
              blaLintSummary.unreconciledBlockers.push(entry);
              failures.push({
                code: 'structural-packaging-refusal',
                gate,
                rule: gate,
                path: relPath || null,
                severity: 'error',
                actualCount: findingCount >= 0 ? findingCount : undefined,
                reason: `bla lint structural refusal on gate ${gate}`,
              });
              continue;
            }

            const fileObj = eligibleFileMap.get(relPath);
            const projFilePath = path.join(projectionDir, relPath);
            if (!fileObj || !existsSync(projFilePath)) {
              const entry = { gate, path: relPath || null, findingCount, reason: 'blocker path missing from reconciled per-file inventory' };
              blaLintSummary.unreconciledBlockers.push(entry);
              failures.push({
                code: 'unreconciled-bla-blocker',
                gate,
                rule: null,
                path: relPath || null,
                severity: 'error',
                reason: entry.reason,
              });
              continue;
            }

            const projSha256 = sha256Hex(readFileSync(projFilePath));
            if (projSha256 !== fileObj.sha256) {
              const entry = { gate, path: relPath, findingCount, reason: 'projected file bytes differ from per-file scanned sha256' };
              blaLintSummary.unreconciledBlockers.push(entry);
              failures.push({
                code: 'unreconciled-bla-blocker',
                gate,
                rule: null,
                path: relPath,
                severity: 'error',
                reason: entry.reason,
              });
              continue;
            }

            const perFileRes = gate === 'plaintext-secret' ? perFilePlaintext.get(relPath) : perFileLane.get(relPath);
            const expectedCountForBla = perFileRes ? perFileRes.firstWindowFindings : -1;
            const countMatches =
              perFileRes &&
              findingCount === expectedCountForBla &&
              findingCount <= perFileRes.totalFindings;

            if (!countMatches) {
              const entry = { gate, path: relPath, findingCount, reason: `bla lint findingCount (${findingCount}) mismatches per-file count (${expectedCountForBla})` };
              blaLintSummary.unreconciledBlockers.push(entry);
              failures.push({
                code: 'unreconciled-bla-blocker',
                gate,
                rule: null,
                path: relPath,
                severity: 'error',
                expectedCount: expectedCountForBla >= 0 ? expectedCountForBla : undefined,
                actualCount: findingCount >= 0 ? findingCount : undefined,
                reason: entry.reason,
              });
              continue;
            }

            // Every constituent finding in this file must have passed policy (advisory or exact current reviewed match)
            if ((filePolicyFailures.get(relPath) || 0) > 0) {
              const entry = { gate, path: relPath, findingCount, reason: 'constituent finding failed per-file policy (hard-fail, unreviewed, or baseline mismatch)' };
              blaLintSummary.unreconciledBlockers.push(entry);
              failures.push({
                code: 'unreconciled-bla-blocker',
                gate,
                rule: null,
                path: relPath,
                severity: 'error',
                actualCount: findingCount,
                reason: entry.reason,
              });
              continue;
            }

            blaLintSummary.reconciledBlockingCount += 1;
          }
        }
      }
    }
  } finally {
    rmSync(projectionDir, { recursive: true, force: true });
  }

  const totalAdvisoryFindings = Object.values(advisoryStats).reduce((sum, s) => sum + s.findings, 0);

  const report = sanitizeReport({
    schema: CHECK_REPORT_SCHEMA,
    status: failures.length === 0 ? 'pass' : 'fail',
    platform: target,
    commit,
    checkedAtUtc: nowDate.toISOString().replace(/\.\d{3}Z$/, 'Z'),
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
      sharedPathsCheckedElsewhere: targetCfg.sharedPathsCheckedElsewhere || [],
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
  });

  return {
    ok: failures.length === 0,
    exitCode: failures.length === 0 ? 0 : 1,
    projectionDir,
    report,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  try {
    const result = runBlaCheck({ target });
    process.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`);
    process.exit(result.exitCode);
  } catch (err) {
    const safeError = sanitizeReport({
      schema: CHECK_REPORT_SCHEMA,
      status: 'fail',
      platform: target || null,
      failures: [
        {
          code: 'runner-error',
          gate: 'runner',
          rule: null,
          path: null,
          severity: 'error',
          reason: err instanceof Error ? err.message : 'unexpected runner failure',
        },
      ],
    });
    process.stdout.write(`${JSON.stringify(safeError, null, 2)}\n`);
    process.exit(1);
  }
}
