import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { checkinEnabled } from '../lib/checkin.js';

// The owner restored the daily check-in for good on 2027-01-01 (ADR-0257 amendment 2). It had been removed as a side
// effect of a large paywall change. Each place it needs is named here, so dropping one fails with the reason.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const SURFACES = {
  'the web invitation': ['app/veyrnox/app/template.js', /<CheckInHost \/>/],
  'the web Credits button': ['app/veyrnox/app/credits/page.js', /<CheckInEntry \/>/],
  'the phone invitation': ['apps/mobile/src/app/(app)/_layout.tsx', /<CheckInModal \/>/],
  'the phone Home button': ['apps/mobile/src/app/(app)/(tabs)/index.tsx', /<CheckInEntry unclaimedOnly \/>/],
  'the phone Credits button': ['apps/mobile/src/app/(app)/credits.tsx', /<CheckInEntry \/>/],
};
for (const [name, [file, mount]] of Object.entries(SURFACES)) {
  test(`daily check-in keeps ${name}`, () => assert.match(withoutComments(read(file)), mount, `${file}: ADR-0257 amendment 2`));
}

test('daily check-in is on with the production settings', () => {
  const vars = JSON.parse(read('wrangler.jsonc').match(/"APP_RUNTIME_FLAGS": ("(?:[^"\\]|\\.)*")/)[1]);
  assert.equal(checkinEnabled({ APP_RUNTIME_FLAGS: vars }), true);
});

test('the newest database claim is the paying-member one, not the disabled stub', () => {
  const dir = new URL('../packages/db/schema/supabase/', import.meta.url);
  const newest = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort()
    .filter((f) => /FUNCTION public\.daily_checkin\(/.test(readFileSync(new URL(f, dir), 'utf8'))).at(-1);
  const sql = readFileSync(new URL(newest, dir), 'utf8');
  assert.match(sql, /private\.paying_member\(u\.id\)/, newest);
  assert.match(sql, /ledger_grant\(u\.id, reward, 'grant:checkin'/, newest);
  assert.doesNotMatch(sql, /FEATURE_DISABLED/, newest);
});
