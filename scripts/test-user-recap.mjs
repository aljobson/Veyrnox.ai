#!/usr/bin/env node
// 0743 (ADR-0407): a person's recap. Runs against the full migration replay (ledger-tests.yml); everything rolls back.
// Every figure is worked out a second time here, in JavaScript from the raw rows, and compared with the database's.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) throw new Error('isolated local DATABASE_URL required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const scalar = async (sql, args = []) => (await q(sql, args))[0]?.r;

const START = '2026-03-01', END = '2026-04-01';
const recap = (u, zone = 'UTC', start = START, end = END) => scalar('SELECT public.build_user_recap($1,$2,$3,$4) r', [u.auth, start, end, zone]);
async function user() {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
    return { auth, id: await scalar('SELECT id r FROM public.users WHERE auth_id=$1', [auth]) };
}
const models = {};
async function model(modality) {
    const id = `recap-${randomUUID()}`;
    await q(`INSERT INTO public.model_catalog(id,name,provider,provider_endpoint,modality,credits_5s,provider_cost_per_unit)
        VALUES($1,$1,'fal','recap:test',$2,4,0.01)`, [id, modality]);
    return id;
}
const job = (u, kind, at, { state = 'STORED', inputs = {} } = {}) => scalar(`INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,state,inputs,created_at,updated_at,provider)
    VALUES($1,$2,$3,1,$4,$5,$6::timestamptz,$6::timestamptz,'fal') RETURNING id r`, [u.id, randomUUID(), models[kind], state, inputs, at]);
const many = async (u, rows) => { for (const [kind, at] of rows) await job(u, kind, at); };

// The second way: plain JavaScript over the raw rows, with Intl for the time zone. Shares nothing with the SQL.
async function byHand(u, zone, start = START, end = END) {
    const rows = await q(`SELECT j.created_at, m.modality FROM public.jobs j LEFT JOIN public.model_catalog m ON m.id=j.model_id
        WHERE j.user_id=$1 AND j.state='STORED' AND j.deleted_at IS NULL AND coalesce(j.inputs->>'kind','') NOT IN ('chat','editor_ai_edit','speech_analysis')`, [u.id]);
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
    const made = rows.map(r => {
        const p = Object.fromEntries(parts.formatToParts(r.created_at).map(x => [x.type, x.value]));
        const type = r.modality ?? '';
        return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour),
            kind: type.endsWith('-image') ? 'image' : type.endsWith('-video') ? 'video' : ['audio', 'text-to-speech', 'text-to-audio', 'audio-to-audio'].includes(type) ? 'audio' : 'other' };
    }).filter(r => r.day >= start && r.day < end);
    const tally = list => [...list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())];
    const days = tally(made.map(r => r.day)).sort(([a], [b]) => (a < b ? -1 : 1));
    if (made.length < 5 || days.length < 2) return null;
    const kinds = tally(made.map(r => r.kind)).sort((a, b) => b[1] - a[1]);
    const first = kinds.filter(k => k[1] === kinds[0][1]);
    const favourite = first.some(k => k[0] === 'other') ? null : first.length > 1 ? { kind: 'tie' } : { kind: first[0][0], count: first[0][1] };
    let run = 0, longest = 0, previous = null;
    for (const [d] of days) { run = previous !== null && Date.parse(d) - previous === 86400000 ? run + 1 : 1; longest = Math.max(longest, run); previous = Date.parse(d); }
    const top = days.reduce((a, b) => (b[1] > a[1] ? b : a));
    const best = longest >= 7 ? { kind: 'run', count: longest } : top[1] >= 3 ? { kind: 'day', count: top[1], date: top[0] } : longest >= 3 ? { kind: 'run', count: longest } : null;
    const share = test => made.filter(test).length / made.length;
    const length = (Date.parse(end) - Date.parse(start)) / 86400000;
    const type = share(r => r.hour >= 22 || r.hour < 5) >= 0.3 ? 'night_owl' : share(r => r.hour >= 5 && r.hour < 9) >= 0.3 ? 'early_bird'
        : share(r => [0, 6].includes(new Date(r.day).getUTCDay())) >= 0.5 ? 'weekender' : days.length >= Math.max(8, Math.floor(length / 15)) ? 'regular'
            : kinds.filter(k => k[0] !== 'other').length >= 3 ? 'all_rounder' : 'specialist';
    return { total: made.length, favourite, best, type };
}
async function agree(u, zone, name, start, end) {
    const saved = await recap(u, zone, start, end), hand = await byHand(u, zone, start, end);
    console.log(`${name.padEnd(34)} recap   ${JSON.stringify(saved.figures ?? saved.status)}\n${' '.repeat(34)} by hand ${JSON.stringify(hand ?? 'not_enough')}`);
    assert.equal(saved.ok, true, name);
    assert.deepEqual(saved.figures ?? null, hand, name);
    return saved.figures;
}

