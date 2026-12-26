import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { ADMIN_PERMISSIONS } from '../lib/adminPermissions.js';
import { ADMIN_GROUPS, ADMIN_TABS, adminGroups } from '../lib/adminTabs.js';
import { change, compact, fillDays, labelledDays, share, sparkline, stack, ticks, usd } from '../app/veyrnox/_lib/adminCharts.mjs';

test('every admin page is in exactly one group, under a permission the matrix knows', () => {
  const root = new URL('../app/veyrnox/app/admin/', import.meta.url);
  const pages = readdirSync(root).filter((name) => !name.startsWith('_') && statSync(new URL(name, root)).isDirectory()).sort();
  const items = adminGroups(null).flatMap((group) => group.items);
  assert.deepEqual(items.map((item) => item.id).sort(), pages);
  for (const item of items) {
    assert.ok(ADMIN_PERMISSIONS.owner.includes(item.permission), item.id);
    assert.ok(item.label && item.note, item.id);
  }
  for (const tab of ADMIN_TABS) assert.equal(items.find((item) => item.id === tab.id).permission, tab.permission);
});

test('a role sees only its own sections; unknown permissions hide nothing', () => {
  const ids = (permissions) => adminGroups(permissions).flatMap((group) => group.items.map((item) => item.id));
  assert.deepEqual(ids(ADMIN_PERMISSIONS.finance), ['affiliates', 'payments', 'plans']);
  assert.deepEqual(ids(ADMIN_PERMISSIONS.moderator), ['reports', 'violations', 'appeals', 'music-comments', 'music-voices', 'cinema']);
  assert.deepEqual(ids([]), []);
  assert.equal(ids(null).length, ADMIN_GROUPS.flatMap((group) => group.items).length);
});

test('axis values cover the highest figure in whole, even steps', () => {
  for (const max of [0, 1, 3, 7, 36, 99, 817, 12_345]) {
    const steps = ticks(max);
    assert.ok(steps.at(-1) >= max && steps[0] === 0 && steps.every(Number.isInteger), String(max));
    assert.equal(new Set(steps.slice(1).map((v, i) => v - steps[i])).size, 1);
    assert.ok(steps.length <= 6, `${max}: ${steps}`);
  }
});

test('the last day is always labelled and labels never crowd', () => {
  for (const [length, width] of [[7, 300], [30, 240], [90, 900], [2, 700]]) {
    const days = labelledDays(length, width);
    assert.equal(days.at(-1), length - 1);
    for (let i = 1; i < days.length; i++) assert.ok(((days[i] - days[i - 1]) * width) / length >= 60);
  }
  assert.deepEqual(labelledDays(0, 300), []);
});

test('comparisons never divide by nothing or colour a neutral change', () => {
  assert.match(change(5, 0, 30).text, /^None in the previous 30 days$/);
  assert.match(change(0, 0, 30).text, /either$/);
  assert.deepEqual([change(15, 10, 7).tone, change(5, 10, 7).tone, change(15, 10, 7, false).tone, change(15, 10, 7, null).tone], ['good', 'bad', 'bad', 'neutral']);
  assert.equal(change(15, 10, 7).text, 'Up 50% on the previous 7 days');
});

test('shapes and labels follow the figures', () => {
  assert.deepEqual(stack({ a: 2, b: 3 }, [{ key: 'a' }, { key: 'b' }]).map(({ from, to }) => [from, to]), [[0, 2], [2, 5]]);
  assert.equal(sparkline([1], 100, 20), '');
  assert.equal(sparkline([0, 0], 100, 20), 'M2.0 18.0L98.0 18.0');
  assert.deepEqual([usd(1050), usd(null), compact(9999), compact(12_300), share(1, 4), share(0, 0)], ['$10.50', '$0.00', '9,999', '12.3K', '25.0%', '—']);
  const days = fillDays([{ day: '2026-12-25', views: 9 }], 'day', 3, new Date('2026-12-26T01:00:00Z'));
  assert.deepEqual(days, [{ day: '2026-12-24' }, { day: '2026-12-25', views: 9 }, { day: '2026-12-26' }]);
});

test('chart colours are defined for both themes', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  for (const tone of ['mint', 'sky', 'fail', 'money']) {
    assert.equal(css.match(new RegExp(`--vx-chart-${tone}: \\d+ \\d+ \\d+;`, 'g')).length, 3, `${tone}: dark, light and system light`);
    assert.ok(css.includes(`--color-vx-chart-${tone}: rgb(var(--vx-chart-${tone}))`));
  }
});
