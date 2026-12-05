#!/usr/bin/env node
/**
 * Is the zero-grant signup wall applied in production right now?
 *
 * Migration 0659 replaces both auth triggers with provision-only functions,
 * pins starter/free allowances to zero and disables check-in grants. Auth
 * confirmation settings no longer control provider spend once it is applied.
 * CAPTCHA remains required to protect the email quota from scripted signups.
 *
 * Reads only public config: the publishable key from wrangler.jsonc and the
 * anon-callable applied_migration_names() ledger. No secret.
 *
 * Exit 0 = hard wall applied. Exit 1 = zero-grant wall missing or CAPTCHA off.
 * Exit 2 = could not tell.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function publicConfig() {
    const raw = readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8');
    const url = (/https:\/\/[a-z0-9]+\.supabase\.co/.exec(raw) || [])[0];
    const key = (/sb_publishable_[A-Za-z0-9_-]+/.exec(raw) || [])[0];
    if (!url || !key) throw new Error('could not read SUPABASE_URL / publishable key from wrangler.jsonc');
    return { url, key };
}

async function authSettings({ url, key }) {
    const res = await fetch(new URL('/auth/v1/settings', url), {
        headers: { apikey: key },
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`/auth/v1/settings answered ${res.status}`);
    return res.json();
}

async function appliedMigrations({ url, key }) {
    const res = await fetch(new URL('/rest/v1/rpc/applied_migration_names', url), {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`applied_migration_names answered ${res.status}`);
    const rows = await res.json();
    return new Set(rows.map((r) => (typeof r === 'string' ? r : r && r.name)).filter(Boolean));
}

// Is Attack Protection (CAPTCHA) actually on? Neither /auth/v1/settings nor the
// migration ledger says, so this is the same invisible-switch problem as
// autoconfirm — ADR-0026 made Turnstile load-bearing against the 200/day email
// quota, and nothing could tell you it had been turned off again.
//
// GoTrue rejects a request carrying no captcha_token with captcha_failed
// BEFORE it evaluates the credentials, so a deliberately invalid login is a
// definitive probe that cannot sign anything in. The address uses the reserved
// .invalid TLD (RFC 2606), so it can never belong to a real account, and a
// password grant sends no email either way.
//
// true = enforced, false = off, null = throttled, so we could not tell.
async function captchaEnforced({ url, key }) {
    const res = await fetch(new URL('/auth/v1/token?grant_type=password', url), {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            email: 'signup-gate-probe@veyrnox.invalid',
            password: 'this-probe-never-authenticates',
        }),
        signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (data && data.error_code === 'captcha_failed') return true;
    // GoTrue throttles repeated bad logins. That says nothing about CAPTCHA.
    if (res.status === 429) return null;
    return false;
}

let cfg;
try {
    cfg = publicConfig();
} catch (err) {
    console.error(`could not read public config: ${err.message}`);
    process.exit(2);
}

let settings;
let applied;
let captcha;
try {
    [settings, applied, captcha] = await Promise.all([
        authSettings(cfg),
        appliedMigrations(cfg),
        captchaEnforced(cfg),
    ]);
} catch (err) {
    // "Could not check" is never a pass — same rule as the migration ledger.
    console.error(`could not check the signup gate: ${err.message}`);
    process.exit(2);
}

const autoconfirm = settings.mailer_autoconfirm === true;
const signupOpen = settings.disable_signup === false;
const has0659 = [...applied].some((n) => n.startsWith('0659'));

const problems = [];
if (captcha === null) {
    // Same rule as the two fetches above: could not check is never a pass.
    console.error('could not check the signup gate: the CAPTCHA probe was rate limited; re-run.');
    process.exit(2);
}
if (!captcha) {
    problems.push(
        'CAPTCHA is OFF: /auth/v1/token accepted a request with no captcha_token. Nothing\n' +
        '    throttles scripted sign-ups, and every one of them spends from the 200/day\n' +
        '    Cloudflare Email Sending quota, which locks real users out of confirming.\n' +
        '    Turn Attack Protection back on in Supabase Auth (ADR-0026).'
    );
}
if (!has0659) {
    problems.push(
        'migration 0659 is not applied: production may still mint signup, starter, trial, check-in\n' +
        '    or model allowance credits. Apply the zero-grant hard-paywall migration before release.'
    );
}

console.log('signup gate');
console.log(`  mailer_autoconfirm : ${autoconfirm ? 'ON' : 'off'} (does not grant credits under 0659)`);
console.log(`  signup             : ${signupOpen ? 'open' : 'disabled'}`);
console.log(`  migration 0659     : ${has0659 ? 'applied' : 'NOT APPLIED  <- zero-grant wall missing'}`);
console.log(`  captcha            : ${captcha ? 'enforced' : 'OFF  <- scripted sign-ups are unthrottled'}`);
console.log(`  providers          : ${Object.entries(settings.external || {}).filter(([, v]) => v).map(([k]) => k).join(', ')}`);

if (!problems.length) {
    console.log('\nGate closed: signups provision accounts but mint no credits.');
    process.exit(0);
}

console.error('\nZERO-GRANT SIGNUP WALL OPEN');
for (const p of problems) console.error(`  - ${p}`);
console.error('\n  The production migration ledger and auth protection must both remain healthy.');
process.exit(1);