await q('BEGIN');
try {
    const migration = (await readFile(new URL('../packages/db/schema/supabase/0743_user_recaps.sql', import.meta.url), 'utf8')).replace(/^(BEGIN|COMMIT);$/gm, '');
    await q(migration); await q(migration);
    await q('CREATE TABLE IF NOT EXISTS auth.mfa_factors(user_id uuid,factor_type text,status text)');
    for (const [kind, modality] of Object.entries({ image: 'text-to-image', video: 'text-to-video', audio: 'text-to-audio', other: 'unknown' })) models[kind] = await model(modality);
    const at = (day, hour = 13, minute = 0) => `2026-03-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`;

    // Six people with different amounts of activity. Each lands on a different type.
    const heavy = await user();
    for (let d = 1; d <= 31; d++) for (let n = 0; n < (d === 17 ? 14 : 3); n++) await job(heavy, n % 3 ? 'video' : 'image', at(d, 10 + n % 9));
    assert.deepEqual(await agree(heavy, 'UTC', 'every day'), { total: 104, favourite: { kind: 'video', count: 69 }, best: { kind: 'run', count: 31 }, type: 'regular' });
    const average = await user();
    await many(average, [['image', at(3)], ['image', at(3, 14)], ['image', at(3, 15)], ['image', at(10)], ['video', at(12)], ['audio', at(19)], ['image', at(24)]]);
    assert.deepEqual(await agree(average, 'UTC', 'average'), { total: 7, favourite: { kind: 'image', count: 5 }, best: { kind: 'day', count: 3, date: '2026-03-03' }, type: 'all_rounder' });
    const barely = await user();
    await many(barely, [['audio', at(3)], ['audio', at(3, 14)], ['audio', at(5)], ['audio', at(5, 15)], ['image', at(11)]]);
    assert.deepEqual(await agree(barely, 'UTC', 'just enough, no personal best'), { total: 5, favourite: { kind: 'audio', count: 4 }, best: null, type: 'specialist' });
    const weekends = await user();
    await many(weekends, [['image', at(7)], ['image', at(8)], ['image', at(14)], ['video', at(15)], ['video', at(18)]]);
    assert.equal((await agree(weekends, 'UTC', 'weekends')).type, 'weekender');
    const early = await user();
    await many(early, [['image', at(3, 6)], ['image', at(4, 7)], ['image', at(5, 8)], ['video', at(6)], ['video', at(9)]]);
    const earlyFigures = await agree(early, 'UTC', 'early, four days in a row');
    assert.equal(earlyFigures.type, 'early_bird'); assert.deepEqual(earlyFigures.best, { kind: 'run', count: 4 });

    // Edges. Too little, one busy day, a tie, unnamed work in front.
    const newcomer = await user(); await many(newcomer, [['image', at(30)], ['image', at(31)]]);
    assert.equal(await agree(newcomer, 'UTC', 'joined last week'), undefined);
    const oneDay = await user(); for (let n = 0; n < 20; n++) await job(oneDay, 'image', at(9, 13, n));
    assert.equal(await agree(oneDay, 'UTC', 'one busy day only'), undefined);
    const tied = await user(); await many(tied, [['image', at(3)], ['image', at(4)], ['video', at(10)], ['video', at(12)], ['audio', at(19)]]);
    assert.deepEqual((await agree(tied, 'UTC', 'two favourites tied')).favourite, { kind: 'tie' });
    const unnamed = await user(); await many(unnamed, [['other', at(3)], ['other', at(4)], ['other', at(10)], ['video', at(12)], ['audio', at(19)]]);
    assert.equal((await agree(unnamed, 'UTC', 'unnamed work leads')).favourite, null);

    // Time zones: the same moments, seen from the other side of the world, are other days, hours and months.
    const far = await user();
    await many(far, [['image', '2026-02-28T12:30:00Z'], ['image', at(3, 11)], ['image', at(4, 10)], ['image', at(5, 9)], ['image', at(20, 12)], ['video', at(21, 12)], ['video', at(31, 10, 59)], ['video', at(31, 11, 1)]]);
    const auckland = await agree(far, 'Pacific/Auckland', 'Auckland'), honolulu = await user();
    assert.equal(auckland.total, 7, 'UTC+13: 28 Feb 12:30 is 1 March there; 31 March 11:01 is 1 April');
    assert.equal(auckland.type, 'night_owl');
    await many(honolulu, [['image', '2026-04-01T09:59:00Z'], ['image', '2026-04-01T10:01:00Z'], ['image', at(1, 9, 59)], ['image', at(1, 10, 1)], ['image', at(4)], ['image', at(5)], ['image', at(6)]]);
    assert.equal((await agree(honolulu, 'Pacific/Honolulu', 'Honolulu, minutes from midnight')).total, 5);
    const clocks = await user(); // London clocks change on 29 March 2026: 23:30 UTC is 00:30 the next day.
    await many(clocks, [['image', at(28, 23, 30)], ['image', at(29, 23, 30)], ['image', at(31, 22, 59)], ['image', at(31, 23, 1)], ['image', at(10)], ['image', at(11)]]);
    assert.equal((await agree(clocks, 'Europe/London', 'clocks change')).total, 5);
    assert.ok(await agree(heavy, 'Asia/Kolkata', 'a whole year', '2025-01-01', '2026-01-01') === undefined);

    // What does not count: failed, chat, analysis, deleted, somebody else's.
    const strict = await user();
    await many(strict, [['image', at(3)], ['image', at(4)], ['image', at(10)], ['image', at(12)], ['image', at(19)]]);
    for (const extra of [{ state: 'FAILED' }, { state: 'REFUNDED' }, { state: 'SUBMITTED' }, { inputs: { kind: 'chat' } }, { inputs: { kind: 'editor_ai_edit' } }, { inputs: { kind: 'speech_analysis' } }]) await job(strict, 'video', at(5), extra);
    assert.equal((await agree(strict, 'UTC', 'things that do not count')).total, 5);
    // The same total as Your wins and so the Library, for everybody above who lives inside the month.
    for (const u of [heavy, average, barely, weekends, early, tied, unnamed, strict]) {
        assert.equal((await recap(u)).figures.total, (await scalar('SELECT public.read_your_wins($1) r', [u.auth])).all.creations.total);
    }

    // Saved once: a second open returns the same row, and nothing is written.
    const before = await q('SELECT * FROM public.user_recaps WHERE user_id=$1', [average.id]);
    assert.equal(before.length, 1);
    const again = await recap(average, 'Asia/Tokyo');
    assert.deepEqual(again.figures, before[0].figures, 'another time zone later does not change a saved recap');
    assert.deepEqual(await q('SELECT * FROM public.user_recaps WHERE user_id=$1', [average.id]), before);
    // Somebody who deletes half their history gets a recap that matches what is left, or none.
    const halved = await user(); const ids = [];
    for (let d = 1; d <= 12; d++) ids.push(await job(halved, d % 2 ? 'video' : 'image', at(d)));
    assert.equal((await recap(halved)).figures.total, 12);
    for (const id of ids.slice(0, 6)) assert.equal((await scalar('SELECT public.delete_user_job($1,$2) r', [halved.auth, id])).ok, true);
    assert.equal((await agree(halved, 'UTC', 'deleted half')).total, 6);
    for (const id of ids.slice(6, 9)) await scalar('SELECT public.delete_user_job($1,$2) r', [halved.auth, id]);
    assert.deepEqual(await recap(halved), { ok: true, status: 'not_enough' });
    assert.equal((await q('SELECT 1 FROM public.user_recaps WHERE user_id=$1', [halved.id])).length, 0, 'the old numbers are gone');

    // A delete that began before the recap was built and committed after it: its time is older than built_at.
    const late = await user(); const kept = [];
    for (let d = 1; d <= 6; d++) kept.push(await job(late, 'image', at(d)));
    assert.equal((await recap(late)).figures.total, 6);
    await q("UPDATE public.jobs SET deleted_at=now()-interval '30 seconds', updated_at=now()-interval '30 seconds' WHERE id=$1", [kept[0]]);
    assert.equal((await recap(late)).figures.total, 5, 'an overlapping delete is still noticed');

    // Refusals.
    for (const zone of [null, '', 'Mars/Olympus', "UTC'; DROP TABLE x", 'a'.repeat(65), '../etc']) assert.equal((await recap(average, zone)).code, 'INVALID_TIME_ZONE', String(zone));
    for (const [s, e] of [[END, START], [START, START], [null, END], ['2024-01-01', '2026-01-01'], ['2026-03-01', '2999-01-01']]) assert.equal((await recap(average, 'UTC', s, e)).code, 'INVALID_PERIOD');
    const today = await scalar("SELECT (now() AT TIME ZONE 'UTC')::date::text r");
    assert.equal((await recap(average, 'UTC', START, await scalar('SELECT ($1::date+1)::text r', [today]))).code, 'INVALID_PERIOD', 'a period still running');
    assert.equal((await recap({ auth: randomUUID() })).code, 'ACCOUNT_UNAVAILABLE');

    // Nobody but the Worker can call it, and nobody at all can read the table.
    for (const role of ['anon', 'authenticated', 'service_role']) for (const [sql, args] of [
        ['SELECT * FROM public.user_recaps', []], ...(role === 'service_role' ? [] : [['SELECT public.build_user_recap($1,$2,$3,$4)', [average.auth, START, END, 'UTC']]]),
        ["SELECT private.user_recap_figures($1,$2,$3,'UTC')", [average.id, START, END]]]) {
        await q('SAVEPOINT r'); await q(`SET LOCAL ROLE ${role}`);
        await assert.rejects(q(sql, args), e => e.code === '42501', `${role}: ${sql}`);
        await q('ROLLBACK TO SAVEPOINT r');
    }

    // The privacy export carries the caller's own recaps and nobody else's.
    const request = await scalar('SELECT public.start_privacy_export($1,$2) r', [average.auth, 'aal1']);
    assert.equal(request.ok, true, JSON.stringify(request));
    await q("UPDATE public.user_recaps SET built_at=now()+interval '1 minute' WHERE user_id=$1", [average.id]); // rebuilt after the export began
    const page = await scalar("SELECT public.read_privacy_export_page($1,'aal1',$2,'profile',NULL,NULL,NULL,NULL) r", [average.auth, request.export_id]);
    assert.deepEqual(page.rows[0].recaps.map(r => [r.period_start, r.period_end, r.figures.total]), [[START, END, 7]]);
    assert.ok('first_goal' in page.rows[0], 'the earlier export keys survive');

    // Erased with the account; no money moved.
    await q('UPDATE public.users SET deleted_at=now() WHERE id=$1', [average.id]);
    assert.equal((await q('SELECT 1 FROM public.user_recaps WHERE user_id=$1', [average.id])).length, 0);
    assert.equal((await recap(average)).code, 'ACCOUNT_UNAVAILABLE');
    assert.deepEqual(await q('SELECT * FROM public.reconcile_balances()'), []);
    for (const path of ['/api/v1/recap', '/app/account/recap', '/api/v1/storefront']) assert.equal(await scalar('SELECT public.telemetry_path_allowed($1) r', [path]), true, path);
    console.log('user recap: ok');
} finally { await q('ROLLBACK'); await c.end(); }
