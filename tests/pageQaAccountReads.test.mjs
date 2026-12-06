import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { accountReadLimitPerBrowser, isAccountRead } from '../e2e/refreshPacer.mjs';

const root = path.resolve(import.meta.dirname, '..');
const LIMITER = /consume_account_read_request|accountReadLimit/;

// A route spends the shared per-account read bucket when it, or a module it imports, calls the limiter.
function limitedRoutes() {
  const seen = new Map();
  const uses = (file, depth = 0) => {
    if (seen.has(file)) return seen.get(file);
    seen.set(file, false);
    let source;
    try { source = readFileSync(path.join(root, file), 'utf8'); } catch { return false; }
    if (LIMITER.test(source)) { seen.set(file, true); return true; }
    if (depth > 6) return false;
    for (const [, spec] of source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const target = path.normalize(path.join(path.dirname(file), spec));
      for (const candidate of [target, `${target}.js`, `${target}.mjs`, `${target}/index.js`]) {
        try { readFileSync(path.join(root, candidate)); } catch { continue; }
        if (uses(candidate, depth + 1)) { seen.set(file, true); return true; }
        break;
      }
    }
    return false;
  };
  return execFileSync('git', ['ls-files', 'app/api/v1'], { cwd: root, encoding: 'utf8' }).split('\n')
    .filter((file) => file.endsWith('/route.js') && uses(file))
    .map((file) => `/${file.slice('app/'.length, -'/route.js'.length)}`);
}

test('page QA counts every route that spends the per-account read limit', () => {
  const routes = limitedRoutes();
  assert.ok(routes.includes('/api/v1/subscriptions') && routes.includes('/api/v1/account'), 'the scan finds the limiter');
  const missed = routes.filter((route) => !isAccountRead(route.replace(/\[\[?\.{0,3}[^\]]+\]\]?/g, 'x')));
  assert.deepEqual(missed, [], 'add these prefixes to ACCOUNT_READ_PREFIXES in e2e/refreshPacer.mjs');
});

test('unlimited and other-origin paths are not counted', () => {
  for (const pathname of ['/api/v1/jobs', '/api/v1/generations', '/api/auth/session', '/app/account', '/api/v1/accounting'])
    assert.equal(isAccountRead(pathname), false, pathname);
});

// The limiter allows 120 reads a minute per account (0117), and every runner signs in as the one
// staging test account (run 47663342948: 115 reads in the first signed-in minute refused a plan check).
test('all shards together stay under the per-account read limit', () => {
  const workflow = readFileSync(path.join(root, '.github/workflows/page-qa.yml'), 'utf8');
  const shards = [...workflow.matchAll(/'\d+\/(\d+)'/g)].map(([, n]) => Number(n));
  assert.ok(shards.length > 0, 'page-qa.yml lists its shards');
  for (const count of new Set([...shards, 1, 2, 4, 8])) {
    const perBrowser = accountReadLimitPerBrowser(`1/${count}`);
    assert.ok(perBrowser >= 1 && perBrowser * count <= 120 - 20, `${count} shards`);
  }
  assert.equal(accountReadLimitPerBrowser(''), accountReadLimitPerBrowser('1/1'));
});
