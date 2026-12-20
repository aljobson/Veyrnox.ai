#!/usr/bin/env node
/**
 * Apply main's unapplied Supabase migrations to production, one at a time.
 *
 * On 2026-09-13 several sessions applied the same migration to production
 * within seconds of each other (0065 three times), some with comments
 * stripped, because every session could call apply_migration. This script
 * is the one path: .github/workflows/apply-migrations.yml runs it on main,
 * serialised, behind the owner's approval (ADR-0023).
 *
 *   node scripts/apply-migrations.mjs plan  [--only a,b]  list pending files (public ledger, no secret)
 *   node scripts/apply-migrations.mjs apply [--only a,b]  apply them (SUPABASE_ACCESS_TOKEN)
 *
 * Scope:
 *   - By default, plan and apply consider every pending file in numeric order.
 *   - Passing --only <name1,name2,...> or setting APPLY_MIGRATIONS_ONLY scopes
 *     the run strictly to those migration files, applied in numeric order.
 *   - An empty, mistyped, duplicate, or missing entry in --only /
 *     APPLY_MIGRATIONS_ONLY fails closed before anything is applied.
 *
 * Pending = a packages/db/schema/supabase/NNNN_*.sql file that production
 * has not applied. A file counts as applied when production has a migration
 * with its descriptive name (numbers are ignored: files were renumbered after
 * applying, e.g. 0067_veo_4s_clip_costs was applied as 0066_…), when its
 * "-- Applied name: X" header names an applied X, or when an applied batch
 * name NNNN_MMMM_… spans its number. A name merely mentioned in prose does
 * not count, so a new file that refers to older migrations is still pending.
 *
 * Safety:
 *   - Every migration production has applied must be accounted for in the
 *     repository (the migration-ledger rule). An applied migration with no
 *     file, e.g. an uncommitted hotfix numbered above the pending files,
 *     would otherwise be invisible to the order check. Nothing is planned
 *     until the ledger is clean.
 *   - A file this run would apply that is numbered below an applied one stops
 *     the run: either the accounting is wrong (and applying would re-run old
 *     DDL) or a file was merged out of order. A human decides. When scoped
 *     with --only / APPLY_MIGRATIONS_ONLY, pending files outside the list are
 *     never applied and do not block the run.
 *   - The ledger is re-read before every apply, so a migration someone else
 *     applied meanwhile is skipped, not recorded twice.
 *   - Each file is sent byte for byte under its own name, with an
 *     Idempotency-Key bound to its content, so a retried request is tracked
 *     once. The first failure stops the run.
 *
 * Exit: 0 done (or nothing pending), 1 an apply failed, 2 could not plan.
 */

import { createHash } from 'node:crypto';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkProductionAck, PRODUCTION_FLAG } from '../packages/security/productionGuard.js';
import { batchRange, descriptiveName, fetchLedger, readSchemaFiles, supabaseConfig, unaccounted } from './check-migration-ledger.mjs';

const MANAGEMENT_API = 'https://api.supabase.com/v1';
const FILE_RE = /^(\d{4})_[a-z0-9_]+\.sql$/;
const APPLIED_HEADER_RE = /^--\s*Applied name:\s*([0-9]{4}_[a-z0-9_]+)/gim;
const TIMEOUT_MS = 60000;
export const ONLY_ENV_VAR = 'APPLY_MIGRATIONS_ONLY';
export const PLAN_COUNT_ENV_VAR = 'PLAN_COUNT';
/**
 * Deployment hold (PR #3311 / 0711_user_public_handles):
 * Any plan or apply run that selects a pending migration numbered >= 0711 OR
 * matching a held descriptive name (e.g. a renumbered copy of user_public_handles
 * at 0707/0708) is refused before any write and on every per-file recheck across
 * automatic (push), manual (workflow_dispatch --only), and CLI runs.
 * Hold lifted by owner approval (19 Dec 2026): 0711_user_public_handles and
 * 0712_music_soundcloud_publishing are released to the apply workflow. The
 * numeric floor is set past every current migration so no future file is held
 * by number alone; re-add a floor in a reviewed PR if a new hold is needed.
 */
