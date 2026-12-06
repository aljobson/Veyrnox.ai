import test from 'node:test';
import assert from 'node:assert/strict';
import { pushActivity, ago, ACTIVITY_MAX } from '../app/veyrnox/_lib/music/beat/beatActivity.mjs';

test('newest first, immutable, and blank messages are ignored', () => {
  const a = pushActivity([], 'Saved', 1000), b = pushActivity(a, 'Exported', 2000);
  assert.deepEqual(b.map((x) => x.text), ['Exported', 'Saved']);
  assert.equal(a.length, 1);
  assert.equal(pushActivity(b, '   ', 3000), b);
  assert.equal(pushActivity(b, undefined, 3000), b);
});
test('the same message twice in a row is one entry with a count and the later time', () => {
  const list = pushActivity(pushActivity(pushActivity([], 'Saved', 1000), 'Saved', 5000), 'Saved', 9000);
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].count, list[0].at], [3, 9000]);
  assert.equal(pushActivity(pushActivity(list, 'Other', 9500), 'Saved', 9600).length, 3);
});
test('the list is capped and long text is trimmed', () => {
  let list = [];
  for (let i = 0; i < ACTIVITY_MAX + 10; i++) list = pushActivity(list, `Message ${i}`, i);
  assert.equal(list.length, ACTIVITY_MAX);
  assert.equal(list[0].text, `Message ${ACTIVITY_MAX + 9}`);
  assert.equal(pushActivity([], 'x'.repeat(1000))[0].text.length, 300);
});
test('relative time uses minutes and hours and never goes negative', () => {
  assert.equal(ago(1000, 1000, 'en'), 'now');
  assert.equal(ago(0, 120000, 'en'), '2 minutes ago');
  assert.equal(ago(0, 7200000, 'en'), '2 hours ago');
  assert.equal(ago(5000, 1000, 'en'), 'now');
  assert.ok(ago(0, 120000, 'de').includes('2'));
  assert.equal(typeof ago(0, 120000, 'not-a-locale-!!'), 'string');
});
