// ADR-0387: the Worker's scheduled handler, with its provider sweeps stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) {
 const stub = (code) => ({url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true});
 if (s.endsWith('/.open-next/worker.js')) return stub('export default {fetch:()=>{throw Error("unexpected")}}');
 if (c.parentURL?.endsWith('/worker.js')) {
  if (s.endsWith('/lib/crunSweep.js')) return stub('export const sweepCrun=async()=>({checked:0})');
  if (s.endsWith('/lib/crunDispatch.js')) return stub('export const runCrunDispatch=async()=>({submitted:0})');
  if (s.endsWith('/lib/musicVideoSteps.js')) return stub('export const runMusicVideoSteps=async()=>({passes:1})');
  if (s.endsWith('/lib/crunSunoSweep.js')) return stub('export const sweepCrunSunoMusic=async(a)=>{globalThis.__suno.push(a);return {}}');
 }
 return next(s,c);
}`));
const worker = (await import('../worker.js')).default;
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test' };

async function tick(event, given, respond = () => Response.json(0)) {
  const previous = fetch, log = console.error, calls = [], logs = [];
  globalThis.__suno = [];
  globalThis.fetch = async (url) => {
    const name = String(url).split('/').pop(); calls.push(name);
    return name === 'cleanup_music_second_takes' ? respond() : Response.json({ ok: true });
  };
  console.error = (...v) => logs.push(v.join(' '));
  try { await worker.scheduled(event, given, { waitUntil() {} }); }
  finally { globalThis.fetch = previous; console.error = log; }
  return { calls: calls.filter(name => name === 'cleanup_music_second_takes'), logs, suno: globalThis.__suno };
}

test('every minute tick removes second takes with the copy flag off and Crun off', async () => {
  for (const flag of [{}, { MUSIC_SECOND_TAKE_ENABLED: 'false' }, { MUSIC_SECOND_TAKE_ENABLED: 'true' }]) {
    assert.equal((await tick({ cron: '* * * * *' }, { ...env, ...flag })).calls.length, 1);
  }
});

test('a database without the cleanup function logs one fixed code and nothing else changes', async () => {
  const out = await tick({ cron: '* * * * *' }, { ...env, CRUN_ENABLED: 'true' },
    () => Response.json({ message: 'SECRET_DETAIL' }, { status: 404 }));
  assert.equal(out.calls.length, 1);
  assert.equal(out.suno.length, 1, 'other sweeps still run');
  assert.deepEqual(out.logs.filter(line => line.includes('second_take')), ['{"job_id":null,"code":"second_take_cleanup_failed"}']);
  assert.doesNotMatch(out.logs.join(' '), /SECRET_DETAIL|task threw/);
});

test('the copy deadline counts from the scheduled time, not from the Music sweep', async () => {
  const scheduledTime = Date.now() - 30_000;
  const out = await tick({ cron: '* * * * *', scheduledTime }, { ...env, CRUN_ENABLED: 'true' });
  assert.equal(out.suno[0].copySecondTakes, true);
  assert.equal(out.suno[0].secondTakeDeadline, scheduledTime + 45_000);
});