export const DEPLOYMENT_HOLD_MIN_NUMBER = 10000;
export const DEPLOYMENT_HOLD_DESCRIPTIVE_NAMES = Object.freeze([]);
const HELD_DESCRIPTIVE_NAME_SET = new Set(DEPLOYMENT_HOLD_DESCRIPTIVE_NAMES);

function isHeldMigration(name) {
    return fileNumber(name) >= DEPLOYMENT_HOLD_MIN_NUMBER || HELD_DESCRIPTIVE_NAME_SET.has(descriptiveName(name));
}

/**
 * Fail closed if any selected migration sits at or above DEPLOYMENT_HOLD_MIN_NUMBER
 * or matches a descriptive name in DEPLOYMENT_HOLD_DESCRIPTIVE_NAMES.
 *
 * @param {{name: string}[]} candidates
 */
export function assertNoHeldMigrations(candidates) {
    const held = candidates.filter((f) => isHeldMigration(f.name));
    if (held.length) {
        throw new Error(
            `deployment hold active (>= ${String(DEPLOYMENT_HOLD_MIN_NUMBER).padStart(4, '0')}) ` +
            `[held names: ${DEPLOYMENT_HOLD_DESCRIPTIVE_NAMES.join(', ')}]: ` +
            `refusing to plan or apply ${held.map((f) => f.name).join(', ')}. ` +
            'Lift the hold in a separate owner-approved PR after the compatible API deploys; nothing was applied.',
        );
    }
}

/** 'https://<20 lowercase letters or digits>.supabase.co' -> ref. Anything else throws. */
export function projectRef(url) {
    const m = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(String(url ?? ''));
    if (!m) throw new Error('not a Supabase URL: expected https://<project ref>.supabase.co');
    return m[1];
}

function fileNumber(name) {
    return Number(FILE_RE.exec(name)[1]);
}

/** Numeric version from a production ledger row (handles NNNN_*, phaseN_NNNN_*, and NNNN_MMMM_* ranges). */
function ledgerNumber(name) {
    const range = batchRange(name);
    if (range && !range.invalid) return range.to;
    const m = /^(?:phase\d+_)?(\d{4,})_/.exec(String(name));
    return m ? Number(m[1]) : -1;
}

const stem = (name) => name.replace(/\.sql$/, '');

/**
 * Parse and validate an explicit allowlist of migration names (comma-separated
 * string or array of strings). Returns canonical ".sql" filenames in numeric
 * order, or null when no allowlist was supplied (undefined/null).
 * Fails closed on empty, whitespace, duplicate, or invalid entries.
 *
 * @param {string | string[] | null | undefined} raw
 * @returns {string[] | null}
 */
export function parseOnlyList(raw) {
    if (raw === undefined || raw === null) return null;
    let parts;
    if (typeof raw === 'string') {
        if (raw.trim() === '') {
            throw new Error('only list must not be empty; specify comma-separated migration names (nothing was applied).');
        }
        parts = raw.split(',');
    } else if (Array.isArray(raw)) {
        if (raw.length === 0) {
            throw new Error('only list must not be empty; specify migration names (nothing was applied).');
        }
        parts = raw;
    } else {
        throw new Error('invalid only list: expected a comma-separated string or array of migration names (nothing was applied).');
    }

    const seen = new Set();
    const out = [];
    for (const part of parts) {
        if (typeof part !== 'string') {
            throw new Error('invalid migration name in only list: expected a string (nothing was applied).');
        }
        const trimmed = part.trim();
        if (!trimmed) {
            throw new Error('only list contains an empty entry; check for leading, trailing or repeated commas (nothing was applied).');
        }
        const fileName = trimmed.endsWith('.sql') ? trimmed : `${trimmed}.sql`;
        if (!FILE_RE.test(fileName)) {
            throw new Error(`invalid migration name in only list: ${trimmed}. Expected NNNN_name (comma-separated, optional .sql); nothing was applied.`);
        }
        if (seen.has(fileName)) {
            throw new Error(`duplicate migration in only list: ${stem(fileName)}; nothing was applied.`);
        }
        seen.add(fileName);
        out.push(fileName);
    }
    return out.sort((a, b) => fileNumber(a) - fileNumber(b) || a.localeCompare(b));
}

