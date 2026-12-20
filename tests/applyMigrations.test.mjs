import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    ONLY_ENV_VAR,
    PLAN_COUNT_ENV_VAR,
    DEPLOYMENT_HOLD_MIN_NUMBER,
    DEPLOYMENT_HOLD_DESCRIPTIVE_NAMES,
    projectRef,
    parseOnlyList,
    requirePositivePlanCount,
    parseCliArgs,
    pendingMigrations,
    applyPending,
    managementClient,
} from '../scripts/apply-migrations.mjs';

const sql = (name, text = `-- ${name}\nselect 1;\n`) => ({ name, text });

test('projectRef reads the ref from the public Supabase URL and refuses anything else', () => {
    assert.equal(projectRef('https://xdxdzmsztyzbnzeforxx.supabase.co'), 'xdxdzmsztyzbnzeforxx');
    assert.equal(projectRef('https://abcdefghij0123456789.supabase.co'), 'abcdefghij0123456789', 'refs may contain digits');
    for (const bad of ['https://evil.example.com', 'http://xdxdzmsztyzbnzeforxx.supabase.co', 'https://short.supabase.co',
        'https://ABCDEFGHIJ0123456789.supabase.co', 'https://abcdefghij0123456789.supabase.co.evil.com', '', undefined]) {
        assert.throws(() => projectRef(bad), /Supabase URL/, String(bad));
    }
});

test('nothing pending when every file is applied under its own name', () => {
    const files = [sql('0053_job_submit_rejected.sql'), sql('0054_credit_top_up.sql')];
    assert.deepEqual(pendingMigrations(['0053_job_submit_rejected', '0054_credit_top_up'], files), []);
});

test('a new top-numbered file is pending', () => {
    const files = [sql('0054_credit_top_up.sql'), sql('0068_backfill_order_binding.sql')];
    assert.deepEqual(pendingMigrations(['0054_credit_top_up'], files).map((f) => f.name), ['0068_backfill_order_binding.sql']);
});

test('pending files come back in number order', () => {
    const files = [sql('0070_c.sql'), sql('0054_credit_top_up.sql'), sql('0069_b.sql')];
    assert.deepEqual(pendingMigrations(['0054_credit_top_up'], files).map((f) => f.name), ['0069_b.sql', '0070_c.sql']);
});

test('a file renumbered after it was applied is not pending (numbers ignored)', () => {
    const files = [sql('0066_freeze_since_purchase.sql'), sql('0067_veo_4s_clip_costs.sql')];
    assert.deepEqual(pendingMigrations(['0066_freeze_since_purchase', '0066_veo_4s_clip_costs'], files), []);
});

test('an explicit "Applied name:" header marks a file applied', () => {
    const files = [sql('0054_x.sql'), sql('0060_fold.sql', '-- Applied name: 0059_something_else.\nselect 1;\n')];
    assert.deepEqual(pendingMigrations(['0054_x', '0059_something_else'], files), []);
});

test('a file that only mentions an applied migration in prose is still pending', () => {
    const text = '-- Applied name: 0068_backfill_order_binding.\n-- Builds on 0054_credit_top_up and 0066_freeze_since_purchase.\nselect 1;\n';
    const files = [sql('0054_credit_top_up.sql'), sql('0066_freeze_since_purchase.sql'), sql('0068_backfill_order_binding.sql', text)];
    assert.deepEqual(
        pendingMigrations(['0054_credit_top_up', '0066_freeze_since_purchase'], files).map((f) => f.name),
        ['0068_backfill_order_binding.sql'],
    );
});

test('a batched replay name covers every file in its range', () => {
    const files = [sql('0006_ledger_rpc_functions.sql'), sql('0007_job_state_transitions.sql'), sql('0008_y.sql'), sql('0009_x.sql')];
    assert.deepEqual(pendingMigrations(['0006_0009_ledger_rpcs_job_transitions_rate_limit_stored'], files), []);
});

test('refuses to plan a file numbered below an applied one instead of applying it out of order', () => {
    const files = [sql('0053_forgotten.sql'), sql('0054_credit_top_up.sql')];
    assert.throws(() => pendingMigrations(['0054_credit_top_up'], files), /out of order.*0053_forgotten/s);
});

test('refuses to plan while production has a migration the repository does not account for', () => {
    // 0069_hotfix was applied but never committed: highestApplied from files
    // alone would be 0054, and 0068 would be applied after 0069.
    const files = [sql('0054_credit_top_up.sql'), sql('0068_backfill_order_binding.sql')];
    assert.throws(() => pendingMigrations(['0054_credit_top_up', '0069_hotfix'], files), /not accounted for.*0069_hotfix/s);
});

test('accounts for the ledger against every schema file and README, not only the ones it would apply', () => {
    const files = [sql('0054_credit_top_up.sql'), sql('0068_backfill_order_binding.sql')];
    const repoFiles = [...files, sql('0001_initial.sql'), { name: 'README.md', text: 'Applied as 0030_folded_fix, folded into 0031.' }];
    assert.deepEqual(
        pendingMigrations(['0001_initial', '0030_folded_fix', '0054_credit_top_up'], files, repoFiles).map((f) => f.name),
        ['0068_backfill_order_binding.sql'],
    );
});

test('ignores files without a four-digit number', () => {
    assert.deepEqual(pendingMigrations(['0054_a'], [sql('0054_a.sql'), sql('README.sql'), sql('draft.sql')]), []);
});

