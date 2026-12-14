import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeHydrated, shouldPoll, withAccountList } from '../app/veyrnox/_lib/jobWindow.js';

const row = (job_id, state) => ({ job_id, state });

test('mergeHydrated replaces the hydrated head and keeps the un-hydrated tail', () => {
    const prev = [row('a', 'queued'), row('b', 'queued'), row('c', 'queued')];
    const results = [row('a', 'succeeded'), row('b', 'failed')];
    assert.deepEqual(mergeHydrated(prev, results), [
        row('a', 'succeeded'), row('b', 'failed'), row('c', 'queued'),
    ]);
});

test('mergeHydrated is a no-op tail when the whole list was hydrated', () => {
    const prev = [row('a', 'queued')];
    assert.deepEqual(mergeHydrated(prev, [row('a', 'running')]), [row('a', 'running')]);
});

test('shouldPoll never reaches past the visible window', () => {
    const rows = [row('a', 'running'), row('b', 'queued'), row('c', 'queued')];
    assert.deepEqual(rows.map((r, i) => shouldPoll(r, i, 2)), [true, true, false]);
});

test('shouldPoll skips settled rows inside the window', () => {
    assert.equal(shouldPoll(row('a', 'succeeded'), 0, 12), false);
    assert.equal(shouldPoll(row('a', 'failed'), 0, 12), false);
});

test('old work this browser remembers never stands in front of the account list: the newest comes first', () => {
    const now = Date.now();
    const remembered = [['new', 5 * 60], ['old-1', 9 * 86400], ['old-2', 10 * 86400]].map(([id, ago]) => ({ ...row(id, 'queued'), submitted_at: now - ago * 1000 }));
    const account = [row('made-on-the-phone', 'succeeded'), row('new', 'succeeded')];
    assert.deepEqual(withAccountList(remembered, account, now).map((r) => r.job_id), ['made-on-the-phone', 'new']);
    const justSent = { ...row('just-sent', 'queued'), submitted_at: now - 3000 };
    assert.deepEqual(withAccountList([justSent, ...remembered], account, now).map((r) => r.job_id), ['just-sent', 'made-on-the-phone', 'new']);
    assert.deepEqual(withAccountList([row('no-time', 'queued')], account, now), account);
});