/**
 * Require a strictly positive integer plan count (from needs.plan.outputs.count).
 * Fails closed on zero, negative, empty, non-integer, or unreadable values.
 *
 * @param {unknown} raw
 * @returns {number}
 */
export function requirePositivePlanCount(raw) {
    const text = typeof raw === 'string' ? raw.trim() : String(raw ?? '');
    if (!/^[1-9]\d*$/.test(text)) {
        throw new Error(`refusing apply: plan count must be a positive integer, got ${JSON.stringify(raw ?? '')}; nothing was applied.`);
    }
    return Number(text);
}

/**
 * Parse CLI arguments and environment for plan/apply.
 * Rejects unknown flags, duplicate --only, empty --only / APPLY_MIGRATIONS_ONLY,
 * and supplying both --only and APPLY_MIGRATIONS_ONLY at once.
 *
 * @param {string[]} argv  arguments after the script path (process.argv.slice(2))
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ mode: 'plan' | 'apply', only: string[] | null }}
 */
export function parseCliArgs(argv, env = {}) {
    const mode = argv[0];
    if (mode !== 'plan' && mode !== 'apply') {
        throw new Error('usage: node scripts/apply-migrations.mjs plan|apply [--only name1,name2]');
    }

    let cliOnly;
    for (let i = 1; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === PRODUCTION_FLAG) {
            if (mode !== 'apply') throw new Error(`unknown argument for plan: ${arg}`);
            continue;
        }
        if (arg === '--only') {
            if (cliOnly !== undefined) throw new Error('duplicate --only argument; nothing was applied.');
            if (i + 1 >= argv.length) throw new Error('--only requires a comma-separated list of migration names; nothing was applied.');
            cliOnly = argv[++i];
            continue;
        }
        if (arg.startsWith('--only=')) {
            if (cliOnly !== undefined) throw new Error('duplicate --only argument; nothing was applied.');
            cliOnly = arg.slice('--only='.length);
            continue;
        }
        throw new Error(`unknown argument: ${arg}; nothing was applied.`);
    }

    const hasEnvOnly = Object.prototype.hasOwnProperty.call(env, ONLY_ENV_VAR) && env[ONLY_ENV_VAR] !== undefined;
    if (cliOnly !== undefined && hasEnvOnly) {
        throw new Error(`specify either --only or ${ONLY_ENV_VAR}, not both; nothing was applied.`);
    }
    const rawOnly = cliOnly !== undefined ? cliOnly : (hasEnvOnly ? env[ONLY_ENV_VAR] : null);
    const isAutomatedPushApply = env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'push';
    if (mode === 'apply' && rawOnly === null && !isAutomatedPushApply) {
        throw new Error(`manual apply requires an explicit --only list or ${ONLY_ENV_VAR}; nothing was applied.`);
    }
    const hasPlanCount = Object.prototype.hasOwnProperty.call(env, PLAN_COUNT_ENV_VAR);
    if (mode === 'apply' && (hasPlanCount || env.GITHUB_ACTIONS === 'true')) {
        requirePositivePlanCount(env[PLAN_COUNT_ENV_VAR]);
    }
    return { mode, only: parseOnlyList(rawOnly) };
}

function isApplied(file, applied, appliedStems, ranges) {
    if (appliedStems.has(descriptiveName(file.name))) return true;
    for (const m of file.text.matchAll(APPLIED_HEADER_RE)) {
        if (applied.has(m[1])) return true;
    }
    const n = fileNumber(file.name);
    return ranges.some((r) => n >= r.from && n <= r.to);
}

// Read-only coverage, including gaps older than an applied migration. A missing
// receipt does not prove its SQL never ran; only the apply planner enforces order.
export function missingMigrationReceipts(appliedNames, files) {
    const applied = new Set(appliedNames);
    const stems = new Set(appliedNames.map(descriptiveName));
    const ranges = appliedNames.map(batchRange).filter((r) => r && !r.invalid);
    return files.filter((f) => FILE_RE.test(f.name) && !isApplied(f, applied, stems, ranges))
        .sort((a, b) => fileNumber(a.name) - fileNumber(b.name) || a.name.localeCompare(b.name));
}