function fakeDeps({ appliedSeq, applyResults = [] }) {
    const calls = { list: 0, apply: [] };
    let listIdx = 0;
    return {
        calls,
        listApplied: async () => {
            calls.list++;
            const names = appliedSeq[Math.min(listIdx, appliedSeq.length - 1)];
            listIdx++;
            return names;
        },
        apply: async (req) => {
            calls.apply.push(req);
            return applyResults[calls.apply.length - 1] ?? { ok: true };
        },
        log: () => {},
    };
}

test('applies each pending file byte for byte, with its name and a content-bound idempotency key', async () => {
    const text = '-- Applied name: 0068_b.\ncreate table if not exists public.b(id int);\n';
    const files = [sql('0054_a.sql'), sql('0068_b.sql', text)];
    const deps = fakeDeps({ appliedSeq: [['0054_a']] });
    const out = await applyPending(files, deps);
    assert.deepEqual(out, { applied: ['0068_b'], skipped: [], failed: null });
    assert.equal(deps.calls.apply.length, 1);
    const req = deps.calls.apply[0];
    assert.equal(req.name, '0068_b');
    assert.equal(req.query, text, 'exact file bytes, comments and trailing newline included');
    assert.equal(req.idempotencyKey, `0068_b-${createHash('sha256').update(text).digest('hex').slice(0, 32)}`);
});

test('re-reads the ledger before each apply and skips a file another session applied meanwhile', async () => {
    const files = [sql('0054_a.sql'), sql('0068_b.sql'), sql('0069_c.sql')];
    // Planned with both pending; by the time 0069 is reached someone applied it.
    const deps = fakeDeps({ appliedSeq: [['0054_a'], ['0054_a'], ['0054_a', '0068_b', '0069_c']] });
    const out = await applyPending(files, deps);
    assert.deepEqual(out, { applied: ['0068_b'], skipped: ['0069_c'], failed: null });
    assert.deepEqual(deps.calls.apply.map((r) => r.name), ['0068_b']);
});

test('stops at the first failure and applies nothing after it', async () => {
    const files = [sql('0054_a.sql'), sql('0068_b.sql'), sql('0069_c.sql')];
    const deps = fakeDeps({ appliedSeq: [['0054_a']], applyResults: [{ ok: false, error: 'supabase 500' }] });
    const out = await applyPending(files, deps);
    assert.deepEqual(out, { applied: [], skipped: [], failed: { name: '0068_b', error: 'supabase 500' } });
    assert.equal(deps.calls.apply.length, 1);
});

test('an unaccounted ledger entry stops the run before any apply', async () => {
    const files = [sql('0054_a.sql'), sql('0068_b.sql')];
    const deps = fakeDeps({ appliedSeq: [['0054_a', '0069_hotfix']] });
    await assert.rejects(applyPending(files, deps), /not accounted for/);
    assert.equal(deps.calls.apply.length, 0);
});

test('an unaccounted migration appearing mid-run stops before the next apply', async () => {
    const files = [sql('0054_a.sql'), sql('0068_b.sql'), sql('0069_c.sql')];
    const deps = fakeDeps({ appliedSeq: [['0054_a'], ['0054_a'], ['0054_a', '0068_b', '0070_hotfix']] });
    await assert.rejects(applyPending(files, deps), /not accounted for.*0070_hotfix/s);
    assert.deepEqual(deps.calls.apply.map((r) => r.name), ['0068_b']);
});

test('an out-of-order ledger stops the run before any apply', async () => {
    const files = [sql('0053_forgotten.sql'), sql('0054_a.sql')];
    const deps = fakeDeps({ appliedSeq: [['0054_a']] });
    await assert.rejects(applyPending(files, deps), /out of order/);
    assert.equal(deps.calls.apply.length, 0);
});

test('managementClient calls the constant API host with bearer auth and the idempotency header', async () => {
    const seen = [];
    const fetch = async (url, init = {}) => {
        seen.push({ url: String(url), init });
        if ((init.method ?? 'GET') === 'GET') {
            return new Response(JSON.stringify([{ version: '20260913114058', name: '0068_backfill_order_binding' }]), { status: 200 });
        }
        return new Response('{}', { status: 200 });
    };
    const c = managementClient({ token: 'sbp_test', ref: 'xdxdzmsztyzbnzeforxx', fetch });
    assert.deepEqual(await c.listApplied(), ['0068_backfill_order_binding']);
    assert.deepEqual(await c.apply({ name: '0069_c', query: 'select 1;', idempotencyKey: 'k1' }), { ok: true });
    assert.equal(seen[0].url, 'https://api.supabase.com/v1/projects/xdxdzmsztyzbnzeforxx/database/migrations');
    assert.equal(seen[0].init.headers.Authorization, 'Bearer sbp_test');
    assert.equal(seen[1].init.method, 'POST');
    assert.equal(seen[1].init.headers['Idempotency-Key'], 'k1');
    assert.deepEqual(JSON.parse(seen[1].init.body), { name: '0069_c', query: 'select 1;' });
});

test('managementClient refuses a migrations list with a nameless row instead of dropping it', async () => {
    // Dropping the row would make that applied migration look pending and replay its SQL.
    const fetch = async () => new Response(JSON.stringify([{ version: '1', name: '0054_a' }, { version: '2' }]), { status: 200 });
    const c = managementClient({ token: 't', ref: 'xdxdzmsztyzbnzeforxx', fetch });
    await assert.rejects(c.listApplied(), /no name/);
    const notArray = managementClient({ token: 't', ref: 'xdxdzmsztyzbnzeforxx', fetch: async () => new Response('{}', { status: 200 }) });
    await assert.rejects(notArray.listApplied(), /not an array/);
});

