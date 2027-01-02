import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHECK_MS, JOIN_NEEDS_MS, runMusicVideoSteps } from '../lib/musicVideoSteps.js';
import { runMusicVideoDispatch } from '../lib/musicVideoDispatch.js';

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test' };

/** A minute tick on a fake clock: `open` says whether a video is waiting, `steps` are the three runners. */
function tick({ until = 55_000, open = () => true, steps }) {
  let time = 0;
  const asked = [];
  const run = runMusicVideoSteps(env, {
    until, steps, now: () => time, wait: async (ms) => { time += ms; },
    select: async (table, query, cfg) => {
      asked.push({ table, query, cfg });
      const answer = open(time);
      if (answer instanceof Error) throw answer;
      return answer ? [{ id: 'video' }] : [];
    },
  });
  return { run, asked, clock: () => time };
}

test('the next step starts within seconds of the step before it, in the same minute', async () => {
  // The join can be claimed once the last shot is stored, 12 s into the minute; finishing once the join is stored at 31 s.
  const started = {};
  const clock = { now: () => 0 };
  const ready = (name, at) => [name, async () => { if (clock.now() >= at && started[name] === undefined) started[name] = clock.now(); return {}; }];
  const t = tick({ steps: [ready('join', 12_000), ready('finish', 31_000)] });
  clock.now = t.clock;
  await t.run;
  assert.ok(started.join - 12_000 <= CHECK_MS, `join started at ${started.join}`);
  assert.ok(started.finish - 31_000 <= CHECK_MS, `finish started at ${started.finish}`);
});

test('with no open video the tick asks the database only, and it always hands over to the next minute', async () => {
  let runs = 0;
  const t = tick({ open: () => false, steps: [['join', async () => { runs += 1; return {}; }]] });
  assert.deepEqual(await t.run, { passes: 1 });
  assert.equal(runs, 1);
  assert.ok(t.clock() < 55_000);
  assert.deepEqual(t.asked[0], {
    table: 'music_video_requests', query: { columns: 'id', filter: 'status=in.(debited,joining)', limit: 1 },
    cfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' },
  });
});

for (const [why, answer] of [
  ['turned away by the supplier', { ok: true, submitted: 1, failed: 0, held: true }],
  ['failed for one order', { started: 1, failed: 1 }],
  ['put off or switched off', { started: 0, skipped: 'source_read_unavailable' }],
]) test(`a step that was ${why} waits for the next minute while the others go on`, async () => {
  const runs = { dispatch: 0, join: 0 };
  const t = tick({ steps: [
    ['dispatch', async () => { runs.dispatch += 1; return answer; }],
    ['join', async () => { runs.join += 1; return { started: 1, failed: 0 }; }],
  ] });
  await t.run;
  assert.equal(runs.dispatch, 1);
  assert.ok(runs.join > 5);
});

test('no join begins near the end of a tick, where the next tick could download the same shots', async () => {
  const joins = [];
  let clock = () => 0;
  const t = tick({ steps: [['join', async () => { joins.push(clock()); return {}; }, JOIN_NEEDS_MS], ['dispatch', async () => ({})]] });
  clock = t.clock;
  await t.run;
  assert.ok(joins.length > 2);
  assert.ok(Math.max(...joins) < 55_000 - JOIN_NEEDS_MS);
  const steps = readFileSync(new URL('../lib/musicVideoSteps.js', import.meta.url), 'utf8');
  assert.match(steps, /\['join', runMusicVideoJoins, JOIN_NEEDS_MS\]/);
});

test('the real dispatch reports a busy supplier as held, so its five refusals still span five minutes', async (t) => {
  const claim = {
    job_id: '11111111-1111-4111-8111-111111111111', attempt_token: '22222222-2222-4222-8222-222222222222',
  };
  let claims = 0;
  t.mock.method(console, 'error', () => {});
  const result = await runMusicVideoDispatch({ ...env, CRUN_ENABLED: 'true', CRUN_API_KEY: 'test' }, {
    now: () => 0,
    rpc: async (name) => {
      if (name === 'claim_music_video_dispatch') { claims += 1; return { ...claim, held: true }; }
      return { ok: true };
    },
  });
  assert.equal(result.held, true);
  assert.equal(claims, 1);
});

test('one failing step is logged by name, without its error, and does not stop the others', async (t) => {
  const lines = [];
  t.mock.method(console, 'error', (...args) => lines.push(args.join(' ')));
  let joins = 0;
  const run = tick({ steps: [
    ['finish', async () => { throw new Error('SECRET_DETAIL'); }],
    ['join', async () => { joins += 1; return {}; }],
  ] });
  await run.run;
  assert.ok(joins > 5);
  assert.deepEqual(lines, ['[music-video-finish] failed']);
});

test('a failing database check ends the tick instead of throwing', async (t) => {
  t.mock.method(console, 'error', () => {});
  const run = tick({ open: () => new Error('down'), steps: [['join', async () => ({})]] });
  assert.deepEqual(await run.run, { passes: 1 });
});

test('the worker runs the steps on the minute tick only, whether or not Crun is on', () => {
  const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  const at = worker.indexOf('runMusicVideoSteps(env, {');
  assert.match(worker.slice(at, at + 120), /until: tickStart \+ MUSIC_VIDEO_TICK_BUDGET_MS/);
  assert.ok(at > worker.indexOf("event.cron === '* * * * *'"));
  assert.ok(at < worker.indexOf("env.CRUN_ENABLED === 'true' ? [sweepCrun("));
  const steps = readFileSync(new URL('../lib/musicVideoSteps.js', import.meta.url), 'utf8');
  for (const name of ['runMusicVideoJoins', 'runMusicVideoLipSync', 'runMusicVideoDispatch']) assert.match(steps, new RegExp(`', ${name}[\\],]`));
});