/**
 * @param {string[]} appliedNames  production's migration names
 * @param {{name: string, text: string}[]} files  supabase schema files (the ones that can be applied)
 * @param {{name: string, text: string}[]} [repoFiles]  every schema file and README, for the ledger check
 * @param {{only?: string | string[] | null}} [options]  optional explicit allowlist of migrations
 * @returns {{name: string, text: string}[]} unapplied files, lowest number first
 */
function resolveScopeOption(options) {
    if (!options || !Object.prototype.hasOwnProperty.call(options, 'only')) return null;
    if (options.only === undefined || options.only === null) {
        throw new Error('only list must not be empty; specify migration names (nothing was applied).');
    }
    return parseOnlyList(options.only);
}

export function pendingMigrations(appliedNames, files, repoFiles = files, options = {}) {
    const allowed = resolveScopeOption(options);
    const missing = unaccounted(appliedNames, repoFiles);
    if (missing.length) {
        throw new Error(
            `production has migrations not accounted for in this repository: ${missing.join(', ')}. ` +
            'Commit them (or record their applied names) first; nothing was applied.',
        );
    }
    const applied = new Set(appliedNames);
    const appliedStems = new Set(appliedNames.map(descriptiveName));
    const ranges = appliedNames.map(batchRange).filter((r) => r && !r.invalid);

    const numbered = files.filter((f) => FILE_RE.test(f.name));
    let allowedSet = null;
    if (allowed) {
        const numberedNames = new Set(numbered.map((f) => f.name));
        const notFound = allowed.filter((name) => !numberedNames.has(name));
        if (notFound.length) {
            throw new Error(
                `only list contains migration(s) not found in packages/db/schema/supabase/: ${notFound.join(', ')}; nothing was applied.`,
            );
        }
        allowedSet = new Set(allowed);
    }

    const pending = [];
    let highestApplied = -1;
    for (const name of appliedNames) {
        highestApplied = Math.max(highestApplied, ledgerNumber(name));
    }
    for (const f of numbered) {
        if (isApplied(f, applied, appliedStems, ranges)) highestApplied = Math.max(highestApplied, fileNumber(f.name));
        else pending.push(f);
    }

    const candidates = (allowedSet ? pending.filter((f) => allowedSet.has(f.name)) : pending)
        .sort((a, b) => fileNumber(a.name) - fileNumber(b.name) || a.name.localeCompare(b.name));

    const early = candidates.filter((f) => fileNumber(f.name) < highestApplied);
    if (early.length) {
        throw new Error(
            `out of order: ${early.map((f) => f.name).join(', ')} not applied, but production has ` +
            `migration ${String(highestApplied).padStart(4, '0')}. Check the accounting or renumber; nothing was applied.`,
        );
    }
    assertNoHeldMigrations(candidates);
    return candidates;
}

/**
 * Apply pending files in order. The ledger is read once to plan and again
 * before each file.
 *
 * @param {{name: string, text: string}[]} files
 * @param {{listApplied: () => Promise<string[]>,
 *   apply: (req: {name: string, query: string, idempotencyKey: string}) => Promise<{ok: boolean, error?: string}>,
 *   log?: (...a: any[]) => void}} deps
 * @param {{name: string, text: string}[]} [repoFiles]
 * @param {{only?: string | string[] | null}} [options]
 */
export async function applyPending(files, deps, repoFiles = files, options = {}) {
    const allowed = resolveScopeOption(options);
    const allowedSet = allowed ? new Set(allowed) : null;
    const planOptions = allowed ? { only: allowed } : undefined;
    const log = deps.log ?? console.log;
    const out = { applied: [], skipped: [], failed: null };
    const planned = pendingMigrations(await deps.listApplied(), files, repoFiles, planOptions);

    for (const file of planned) {
        if (allowedSet && !allowedSet.has(file.name)) {
            throw new Error(`refusing to apply unlisted migration ${file.name}`);
        }
        assertNoHeldMigrations([file]);
        const name = stem(file.name);
        const stillPending = pendingMigrations(await deps.listApplied(), files, repoFiles, planOptions).some((f) => f.name === file.name);
        if (!stillPending) {
            log(`skip ${name}: applied by someone else since the plan`);
            out.skipped.push(name);
            continue;
        }
        const idempotencyKey = `${name}-${createHash('sha256').update(file.text).digest('hex').slice(0, 32)}`;
        const res = await deps.apply({ name, query: file.text, idempotencyKey });
        if (!res.ok) {
            out.failed = { name, error: res.error };
            return out;
        }
        log(`applied ${name}`);
        out.applied.push(name);
    }
    return out;
}

