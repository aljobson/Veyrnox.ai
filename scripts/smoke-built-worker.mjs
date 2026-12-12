#!/usr/bin/env node
// Starts the built Worker (.open-next, via `wrangler dev`) and requests a few
// public pages. Run after `npm run build:worker`. Needs no secrets: the
// Supabase key set is a throwaway static JWKS in .dev.vars (middleware.js
// reads SUPABASE_JWKS), and no handler here talks to a database.
// Born of the 2026-10-19 outage: next 16.4.2 + adapter 1.20.8 built green and
// answered every page with 500 "Unexpected loadManifest(...) call!".
import { spawn } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';

const PORT = Number(process.env.SMOKE_PORT || 8797);
const BASE = `http://127.0.0.1:${PORT}`;
const SUPABASE_URL = (process.env.SMOKE_SUPABASE_URL || 'http://127.0.0.1:54321').replace(/\/+$/, '');
const PATHS = ['/', '/pricing', '/publish', '/robots.txt', '/sitemap.xml'];
const POISON = /loadManifest|Unexpected loadManifest|preview-props/i;
const STARTUP_MS = 120_000;

if (!existsSync('.open-next/worker.js')) {
    console.error('smoke: .open-next/worker.js missing, run `npm run build:worker` first');
    process.exit(2);
}
const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = keys.publicKey.export({ format: 'jwk' });
/** A token for the throwaway key. aal2, so no second-factor lookup goes to a database. */
function callerToken() {
    const now = Math.floor(Date.now() / 1000), part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const text = `${part({ alg: 'ES256', kid: 'smoke', typ: 'JWT' })}.${part({ iss: `${SUPABASE_URL}/auth/v1`, aud: 'authenticated',
        sub: '11111111-1111-4111-8111-111111111111', role: 'authenticated', aal: 'aal2', iat: now, exp: now + 600 })}`;
    return `${text}.${sign('sha256', Buffer.from(text), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
// One route file serves the music video addresses by comparing the request's own path with the segments Next decoded
// (ADR-0381). Only a running Worker shows that the two agree. Every answer here comes before any database call. 'flagged' is 404 with the flag off and a refused
// empty input (400) with it on: both show the handler was reached.
const ID = '22222222-2222-4222-8222-222222222222', VIDEOS = '/api/v1/music/videos';
const ROUTED = [
    ['HEAD', `${VIDEOS}/not-a-uuid`, 400, null],
    ['GET', `${VIDEOS}/not-a-uuid`, 400, 'request_id_invalid'], ['POST', `${VIDEOS}/not-a-uuid/cancel`, 400, 'request_id_invalid'],
    ['GET', `${VIDEOS}/song`, 'flagged'], ['POST', `${VIDEOS}/quote`, 'flagged'],
    ['POST', `${VIDEOS}/redo-quote`, 'flagged'], ['POST', `${VIDEOS}/submit`, 'flagged'],
    ['GET', `${VIDEOS}?limit=0`, 400, null], ['POST', VIDEOS, 405, 'method_not_allowed'], ['DELETE', `${VIDEOS}/${ID}`, 405, 'method_not_allowed'],
    ['POST', `${VIDEOS}/%73ubmit`, 404, 'not_found'], ['GET', `${VIDEOS}/%73ong`, 404, 'not_found'], ['GET', `${VIDEOS}/index`, 404, 'not_found'],
    ['POST', `${VIDEOS}/${ID}/%63ancel`, 404, 'not_found'], ['POST', `${VIDEOS}/${ID}/x/cancel`, 404, 'not_found'],
];
writeFileSync('.dev.vars', `SUPABASE_URL=${SUPABASE_URL}\nSUPABASE_JWKS='${JSON.stringify({ keys: [{ ...jwk, kid: 'smoke', alg: 'ES256', use: 'sig' }] })}'\n`);

const child = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
});
let log = '';
for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; });
let exited = false;
child.on('exit', () => { exited = true; });

function cleanup() {
    rmSync('.dev.vars', { force: true });
    // wrangler spawns workerd/esbuild: kill the whole group, or they keep the job alive.
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
}
async function waitUp() {
    const until = Date.now() + STARTUP_MS;
    while (Date.now() < until) {
        if (exited) throw new Error('wrangler dev exited before it was ready');
        try { await fetch(`${BASE}/robots.txt`); return; } catch { await new Promise((r) => setTimeout(r, 1000)); }
    }
    throw new Error(`wrangler dev not ready after ${STARTUP_MS / 1000}s`);
}

const failures = [];
try {
    await waitUp();
    for (const path of PATHS) {
        const res = await fetch(BASE + path, { redirect: 'manual' });
        const body = await res.text();
        const bad = res.status !== 200 ? `status ${res.status}` : POISON.test(body) ? 'body contains a loadManifest/preview-props error' : '';
        console.log(`${bad ? 'FAIL' : 'ok  '} ${path} -> ${res.status}${bad ? ` (${bad})` : ''}`);
        if (bad) failures.push(`${path}: ${bad}; body starts: ${body.slice(0, 200).replace(/\s+/g, ' ')}`);
    }
    for (const [method, path, status, error] of ROUTED) {
        const res = await fetch(BASE + path, { method, redirect: 'manual', headers: { authorization: `Bearer ${callerToken()}`, 'content-type': 'application/json' },
            ...(['GET', 'HEAD'].includes(method) ? {} : { body: '{}' }) });
        const body = await res.text();
        let got = null;
        try { got = JSON.parse(body).error; } catch { /* reported below */ }
        const ok = status === 'flagged'
            ? (res.status === 404 && got === 'music_video_unavailable') || (res.status === 400 && got && got !== 'not_found')
            : res.status === status && (error === null || got === error);
        console.log(`${ok ? 'ok  ' : 'FAIL'} ${method} ${path} -> ${res.status} ${got}`);
        if (!ok) failures.push(`${method} ${path}: wanted ${status} ${error ?? ''}, got ${res.status}: ${body.slice(0, 200)}`);
    }
    for (const path of [VIDEOS, `${VIDEOS}/submit`]) {
        const res = await fetch(BASE + path, { method: path === VIDEOS ? 'GET' : 'POST' });
        console.log(`${res.status === 401 ? 'ok  ' : 'FAIL'} ${path} without a token -> ${res.status}`);
        if (res.status !== 401) failures.push(`${path} without a token: wanted 401, got ${res.status}`);
    }
    if (POISON.test(log)) failures.push('wrangler log contains a loadManifest/preview-props error');
} catch (e) {
    failures.push(String(e.message || e));
} finally {
    cleanup();
}
if (failures.length) {
    console.error('\nworker smoke FAILED:\n- ' + failures.join('\n- '));
    console.error('\n--- wrangler output (tail) ---\n' + log.split('\n').slice(-40).join('\n'));
    process.exit(1);
}
console.log('worker smoke passed');
process.exit(0);