test('managementClient reports a failed apply without leaking the response body', async () => {
    const fetch = async () => new Response('{"message":"syntax error at or near secret_thing"}', { status: 400 });
    const c = managementClient({ token: 't', ref: 'xdxdzmsztyzbnzeforxx', fetch });
    assert.deepEqual(await c.apply({ name: 'n', query: 'q', idempotencyKey: 'k' }), { ok: false, error: 'supabase 400' });
    await assert.rejects(c.listApplied(), /supabase 400/);
    assert.throws(() => managementClient({ token: '', ref: 'xdxdzmsztyzbnzeforxx', fetch }), /SUPABASE_ACCESS_TOKEN/);
});

test('parseOnlyList returns null when omitted and sorts valid comma-separated or array lists in numeric order', () => {
    assert.equal(parseOnlyList(undefined), null);
    assert.equal(parseOnlyList(null), null);
    assert.deepEqual(
        parseOnlyList('0706_your_wins_trim_provenance, 0704_your_wins_detail.sql, 0705_your_wins_detail_models'),
        [
            '0704_your_wins_detail.sql',
            '0705_your_wins_detail_models.sql',
            '0706_your_wins_trim_provenance.sql',
        ],
    );
    assert.deepEqual(
        parseOnlyList(['0705_b', '0704_a.sql']),
        ['0704_a.sql', '0705_b.sql'],
    );
});

test('parseOnlyList fails closed on empty, whitespace, mistyped, or duplicate entries', () => {
    for (const bad of [
        '',
        '   ',
        [],
        ',',
        '0704_a,',
        ',0704_a',
        '0704_a,,0705_b',
        '0704_a 0705_b',
        '0704',
        '0704_UPPER',
        '../0704_a.sql',
        '0704_a;drop',
        '0704_a,0704_a',
        '0704_a,0704_a.sql',
        ['0704_a', ''],
        [123],
        42,
    ]) {
        assert.throws(() => parseOnlyList(bad), /nothing was applied|only list/, String(bad));
    }
});