/** Management API client for one project. Response bodies never reach logs. */
export function managementClient({ token, ref, fetch }) {
    if (!token) throw new Error('SUPABASE_ACCESS_TOKEN is not set');
    const url = `${MANAGEMENT_API}/projects/${projectRef(`https://${ref}.supabase.co`)}/database/migrations`;
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    return {
        async listApplied() {
            const res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
            if (!res.ok) throw new Error(`supabase ${res.status}`);
            const rows = await res.json();
            if (!Array.isArray(rows)) throw new Error('supabase migrations list is not an array');
            // A dropped row would make an applied migration look pending.
            return rows.map((r) => {
                if (!r || typeof r.name !== 'string' || r.name === '') throw new Error('supabase migrations list has a row with no name');
                return r.name;
            });
        },
        async apply({ name, query, idempotencyKey }) {
            const res = await fetch(url, {
                method: 'POST',
                headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
                body: JSON.stringify({ name, query }),
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
            return res.ok ? { ok: true } : { ok: false, error: `supabase ${res.status}` };
        },
    };
}

function readSupabaseFiles(root) {
    const dir = join(root, 'packages/db/schema/supabase');
    return readdirSync(dir)
        .filter((name) => FILE_RE.test(name))
        .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
}

function output(key, value) {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    let parsed;
    try {
        parsed = parseCliArgs(process.argv.slice(2), process.env);
    } catch (err) {
        console.error(err && err.message);
        process.exit(2);
    }
    const { mode, only } = parsed;
    if (only) {
        try {
            assertNoHeldMigrations(only.map((name) => ({ name })));
        } catch (err) {
            console.error(err && err.message);
            process.exit(2);
        }
    }
    const files = readSupabaseFiles(root);
    const scopeOptions = only ? { only } : undefined;

    if (mode === 'plan') {
        let pending;
        try {
            pending = pendingMigrations(await fetchLedger(supabaseConfig(root)), files, readSchemaFiles(root), scopeOptions);
        } catch (err) {
            console.error(`could not plan: ${err && err.message}`);
            process.exit(2);
        }
        output('count', pending.length);
        output('names', pending.map((f) => stem(f.name)).join(' '));
        console.log(pending.length ? `pending:\n${pending.map((f) => `  ${stem(f.name)}`).join('\n')}` : 'nothing pending');
        process.exit(0);
    }

    if (mode === 'apply') {
        let client;
        let result;
        // A hand-run apply against production needs --i-mean-production; the approved
        // workflow run is exempt (data-protection plan S1, ADR-0023).
        const ack = checkProductionAck({ supabaseUrl: supabaseConfig(root).url, argv: process.argv, env: process.env, action: 'apply-migrations' });
        console.log(ack.message.split('\n')[0]);
        if (!ack.ok) { console.error(ack.message); process.exit(2); }
        try {
            client = managementClient({
                token: process.env.SUPABASE_ACCESS_TOKEN,
                ref: projectRef(supabaseConfig(root).url),
                fetch: globalThis.fetch,
            });
            result = await applyPending(files, client, readSchemaFiles(root), scopeOptions);
        } catch (err) {
            console.error(`could not apply: ${err && err.message}`);
            process.exit(2);
        }
        console.log(`applied: ${result.applied.join(', ') || 'none'}; skipped: ${result.skipped.join(', ') || 'none'}`);
        if (result.failed) {
            console.error(`FAILED ${result.failed.name}: ${result.failed.error}. Later files were not applied.`);
            process.exit(1);
        }
        process.exit(0);
    }
}
