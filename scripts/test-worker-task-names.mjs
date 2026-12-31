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
    console.log(`worker task names: the database stores and the watcher names all ${tasks.length} the Worker reports`);
} finally { await c.query('ROLLBACK'); await c.end(); }