test('parseCliArgs accepts --only and APPLY_MIGRATIONS_ONLY and rejects mistyped or ambiguous invocations', () => {
    assert.deepEqual(parseCliArgs(['plan'], {}), { mode: 'plan', only: null });
    assert.deepEqual(
        parseCliArgs(['apply'], { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push', [PLAN_COUNT_ENV_VAR]: '3' }),
        { mode: 'apply', only: null },
    );
    assert.throws(() => parseCliArgs(['apply'], {}), /manual apply requires an explicit --only/);
    assert.throws(
        () => parseCliArgs(['apply'], { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' }),
        /manual apply requires an explicit --only/,
    );
    assert.deepEqual(
        parseCliArgs(['apply', '--only', '0705_b,0704_a', '--i-mean-production'], {}),
        { mode: 'apply', only: ['0704_a.sql', '0705_b.sql'] },
    );
    assert.deepEqual(
        parseCliArgs(['apply', '--only=0704_a,0705_b'], {}),
        { mode: 'apply', only: ['0704_a.sql', '0705_b.sql'] },
    );
    assert.deepEqual(
        parseCliArgs(['apply'], { [ONLY_ENV_VAR]: '0704_a,0706_c' }),
        { mode: 'apply', only: ['0704_a.sql', '0706_c.sql'] },
    );
    assert.deepEqual(
        parseCliArgs(['plan', '--only=0704_a'], {}),
        { mode: 'plan', only: ['0704_a.sql'] },
    );

    assert.throws(() => parseCliArgs(['apply', '--olny=0704_a'], {}), /unknown argument/);
    assert.throws(() => parseCliArgs(['apply', '--only'], {}), /requires a comma-separated list/);
    assert.throws(() => parseCliArgs(['apply', '--only='], {}), /must not be empty/);
    assert.throws(() => parseCliArgs(['apply'], { [ONLY_ENV_VAR]: '' }), /must not be empty/);
    assert.throws(() => parseCliArgs(['apply'], { [ONLY_ENV_VAR]: '   ' }), /must not be empty/);
    assert.throws(() => parseCliArgs(['apply', '--only=0704_a', '--only=0705_b'], {}), /duplicate --only/);
    assert.throws(() => parseCliArgs(['apply', '--only=0704_a'], { [ONLY_ENV_VAR]: '0704_a' }), /not both/);
    assert.throws(() => parseCliArgs(['plan', '--i-mean-production'], {}), /unknown argument/);
    assert.throws(() => parseCliArgs(['bogus'], {}), /usage:/);
});

test('scoped pendingMigrations selects only listed files in numeric order and ignores unlisted pending files', () => {
    const files = [
        sql('0701_drop_removed_swap_offer_telemetry.sql'),
        sql('0703_store_purchase_pack_telemetry_path.sql'),
        sql('0704_your_wins_detail.sql'),
        sql('0705_your_wins_detail_models.sql'),
        sql('0706_your_wins_trim_provenance.sql'),
        sql('0709_youtube_submission_fence.sql'),
    ];
    const only = '0706_your_wins_trim_provenance,0704_your_wins_detail,0705_your_wins_detail_models';

    // Initial state: production at 0701. Only 0704, 0705, 0706 are planned.
    assert.deepEqual(
        pendingMigrations(['0701_drop_removed_swap_offer_telemetry'], files, files, { only }).map((f) => f.name),
        ['0704_your_wins_detail.sql', '0705_your_wins_detail_models.sql', '0706_your_wins_trim_provenance.sql'],
    );

    // After 0704 is applied, unlisted pending 0703 sits below 0704 and must NOT block 0705/0706.
    assert.deepEqual(
        pendingMigrations(
            ['0701_drop_removed_swap_offer_telemetry', '0704_your_wins_detail'],
            files,
            files,
            { only },
        ).map((f) => f.name),
        ['0705_your_wins_detail_models.sql', '0706_your_wins_trim_provenance.sql'],
    );

    // Unscoped plan mode still refuses out-of-order 0703 once 0704 is applied.
    assert.throws(
        () => pendingMigrations(['0701_drop_removed_swap_offer_telemetry', '0704_your_wins_detail'], files, files),
        /out of order.*0703_store_purchase_pack_telemetry_path/s,
    );

    // Refuses when a listed file itself sits below an applied migration.
    assert.throws(
        () => pendingMigrations(
            ['0701_drop_removed_swap_offer_telemetry', '0704_your_wins_detail'],
            files,
            files,
            { only: '0703_store_purchase_pack_telemetry_path,0705_your_wins_detail_models' },
        ),
        /out of order.*0703_store_purchase_pack_telemetry_path/s,
    );

    // Refuses when the allowlist contains a file that does not exist.
    assert.throws(
        () => pendingMigrations(
            ['0701_drop_removed_swap_offer_telemetry'],
            files,
            files,
            { only: '0704_your_wins_detail,0799_does_not_exist' },
        ),
        /not found.*0799_does_not_exist/s,
    );
});

test('scoped applyPending applies only listed files in order even as earlier unlisted 0703 falls below newly applied 0704', async () => {
    const t0704 = '-- 0704 exact bytes\nselect 704;\n';
    const t0705 = '-- 0705 exact bytes\nselect 705;\n';
    const t0706 = '-- 0706 exact bytes\nselect 706;\n';
    const files = [
        sql('0701_drop_removed_swap_offer_telemetry.sql'),
        sql('0703_store_purchase_pack_telemetry_path.sql'),
        sql('0704_your_wins_detail.sql', t0704),
        sql('0705_your_wins_detail_models.sql', t0705),
        sql('0706_your_wins_trim_provenance.sql', t0706),
        sql('0709_youtube_submission_fence.sql'),
    ];
    const appliedSeq = [
        ['0701_drop_removed_swap_offer_telemetry'], // initial plan
        ['0701_drop_removed_swap_offer_telemetry'], // re-read before 0704
        ['0701_drop_removed_swap_offer_telemetry', '0704_your_wins_detail'], // re-read before 0705 (0703 < 0704!)
        ['0701_drop_removed_swap_offer_telemetry', '0704_your_wins_detail', '0705_your_wins_detail_models'], // re-read before 0706
    ];
    const deps = fakeDeps({ appliedSeq });
    const out = await applyPending(
        files,
        deps,
        files,
        { only: '0706_your_wins_trim_provenance,0704_your_wins_detail,0705_your_wins_detail_models' },
    );
    assert.deepEqual(out, {
        applied: ['0704_your_wins_detail', '0705_your_wins_detail_models', '0706_your_wins_trim_provenance'],
        skipped: [],
        failed: null,
    });
    assert.equal(deps.calls.list, 4, 'initial plan plus one ledger re-read before each file');
    assert.deepEqual(
        deps.calls.apply.map((r) => r.name),
        ['0704_your_wins_detail', '0705_your_wins_detail_models', '0706_your_wins_trim_provenance'],
    );
    assert.equal(deps.calls.apply[0].query, t0704);
    assert.equal(deps.calls.apply[0].idempotencyKey, `0704_your_wins_detail-${createHash('sha256').update(t0704).digest('hex').slice(0, 32)}`);
    assert.equal(deps.calls.apply[1].query, t0705);
    assert.equal(deps.calls.apply[2].query, t0706);
});

test('scoped applyPending never applies any file when the list is empty, mistyped, missing a file, or out of order', async () => {
    const files = [
        sql('0701_a.sql'),
        sql('0703_b.sql'),
        sql('0704_c.sql'),
        sql('0705_d.sql'),
    ];

    for (const badOnly of ['', '   ', [], undefined, null, '0704_c,', '0704_BAD', '0704_c,0704_c']) {
        const deps = fakeDeps({ appliedSeq: [['0701_a']] });
        await assert.rejects(applyPending(files, deps, files, { only: badOnly }));
        assert.equal(deps.calls.apply.length, 0, `must not apply for ${String(badOnly)}`);
        assert.equal(deps.calls.list, 0, `must fail before contacting ledger for ${String(badOnly)}`);
    }

    // Nonexistent file in list: fails before any apply.
    {
        const deps = fakeDeps({ appliedSeq: [['0701_a']] });
        await assert.rejects(applyPending(files, deps, files, { only: '0704_c,0799_missing' }), /not found/);
        assert.equal(deps.calls.apply.length, 0);
    }

    // Listed file sits below an already applied migration: fails before any apply.
    {
        const deps = fakeDeps({ appliedSeq: [['0701_a', '0704_c']] });
        await assert.rejects(applyPending(files, deps, files, { only: '0703_b,0705_d' }), /out of order/);
        assert.equal(deps.calls.apply.length, 0);
    }
});

test('scoped applyPending still skips concurrently applied files, stops on first failure, and stops if a higher migration appears mid-run', async () => {
    const files = [
        sql('0701_a.sql'),
        sql('0703_skipped_unlisted.sql'),
        sql('0704_c.sql'),
        sql('0705_d.sql'),
        sql('0706_e.sql'),
        sql('0709_f.sql'),
    ];

    // Concurrent apply of 0705 mid-run skips 0705 and continues to 0706.
    {
        const deps = fakeDeps({
            appliedSeq: [
                ['0701_a'],
                ['0701_a'],
                ['0701_a', '0704_c', '0705_d'],
                ['0701_a', '0704_c', '0705_d'],
            ],
        });
        const out = await applyPending(files, deps, files, { only: '0704_c,0705_d,0706_e' });
        assert.deepEqual(out, { applied: ['0704_c', '0706_e'], skipped: ['0705_d'], failed: null });
        assert.deepEqual(deps.calls.apply.map((r) => r.name), ['0704_c', '0706_e']);
    }

    // First failure stops the run before later listed files.
    {
        const deps = fakeDeps({
            appliedSeq: [['0701_a']],
            applyResults: [{ ok: false, error: 'supabase 500' }],
        });
        const out = await applyPending(files, deps, files, { only: '0704_c,0705_d' });
        assert.deepEqual(out, { applied: [], skipped: [], failed: { name: '0704_c', error: 'supabase 500' } });
        assert.equal(deps.calls.apply.length, 1);
    }

    // Another session applies 0709 mid-run -> 0705 is now below 0709 -> stops before 0705.
    {
        const deps = fakeDeps({
            appliedSeq: [['0701_a'], ['0701_a'], ['0701_a', '0704_c', '0709_f']],
        });
        await assert.rejects(applyPending(files, deps, files, { only: '0704_c,0705_d' }), /out of order.*0705_d/s);
        assert.deepEqual(deps.calls.apply.map((r) => r.name), ['0704_c']);
    }
});

test('CLI fails closed with exit 2 on empty or mistyped --only / APPLY_MIGRATIONS_ONLY before touching production', () => {
    const script = join(dirname(fileURLToPath(import.meta.url)), '../scripts/apply-migrations.mjs');
    const cases = [
        { args: ['apply', '--only='], env: {} },
        { args: ['apply', '--olny=0704_your_wins_detail'], env: {} },
        { args: ['apply'], env: { [ONLY_ENV_VAR]: '' } },
        { args: ['plan', '--only=0704_BAD'], env: {} },
    ];
    for (const { args, env } of cases) {
        let code = 0;
        let stderr = '';
        try {
            execFileSync(process.execPath, [script, ...args], {
                env: { PATH: process.env.PATH, ...env },
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
            });
        } catch (err) {
            code = err.status;
            stderr = String(err.stderr ?? '');
        }
        assert.equal(code, 2, `expected exit 2 for ${args.join(' ')}`);
        assert.match(stderr, /nothing was applied|only list|unknown argument/);
    }
});

test('enforces production ledger version numbers even when a higher ledger row matches an older file by descriptive name', async () => {
    const files = [
        sql('0701_drop_removed_swap_offer_telemetry.sql'),
        sql('0703_store_purchase_pack_telemetry_path.sql'),
        sql('0704_your_wins_detail.sql'),
        sql('0705_your_wins_detail_models.sql'),
        sql('0706_your_wins_trim_provenance.sql'),
    ];
    // Synthetic ledger row 0710 matches 0701 by descriptive name; its version number 0710
    // must still raise highestApplied to 0710 and block lower migrations 0704, 0705, 0706.
    const appliedNames = ['0710_drop_removed_swap_offer_telemetry'];
    const only = '0704_your_wins_detail,0705_your_wins_detail_models,0706_your_wins_trim_provenance';

    assert.throws(
        () => pendingMigrations(appliedNames, files, files, { only }),
        /out of order:.*0704_your_wins_detail.sql.*0705_your_wins_detail_models.sql.*0706_your_wins_trim_provenance.sql.*0710/s,
    );
    assert.throws(
        () => pendingMigrations(appliedNames, files, files),
        /out of order:.*0704_your_wins_detail.sql.*0710/s,
    );

    const deps = fakeDeps({ appliedSeq: [appliedNames] });
    await assert.rejects(applyPending(files, deps, files, { only }), /out of order.*0710/s);
    assert.equal(deps.calls.apply.length, 0, 'zero files applied when ledger version 0710 exceeds listed files');
});

test('blank or missing manual scope fails closed with zero applies across CLI and workflow_dispatch', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const script = join(root, 'scripts/apply-migrations.mjs');
    const cases = [
        { args: ['apply'], env: {} },
        { args: ['apply', '--only='], env: {} },
        { args: ['apply', '--only=   '], env: {} },
        { args: ['apply'], env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' } },
        { args: ['apply', '--only='], env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' } },
    ];
    for (const { args, env } of cases) {
        let code = 0;
        let stderr = '';
        try {
            execFileSync(process.execPath, [script, ...args], {
                env: { PATH: process.env.PATH, ...env },
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
            });
        } catch (err) {
            code = err.status;
            stderr = String(err.stderr ?? '');
        }
        assert.equal(code, 2, `expected exit 2 for ${args.join(' ')}`);
        assert.match(stderr, /nothing was applied/);
    }

    const workflow = readFileSync(join(root, '.github/workflows/apply-migrations.yml'), 'utf8');
    assert.match(workflow, /workflow_dispatch:[\s\S]*?only:[\s\S]*?required:\s*true/);
    assert.match(workflow, /if \[ "\$EVENT_NAME" = "workflow_dispatch" \]; then\s+node scripts\/apply-migrations\.mjs plan --only="\$INPUT_ONLY"/);
    assert.match(workflow, /if \[ "\$EVENT_NAME" = "workflow_dispatch" \]; then\s+node scripts\/apply-migrations\.mjs apply --only="\$INPUT_ONLY"/);
});

test('requirePositivePlanCount refuses zero, empty, negative, and unreadable plan counts', () => {
    assert.equal(requirePositivePlanCount('1'), 1);
    assert.equal(requirePositivePlanCount('3'), 3);
    assert.equal(requirePositivePlanCount(' 12 '), 12);

    for (const bad of ['0', '', '   ', undefined, null, '-1', '01', '1.5', 'NaN', 'unreadable', '1 pending']) {
        assert.throws(() => requirePositivePlanCount(bad), /plan count must be a positive integer.*nothing was applied/, String(bad));
    }
});

test('apply refuses zero, empty, or unreadable PLAN_COUNT before touching production', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const script = join(root, 'scripts/apply-migrations.mjs');

    // parseCliArgs checks
    assert.throws(
        () => parseCliArgs(['apply'], { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push' }),
        /plan count must be a positive integer/,
    );
    assert.throws(
        () => parseCliArgs(['apply', '--only=0704_a'], { [PLAN_COUNT_ENV_VAR]: '0' }),
        /plan count must be a positive integer/,
    );
    assert.throws(
        () => parseCliArgs(['apply', '--only=0704_a'], { [PLAN_COUNT_ENV_VAR]: 'unreadable' }),
        /plan count must be a positive integer/,
    );

    // CLI subprocess checks: zero, empty, unreadable, and missing in Actions
    const cases = [
        { args: ['apply', '--only=0704_your_wins_detail'], env: { [PLAN_COUNT_ENV_VAR]: '0' } },
        { args: ['apply', '--only=0704_your_wins_detail'], env: { [PLAN_COUNT_ENV_VAR]: '' } },
        { args: ['apply', '--only=0704_your_wins_detail'], env: { [PLAN_COUNT_ENV_VAR]: 'not-a-number' } },
        { args: ['apply', '--only=0704_your_wins_detail'], env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' } },
    ];
    for (const { args, env } of cases) {
        let code = 0;
        let stderr = '';
        try {
            execFileSync(process.execPath, [script, ...args], {
                env: { PATH: process.env.PATH, ...env },
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
            });
        } catch (err) {
            code = err.status;
            stderr = String(err.stderr ?? '');
        }
        assert.equal(code, 2, `expected exit 2 for ${JSON.stringify(env)}`);
        assert.match(stderr, /plan count must be a positive integer.*nothing was applied/);
    }
});

test('workflow propagates plan failure exit status and gates apply on positive plan count', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const workflow = readFileSync(join(root, '.github/workflows/apply-migrations.yml'), 'utf8');

    // Must not hide plan exit code behind a tee pipeline
    assert.doesNotMatch(workflow, /apply-migrations\.mjs plan.*\|\s*tee/);
    assert.match(workflow, /- name: Plan[\s\S]*?shell: bash[\s\S]*?set -euo pipefail[\s\S]*?plan_status=\$\?[\s\S]*?exit "\$plan_status"/);

    // Apply job must require plan success and non-empty, non-zero count, and pass PLAN_COUNT to the runner
    assert.match(workflow, /if: needs\.plan\.result == 'success' && needs\.plan\.outputs\.count != '' && needs\.plan\.outputs\.count != '0' && github\.ref == 'refs\/heads\/main'/);
    assert.match(workflow, /- name: Apply[\s\S]*?PLAN_COUNT: \$\{\{ needs\.plan\.outputs\.count \}\}/);
});

// The 0711 hold is lifted, so the shipped constants hold nothing. The refusal code
// stays for the next hold: run it from a throwaway copy of the script with the old
// hold values put back. The copy has no migrations beside it, so it can never apply any.
async function runnerWithHold(t) {
    const source = join(dirname(fileURLToPath(import.meta.url)), '../scripts/apply-migrations.mjs');
    const swap = (text, from, to) => {
        assert.equal(text.split(from).length, 2, `expected exactly one: ${from}`);
        return text.replace(from, () => to);
    };
    let text = readFileSync(source, 'utf8');
    text = swap(text, 'DEPLOYMENT_HOLD_MIN_NUMBER = 10000;', 'DEPLOYMENT_HOLD_MIN_NUMBER = 711;');
    text = swap(text, 'DEPLOYMENT_HOLD_DESCRIPTIVE_NAMES = Object.freeze([]);', "DEPLOYMENT_HOLD_DESCRIPTIVE_NAMES = Object.freeze(['user_public_handles']);");
    text = text.replace(/from '(\.[^']+)'/g, (_, path) => `from '${new URL(path, pathToFileURL(source)).href}'`);
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'apply-migrations-hold-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const script = join(dir, 'apply-migrations.mjs');
    writeFileSync(script, text);
    return { script, ...(await import(pathToFileURL(script).href)) };
}

test('deployment hold is lifted: 0711 and 0712 plan and apply, automatic and scoped', async () => {
    assert.equal(DEPLOYMENT_HOLD_MIN_NUMBER, 10000);
    assert.deepEqual(DEPLOYMENT_HOLD_DESCRIPTIVE_NAMES, []);
    const released = ['0711_user_public_handles', '0712_music_soundcloud_publishing'];
    const dir = join(dirname(fileURLToPath(import.meta.url)), '../packages/db/schema/supabase');
    const onDisk = readdirSync(dir);
    for (const name of released) assert.ok(onDisk.includes(`${name}.sql`), `${name} is in the repository`);

    const prev = '0710_store_purchase_pack_telemetry_path';
    const files = [prev, ...released].map((name) => sql(`${name}.sql`));
    for (const options of [undefined, { only: released }]) {
        assert.deepEqual(pendingMigrations([prev], files, files, options).map((f) => f.name), released.map((n) => `${n}.sql`));
        const deps = fakeDeps({ appliedSeq: [[prev], [prev], [prev, released[0]]] });
        const out = await applyPending(files, deps, files, options);
        assert.deepEqual(out, { applied: released, skipped: [], failed: null });
        assert.deepEqual(deps.calls.apply.map((r) => r.name), released);
    }
});

test('deployment hold (>= 0711) rejects automatic, manual, and mixed plans before any write while still allowing < 0711 scoped runs', async (t) => {
    const { assertNoHeldMigrations, pendingMigrations, applyPending } = await runnerWithHold(t);
    const files = [
        sql('0709_youtube_submission_fence.sql'),
        sql('0710_store_purchase_pack_telemetry_path.sql'),
        sql('0711_user_public_handles.sql'),
        sql('0712_future_follow_up.sql'),
    ];
    const applied = ['0709_youtube_submission_fence'];

    // Automatic (unscoped) plan containing 0710 + 0711 + 0712 must fail closed before any write.
    assert.throws(
        () => pendingMigrations(applied, files, files),
        /deployment hold active \(>= 0711\).*0711_user_public_handles\.sql.*0712_future_follow_up\.sql.*nothing was applied/s,
    );
    {
        const deps = fakeDeps({ appliedSeq: [applied] });
        await assert.rejects(
            applyPending(files, deps, files),
            /deployment hold active \(>= 0711\).*0711_user_public_handles\.sql/s,
        );
        assert.equal(deps.calls.apply.length, 0, 'automatic run must refuse before writing 0710 or 0711');
    }

    // Manual (--only) plan selecting 0711 alone, 0710 + 0711, or 0712 must fail closed before any write.
    for (const only of [
        '0711_user_public_handles',
        '0710_store_purchase_pack_telemetry_path,0711_user_public_handles',
        '0712_future_follow_up',
    ]) {
        assert.throws(
            () => pendingMigrations(applied, files, files, { only }),
            /deployment hold active \(>= 0711\).*nothing was applied/s,
            `manual plan must reject ${only}`,
        );
        const deps = fakeDeps({ appliedSeq: [applied] });
        await assert.rejects(
            applyPending(files, deps, files, { only }),
            /deployment hold active \(>= 0711\).*nothing was applied/s,
            `manual apply must reject ${only}`,
        );
        assert.equal(deps.calls.apply.length, 0, `zero writes for manual ${only}`);
    }

    // Scoped run strictly below 0711 (e.g. 0710 only) remains permitted even while 0711 is in the repo.
    assert.deepEqual(
        pendingMigrations(applied, files, files, { only: '0710_store_purchase_pack_telemetry_path' }).map((f) => f.name),
        ['0710_store_purchase_pack_telemetry_path.sql'],
    );
    {
        const deps = fakeDeps({ appliedSeq: [applied] });
        const out = await applyPending(files, deps, files, { only: '0710_store_purchase_pack_telemetry_path' });
        assert.deepEqual(out, { applied: ['0710_store_purchase_pack_telemetry_path'], skipped: [], failed: null });
        assert.deepEqual(deps.calls.apply.map((r) => r.name), ['0710_store_purchase_pack_telemetry_path']);
    }

    // Direct helper check for 0711 boundary.
    assert.doesNotThrow(() => assertNoHeldMigrations([sql('0710_store_purchase_pack_telemetry_path.sql')]));
    assert.throws(() => assertNoHeldMigrations([sql('0711_user_public_handles.sql')]), /deployment hold active \(>= 0711\)/);
});

test('deployment hold (>= 0711) rejects on per-file recheck before any subsequent write', async (t) => {
    const { applyPending } = await runnerWithHold(t);
    const files = [
        sql('0709_youtube_submission_fence.sql'),
        sql('0710_store_purchase_pack_telemetry_path.sql'),
        sql('0711_user_public_handles.sql'),
    ];
    // Simulate a state where 0711 initially appeared applied during the initial plan
    // (so only 0710 was planned? No: if 0711 were applied, 0710 would be out of order).
    // Instead, start with files containing 0709+0710, and on the recheck before 0710
    // a held 0711 file is present in the candidate set (e.g. re-evaluated unscoped plan).
    const dynamicFiles = [
        sql('0708_prev.sql'),
        sql('0709_youtube_submission_fence.sql'),
        sql('0710_store_purchase_pack_telemetry_path.sql'),
    ];
    const calls = { list: 0, apply: [] };
    const deps = {
        listApplied: async () => {
            calls.list++;
            // Initial plan (call 1): 0708 applied -> plans [0709, 0710].
            // Recheck before 0709 (call 2): 0708 applied -> allows 0709.
            // Recheck before 0710 (call 3): 0711 now present as pending in unscoped plan -> must reject before 0710 writes!
            if (calls.list === 3) {
                dynamicFiles.push(files[2]);
                return ['0708_prev', '0709_youtube_submission_fence'];
            }
            return ['0708_prev'];
        },
        apply: async (req) => {
            calls.apply.push(req);
            return { ok: true };
        },
        log: () => {},
    };

    await assert.rejects(
        applyPending(dynamicFiles, deps, dynamicFiles),
        /deployment hold active \(>= 0711\).*0711_user_public_handles\.sql.*nothing was applied/s,
    );
    assert.deepEqual(
        calls.apply.map((r) => r.name),
        ['0709_youtube_submission_fence'],
        'recheck hold must refuse before applying 0710 or 0711',
    );
});

test('deployment hold (>= 0711) fails closed in CLI subprocess for plan, manual apply, APPLY_MIGRATIONS_ONLY, and workflow_dispatch', async (t) => {
    const { script } = await runnerWithHold(t);
    const cases = [
        { args: ['plan', '--only=0711_user_public_handles'], env: {} },
        { args: ['plan', '--only=0712_future_migration'], env: {} },
        { args: ['apply', '--only=0711_user_public_handles'], env: {} },
        { args: ['apply', '--only=0710_store_purchase_pack_telemetry_path,0711_user_public_handles'], env: {} },
        { args: ['apply', '--only=0712_future_migration'], env: {} },
        { args: ['apply'], env: { [ONLY_ENV_VAR]: '0711_user_public_handles' } },
        {
            args: ['apply', '--only=0711_user_public_handles'],
            env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', [PLAN_COUNT_ENV_VAR]: '1' },
        },
    ];
    for (const { args, env } of cases) {
        let code = 0;
        let stderr = '';
        try {
            execFileSync(process.execPath, [script, ...args], {
                env: { PATH: process.env.PATH, ...env },
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
            });
        } catch (err) {
            code = err.status;
            stderr = String(err.stderr ?? '');
        }
        assert.equal(code, 2, `expected exit 2 for ${args.join(' ')} ${JSON.stringify(env)}`);
        assert.match(stderr, /deployment hold active \(>= 0711\).*nothing was applied/s);
    }
});

test('deployment hold also refuses renumbered user_public_handles below 0711 across automatic, scoped, recheck, and CLI paths while keeping non-handle < 0711 scoped runs working', async (t) => {
    const { script, assertNoHeldMigrations, pendingMigrations, applyPending } = await runnerWithHold(t);
    const files = [
        sql('0706_your_wins_trim_provenance.sql'),
        sql('0707_user_public_handles.sql'),
        sql('0708_user_public_handles.sql'),
        sql('0709_youtube_submission_fence.sql'),
        sql('0710_store_purchase_pack_telemetry_path.sql'),
    ];
    const applied = ['0706_your_wins_trim_provenance'];

    // Automatic (unscoped) plan containing renumbered 0707/0708 user_public_handles must fail closed with zero writes.
    assert.throws(
        () => pendingMigrations(applied, files, files),
        /deployment hold active \(>= 0711\) \[held names: user_public_handles\].*0707_user_public_handles\.sql.*0708_user_public_handles\.sql.*nothing was applied/s,
    );
    {
        const deps = fakeDeps({ appliedSeq: [applied] });
        await assert.rejects(
            applyPending(files, deps, files),
            /deployment hold active \(>= 0711\) \[held names: user_public_handles\].*0707_user_public_handles\.sql/s,
        );
        assert.equal(deps.calls.apply.length, 0, 'automatic run must refuse renumbered handles file with zero writes');
    }

    // Scoped (--only) plans selecting renumbered 0707 or 0708 handles file (alone or mixed with 0709/0710) must fail closed with zero writes.
    for (const only of [
        '0707_user_public_handles',
        '0708_user_public_handles',
        '0707_user_public_handles,0709_youtube_submission_fence',
        '0708_user_public_handles,0710_store_purchase_pack_telemetry_path',
    ]) {
        assert.throws(
            () => pendingMigrations(applied, files, files, { only }),
            /deployment hold active \(>= 0711\) \[held names: user_public_handles\].*nothing was applied/s,
            `scoped plan must reject ${only}`,
        );
        const deps = fakeDeps({ appliedSeq: [applied] });
        await assert.rejects(
            applyPending(files, deps, files, { only }),
            /deployment hold active \(>= 0711\) \[held names: user_public_handles\].*nothing was applied/s,
            `scoped apply must reject ${only}`,
        );
        assert.equal(deps.calls.apply.length, 0, `zero writes for scoped ${only}`);
    }

    // Scoped run below 0711 that does NOT touch user_public_handles (e.g. 0709, 0710) still works cleanly.
    {
        const only = '0709_youtube_submission_fence,0710_store_purchase_pack_telemetry_path';
        assert.deepEqual(
            pendingMigrations(applied, files, files, { only }).map((f) => f.name),
            ['0709_youtube_submission_fence.sql', '0710_store_purchase_pack_telemetry_path.sql'],
        );
        const deps = fakeDeps({
            appliedSeq: [
                applied,
                applied,
                ['0706_your_wins_trim_provenance', '0709_youtube_submission_fence'],
            ],
        });
        const out = await applyPending(files, deps, files, { only });
        assert.deepEqual(out, {
            applied: ['0709_youtube_submission_fence', '0710_store_purchase_pack_telemetry_path'],
            skipped: [],
            failed: null,
        });
        assert.deepEqual(
            deps.calls.apply.map((r) => r.name),
            ['0709_youtube_submission_fence', '0710_store_purchase_pack_telemetry_path'],
        );
    }

    // CLI subprocess refuses renumbered user_public_handles below 0711 with exit 2 before any write.
    for (const { args, env } of [
        { args: ['plan', '--only=0707_user_public_handles'], env: {} },
        { args: ['apply', '--only=0708_user_public_handles'], env: {} },
        { args: ['apply'], env: { [ONLY_ENV_VAR]: '0707_user_public_handles' } },
        {
            args: ['apply', '--only=0707_user_public_handles'],
            env: { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', [PLAN_COUNT_ENV_VAR]: '1' },
        },
    ]) {
        let code = 0;
        let stderr = '';
        try {
            execFileSync(process.execPath, [script, ...args], {
                env: { PATH: process.env.PATH, ...env },
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
            });
        } catch (err) {
            code = err.status;
            stderr = String(err.stderr ?? '');
        }
        assert.equal(code, 2, `expected exit 2 for ${args.join(' ')} ${JSON.stringify(env)}`);
        assert.match(stderr, /deployment hold active \(>= 0711\) \[held names: user_public_handles\].*nothing was applied/s);
    }

    // Direct helper check on renumbered handles file below 0711.
    assert.throws(
        () => assertNoHeldMigrations([sql('0707_user_public_handles.sql')]),
        /deployment hold active \(>= 0711\) \[held names: user_public_handles\]/,
    );
});
