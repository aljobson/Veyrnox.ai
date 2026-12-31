// Every task name the Worker reports must be one the database stores and the watcher can name (0791). The names are
// read from the Worker's source, so a new report fails here until a migration allows it. Runs on a fully replayed local
// database, inside one transaction that is rolled back.
import assert from 'node:assert/strict';
import pg from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { assessRecovery } from './check-recovery-health.mjs';
const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) throw Error('local replay database required');
const root = new URL('../', import.meta.url);

// A task is reported through observeRecovery, or by calling the RPC directly. Any other way to name one must fail
// here rather than go unread. observeRecovery itself, in lib/recoveryHealth.js, passes its caller's name through.
const REPORT_SITE = /(?<!function )\bobserveRecovery\(|record_worker_task_health/g;
const TASK_NAME = /^(?:', \{ p_task: |\s*)'([a-z_]+)'/;
async function reportedTasks() {
    const lib = (await readdir(new URL('lib/', root), { recursive: true })).filter((f) => /\.m?js$/.test(f)).map((f) => `lib/${f}`);
    const tasks = new Set();
    for (const file of ['worker.js', ...lib].filter((f) => f !== 'lib/recoveryHealth.js')) {
        const source = await readFile(new URL(file, root), 'utf8');
        for (const site of source.matchAll(REPORT_SITE)) {
            const task = source.slice(site.index + site[0].length).match(TASK_NAME)?.[1];
            assert.ok(task, `${file}: write the reported task name as a literal so this test can read it`);
            tasks.add(task);
        }
    }
    return [...tasks].sort();
}

const tasks = await reportedTasks();
for (const known of ['asset_reap', 'crun_dispatch', 'editor_server_render']) assert.ok(tasks.includes(known), `source scan finds ${known}`);

const c = new pg.Client({ connectionString: url }); await c.connect();
try {
    await c.query('BEGIN');
    const accepts = async (task) => {
        await c.query('SAVEPOINT report');
        try { await c.query('SELECT public.record_worker_task_health($1, true)', [task]); return true; }
        catch (error) {
            if (error.code !== '23514') throw error;
            return false;
        } finally { await c.query('ROLLBACK TO SAVEPOINT report'); }
    };
    assert.equal(await accepts('not_a_task'), false, 'unknown names are still refused');
    const refused = [];
    for (const task of tasks) if (!await accepts(task)) refused.push(task);
    assert.deepEqual(refused, [], 'the database refuses task names the Worker reports; widen worker_task_health_task_check in a migration');

    const clean = { unhealthy_tasks: [], reap_exhausted: 0, reap_overdue: 0, stale_jobs: 0, stale_top_up_returns: 0, unreviewed_flagged_orders: 0, unreviewed_order_collisions: 0 };
    for (const task of tasks) assert.deepEqual(assessRecovery({ ...clean, unhealthy_tasks: [task] }), [`unhealthy task: ${task}`]);

    // The render sweep is expected only while a render has waited on it for 20 minutes (0791). This runs on the function the
    // full replay left, so a later redefinition that drops those lines fails here.
    const flagged = async () => {
        await c.query('SELECT public.refresh_recovery_health()');
        return (await c.query('SELECT public.recovery_status() AS h')).rows[0].h.unhealthy_tasks.includes('editor_server_render');
    };
    const onlyRender = async (state, minutes, startedMinutes = null) => {
        await c.query('SET LOCAL session_replication_role = replica'); // the row alone, without the admission triggers
        await c.query("DELETE FROM public.jobs WHERE provider = 'concat-render'");
        await c.query(`INSERT INTO public.jobs(user_id, idempotency_key, model_id, credits, state, inputs, provider, created_at, editor_render_started_at)
            VALUES (gen_random_uuid(), gen_random_uuid()::text, 'editor-render', 1, $1, '{}', 'concat-render', now() - make_interval(mins => $2), now() - make_interval(mins => $3))`, [state, minutes, startedMinutes]);
        await c.query('SET LOCAL session_replication_role = origin');
    };
    await c.query("DELETE FROM public.worker_task_health WHERE task = 'editor_server_render'");
    await onlyRender('REFUNDED', 60); assert.equal(await flagged(), false, 'no render waiting: not expected');
    await onlyRender('SUBMITTED', 19); assert.equal(await flagged(), false, 'a recent render: not expected yet');
    await onlyRender('SUBMITTED', 60, 5); assert.equal(await flagged(), false, 'queued long ago but started recently: not expected yet');
    for (const state of ['SUBMITTED', 'FAILED']) {
        await onlyRender(state, 21); assert.equal(await flagged(), true, `${state} render waiting, no report: unhealthy`);
    }
    await c.query("SELECT public.record_worker_task_health('editor_server_render', true)");
    assert.equal(await flagged(), false, 'healthy after a good report');
    await c.query("SELECT public.record_worker_task_health('editor_server_render', false)");
    assert.equal(await flagged(), true, 'unhealthy after a failed report');
    await c.query("SELECT public.record_worker_task_health('editor_server_render', true)");
    await c.query("UPDATE public.worker_task_health SET last_success = now() - interval '21 minutes' WHERE task = 'editor_server_render'");
    assert.equal(await flagged(), true, 'unhealthy when the last good report is older than 20 minutes');
    for (const role of ['anon', 'authenticated']) {
        assert.equal((await c.query("SELECT has_function_privilege($1, 'public.refresh_recovery_health()', 'EXECUTE') AS a", [role])).rows[0].a, false);
    }

    // 0791 is safe to run again and keeps every name.
    const migration = await readFile(new URL('packages/db/schema/supabase/0791_editor_render_sweep_health.sql', root), 'utf8');
    await c.query(migration); await c.query(migration);
    for (const task of tasks) assert.equal(await accepts(task), true, `name kept by 0791: ${task}`);
    console.log(`worker task names: the database stores and the watcher names all ${tasks.length} the Worker reports`);
} finally { await c.query('ROLLBACK'); await c.end(); }
