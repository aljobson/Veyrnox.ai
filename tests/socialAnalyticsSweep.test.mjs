import test from 'node:test';
import assert from 'node:assert/strict';
import { runAnalyticsSweep, BATCH } from '../lib/socialAnalyticsSweep.js';
import { tokenCryptoConfig, encryptToken } from '../lib/social/tokenCrypto.js';

const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'test-service' };
const cryptoCfg = tokenCryptoConfig({ SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') });
const now = new Date('2026-10-03T23:30:00Z');

async function account(overrides = {}) {
    return {
        account_id: 'a-1', network: 'instagram', external_account_id: 'ig-42',
        access_token_enc: await encryptToken('plain-token', cryptoCfg), ...overrides,
    };
}

async function withRpc(handlers, run) {
    const real = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init) => {
        const name = new URL(url).pathname.split('/').pop();
        const args = JSON.parse(init.body);
        calls.push({ name, args });
        const handler = handlers[name];
        if (!handler) throw new Error(`unexpected rpc: ${name}`);
        return Response.json(await handler(args));
    };
    try { await run(calls); } finally { globalThis.fetch = real; }
}

test('refuses to run without a supabase config or a valid encryption key', async () => {
    assert.deepEqual(await runAnalyticsSweep({ cfg: {}, cryptoCfg }), { ok: false, skipped: 'not_configured' });
    assert.deepEqual(await runAnalyticsSweep({ cfg, cryptoCfg: null }), { ok: false, skipped: 'not_configured' });
});

test('claims only networks it has a fetcher for; nothing due is a clean no-op', async () => {
    await withRpc({ claim_social_analytics_reads: async () => [] }, async (calls) => {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, fetchers: { instagram: async () => ({}) }, now });
        assert.deepEqual(out, { ok: true, claimed: 0, synced: 0, failed: 0, errors: 0 });
        assert.deepEqual(calls, [{ name: 'claim_social_analytics_reads', args: { p_limit: BATCH, p_networks: ['instagram'], p_paid_only: false } }]);
    });
});

test('asks for paid X accounts only while Publish Plans are switched on', async () => {
    await withRpc({ claim_social_analytics_reads: async () => [] }, async (calls) => {
        await runAnalyticsSweep({ cfg, cryptoCfg, now, env: { PUBLISH_RUNTIME_FLAGS: '{"plans":"true"}' } });
        assert.equal(calls[0].args.p_paid_only, true);
    });
});

test('uses the earlier claim until the database has the new one, and only for that reason', async () => {
    const real = globalThis.fetch;
    const run = async (refusal) => {
        const names = [];
        globalThis.fetch = async (url, init) => {
            const name = new URL(url).pathname.split('/').pop();
            names.push([name, JSON.parse(init.body)]);
            return name === 'claim_social_analytics_reads' ? refusal() : Response.json([]);
        };
        try { return { out: await runAnalyticsSweep({ cfg, cryptoCfg, now, fetchers: { twitter: async () => ({}) } }), names }; }
        finally { globalThis.fetch = real; }
    };
    const missing = await run(() => Response.json({ code: 'PGRST202',
        message: 'Could not find the function public.claim_social_analytics_reads(p_limit, p_networks, p_paid_only) in the schema cache' }, { status: 404 }));
    assert.equal(missing.out.ok, true);
    assert.deepEqual(missing.names[1], ['claim_social_analytics_accounts', { p_limit: BATCH, p_networks: ['twitter'] }]);
    const broken = await run(() => Response.json({ message: 'boom' }, { status: 500 }));
    assert.deepEqual(broken.out, { ok: false, error: 'claim_failed' });
    assert.equal(broken.names.length, 1, 'an outage never falls back to reading everything');
});

test('X is asked only for posts since the date the claim gives, and for everything without one', async () => {
    const real = globalThis.fetch;
    const rows = [
        await account({ account_id: 'a-week', network: 'twitter', external_account_id: '1', access_token_enc: await encryptToken('token-1', cryptoCfg), token_expires_at: '2026-10-04T23:30:00Z', read_since: '2026-09-26T23:30:00.123456+00:00' }),
        await account({ account_id: 'a-first', network: 'twitter', external_account_id: '2', access_token_enc: await encryptToken('token-2', cryptoCfg), token_expires_at: '2026-10-04T23:30:00Z', read_since: null }),
    ];
    const starts = {};
    globalThis.fetch = async (url, init) => {
        const u = new URL(url);
        if (u.hostname !== 'api.x.com') return Response.json(u.pathname.endsWith('claim_social_analytics_reads') ? rows : { ok: true, posts: 0 });
        // The accounts are read side by side, so the answer goes by the token and not by who asks first.
        if (u.pathname === '/2/users/me') return Response.json({ data: { id: new Headers(init.headers).get('authorization').split('token-')[1], public_metrics: { followers_count: 1 } } });
        starts[u.pathname] = u.searchParams.get('start_time');
        return Response.json({ meta: { result_count: 0 } });
    };
    try {
        assert.equal((await runAnalyticsSweep({ cfg, cryptoCfg, now })).synced, 2);
        assert.deepEqual(starts, { '/2/users/1/tweets': '2026-09-26T23:30:00Z', '/2/users/2/tweets': null });
    } finally { globalThis.fetch = real; }
});

test('a failed claim is reported, not thrown', async () => {
    await withRpc({}, async () => {
        assert.deepEqual(await runAnalyticsSweep({ cfg, cryptoCfg, now }), { ok: false, error: 'claim_failed' });
    });
});

test('decrypts the token, fetches, and records the result under the UTC date', async () => {
    const row = await account();
    const seen = [];
    await withRpc({
        claim_social_analytics_reads: async () => [row],
        record_social_analytics: async () => ({ ok: true, posts: 1 }),
    }, async (calls) => {
        const out = await runAnalyticsSweep({
            cfg, cryptoCfg, now,
            fetchers: { instagram: async (token, acct) => { seen.push([token, acct.account_id]); return { metrics: { followers: 9 }, posts: [{ id: 'm-1' }] }; } },
        });
        assert.deepEqual(out, { ok: true, claimed: 1, synced: 1, failed: 0, errors: 0 });
        assert.deepEqual(seen, [['plain-token', 'a-1']]);
        assert.deepEqual(calls[1], { name: 'record_social_analytics', args: {
            p_account_id: 'a-1', p_metric_date: '2026-10-03', p_metrics: { followers: 9 }, p_posts: [{ id: 'm-1' }],
        } });
    });
});

test('asks Instagram for insights only for an account that was granted the permission', async () => {
    const real = globalThis.fetch;
    const graph = [];
    const rows = [
        await account({ account_id: 'a-basic', scopes_granted: ['instagram_business_basic'] }),
        await account({ account_id: 'a-insights', scopes_granted: ['instagram_business_basic', 'instagram_business_manage_insights'] }),
    ];
    globalThis.fetch = async (url, init) => {
        const u = new URL(url);
        if (u.hostname === 'graph.instagram.com') {
            graph.push(u.pathname);
            return Response.json(u.pathname.endsWith('/media') ? { data: [] } : u.pathname.endsWith('/insights') ? { data: [] } : { followers_count: 1 });
        }
        const name = u.pathname.split('/').pop();
        return Response.json(name === 'claim_social_analytics_reads' ? rows : { ok: true, posts: 0 });
    };
    try {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, now });
        assert.deepEqual(out, { ok: true, claimed: 2, synced: 2, failed: 0, errors: 0 });
        assert.deepEqual(graph.toSorted(), ['/v25.0/me', '/v25.0/me/media', '/v25.0/me', '/v25.0/me/media', '/v25.0/me/insights'].toSorted());
    } finally { globalThis.fetch = real; }
});

test('one account failing is recorded on that account and does not stop the next', async () => {
    const rows = [await account({ account_id: 'a-bad' }), await account({ account_id: 'a-undecryptable', access_token_enc: '\\x00' }), await account({ account_id: 'a-good' })];
    await withRpc({
        claim_social_analytics_reads: async () => rows,
        record_social_analytics_failure: async () => ({ ok: true }),
        record_social_analytics: async () => ({ ok: true, posts: 0 }),
    }, async (calls) => {
        const out = await runAnalyticsSweep({
            cfg, cryptoCfg, now,
            fetchers: { instagram: async (token, acct) => {
                if (acct.account_id === 'a-bad') throw new Error('Session has expired');
                return { metrics: {}, posts: [] };
            } },
        });
        assert.deepEqual(out, { ok: true, claimed: 3, synced: 1, failed: 2, errors: 0 });
        const byAccount = id => calls.find(call => call.args.p_account_id === id);
        assert.deepEqual(byAccount('a-bad'), { name: 'record_social_analytics_failure', args: { p_account_id: 'a-bad', p_error: 'Session has expired' } });
        assert.equal(byAccount('a-undecryptable').name, 'record_social_analytics_failure');
        assert.equal(byAccount('a-good').name, 'record_social_analytics');
    });
});

test('an account disconnected mid-fetch counts as failed; a report that throws counts as an error', async () => {
    const rows = [await account({ account_id: 'a-gone' }), await account({ account_id: 'a-db-down' })];
    await withRpc({
        claim_social_analytics_reads: async () => rows,
        record_social_analytics: async (args) => {
            if (args.p_account_id === 'a-db-down') throw new Error('db down');
            return { ok: false, code: 'ACCOUNT_NOT_FOUND' };
        },
    }, async () => {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, fetchers: { instagram: async () => ({ metrics: {}, posts: [] }) } });
        assert.deepEqual(out, { ok: true, claimed: 2, synced: 0, failed: 1, errors: 1 });
    });
});

test('the default claim includes every built-in analytics adapter', async () => {
    await withRpc({ claim_social_analytics_reads: async () => [] }, async (calls) => {
        await runAnalyticsSweep({ cfg, cryptoCfg, now });
        assert.deepEqual(new Set(calls[0].args.p_networks), new Set(['instagram', 'youtube', 'tiktok', 'twitter']));
    });
});

test('YouTube refresh encrypts and persists the access token before analytics, preserving the refresh token', async () => {
    const { decryptToken } = await import('../lib/social/tokenCrypto.js');
    const row = await account({ network: 'youtube', token_expires_at: '2026-10-03T23:00:00Z', refresh_token_enc: await encryptToken('refresh-token', cryptoCfg) });
    const events = [];
    await withRpc({
        claim_social_analytics_reads: async () => [row],
        update_social_account_token: async (args) => {
            events.push('persist');
            assert.equal(await decryptToken(args.p_access_token_enc, cryptoCfg), 'new-access');
            assert.equal(args.p_token_expires_at, '2026-10-04T00:30:00Z');
            assert.equal('p_refresh_token_enc' in args, false);
            return { ok: true };
        },
        record_social_analytics: async () => ({ ok: true }),
    }, async () => {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, youtubeCfg: { clientId: 'fixture', clientSecret: 'fixture' },
            refreshYoutube: async (config, token) => { assert.equal(token, 'refresh-token'); events.push('refresh'); return { accessToken: 'new-access', expiresAt: '2026-10-04T00:30:00Z' }; },
            fetchers: { youtube: async (token) => { assert.equal(token, 'new-access'); events.push('fetch'); return { metrics: { views: 20 }, posts: [] }; } },
        });
        assert.equal(out.synced, 1);
        assert.deepEqual(events, ['refresh', 'persist', 'fetch']);
    });
});

test('a still-valid YouTube token needs no refresh configuration or update', async () => {
    const row = await account({ network: 'youtube', token_expires_at: '2026-10-04T00:30:00Z' });
    await withRpc({ claim_social_analytics_reads: async () => [row], record_social_analytics: async () => ({ ok: true }) }, async () => {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, youtubeCfg: null, fetchers: { youtube: async (token) => { assert.equal(token, 'plain-token'); return {}; } } });
        assert.equal(out.synced, 1);
    });
});

test('X refresh atomically persists the rotated encrypted token pair before analytics', async () => {
    const { decryptToken } = await import('../lib/social/tokenCrypto.js');
    const row = await account({ network: 'twitter', external_account_id: 'x-1', token_expires_at: '2026-10-03T23:00:00Z',
        refresh_token_enc: await encryptToken('old-refresh', cryptoCfg) });
    const events = [];
    await withRpc({
        claim_social_analytics_reads: async () => [row],
        rotate_extended_social_tokens: async (args) => {
            events.push('persist');
            assert.equal(args.p_network, 'twitter');
            assert.equal(args.p_expected_access_token_enc, row.access_token_enc);
            assert.equal(args.p_expected_refresh_token_enc, row.refresh_token_enc);
            assert.equal(await decryptToken(args.p_access_token_enc, cryptoCfg), 'new-access');
            assert.equal(await decryptToken(args.p_refresh_token_enc, cryptoCfg), 'rotated-refresh');
            assert.equal(args.p_token_expires_at, '2026-10-04T01:30:00Z');
            return { ok: true };
        },
        record_social_analytics: async () => ({ ok: true }),
    }, async () => {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, twitterCfg: {},
            refreshTwitter: async (_, token) => { events.push('refresh'); assert.equal(token, 'old-refresh');
                return { accessToken: 'new-access', refreshToken: 'rotated-refresh', expiresAt: '2026-10-04T01:30:00Z' }; },
            fetchers: { twitter: async (token) => { events.push('fetch'); assert.equal(token, 'new-access'); return { metrics: {}, posts: [] }; } },
        });
        assert.equal(out.synced, 1);
        assert.deepEqual(events, ['refresh', 'persist', 'fetch']);
    });
});

for (const failure of ['missing-refresh', 'missing-config', 'refresh-rejected', 'disconnected']) {
    test(`X ${failure} is isolated and never fetches with an unpersisted token`, async () => {
        const row = await account({ network: 'twitter', token_expires_at: '2026-10-03T23:00:00Z',
            refresh_token_enc: failure === 'missing-refresh' ? null : await encryptToken('refresh', cryptoCfg) });
        const good = await account({ account_id: 'good', network: 'twitter', token_expires_at: '2026-10-04T01:30:00Z' });
        let fetched = 0;
        await withRpc({ claim_social_analytics_reads: async () => [row, good],
            rotate_extended_social_tokens: async () => null,
            record_social_analytics_failure: async (args) => { assert.equal(args.p_account_id, row.account_id); assert.ok(!args.p_error.includes('private')); return { ok: true }; },
            record_social_analytics: async () => ({ ok: true }),
        }, async () => {
            const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, twitterCfg: failure === 'missing-config' ? null : {},
                refreshTwitter: async () => { if (failure === 'refresh-rejected') throw new Error('private vendor response');
                    return { accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: '2026-10-04T01:30:00Z' }; },
                fetchers: { twitter: async () => { fetched++; return {}; } },
            });
            assert.equal(out.failed, 1); assert.equal(out.synced, 1); assert.equal(fetched, 1);
        });
    });
}

for (const failure of ['missing-refresh', 'missing-config', 'refresh-rejected', 'disconnected', 'persist-error']) {
    test(`YouTube ${failure} is recorded and does not stop the next account`, async () => {
        const row = await account({ network: 'youtube', token_expires_at: '2026-10-03T23:00:00Z', refresh_token_enc: failure === 'missing-refresh' ? null : await encryptToken('refresh', cryptoCfg) });
        const good = await account({ account_id: 'good', network: 'youtube', token_expires_at: '2026-10-04T00:30:00Z' });
        let fetched = 0;
        await withRpc({
            claim_social_analytics_reads: async () => [row, good],
            update_social_account_token: async () => { if (failure === 'persist-error') throw new Error('db down'); return null; },
            record_social_analytics_failure: async (args) => { assert.equal(args.p_account_id, row.account_id); assert.ok(!args.p_error.includes('upstream private')); return { ok: true }; },
            record_social_analytics: async () => ({ ok: true }),
        }, async () => {
            const out = await runAnalyticsSweep({ cfg, cryptoCfg, now,
                youtubeCfg: failure === 'missing-config' ? null : {},
                refreshYoutube: async () => { if (failure === 'refresh-rejected') throw new Error('upstream private'); return { accessToken: 'new-access', expiresAt: '2026-10-04T00:30:00Z' }; },
                fetchers: { youtube: async () => { fetched++; return {}; } },
            });
            assert.equal(out.failed, 1);
            assert.equal(out.synced, 1);
            assert.equal(fetched, 1);
        });
    });
}

test('TikTok refresh atomically persists encrypted token pair, identity and actual scopes before fetching', async () => {
    const { decryptToken } = await import('../lib/social/tokenCrypto.js');
    const row = await account({ network: 'tiktok', external_account_id: 'open-1', scopes_granted: ['user.info.stats', 'video.list'],
        token_expires_at: '2026-10-03T23:00:00Z', refresh_token_enc: await encryptToken('old-refresh', cryptoCfg) });
    const events = [];
    await withRpc({
        claim_social_analytics_reads: async () => [row],
        rotate_tiktok_account_tokens: async (args) => {
            events.push('persist');
            assert.equal(args.p_expected_access_token_enc, row.access_token_enc);
            assert.equal(args.p_expected_refresh_token_enc, row.refresh_token_enc);
            assert.equal(await decryptToken(args.p_access_token_enc, cryptoCfg), 'new-access');
            assert.equal(await decryptToken(args.p_refresh_token_enc, cryptoCfg), 'rotated-refresh');
            assert.deepEqual(args.p_scopes, ['video.list']);
            return { ok: true };
        }, record_social_analytics: async () => ({ ok: true }),
    }, async () => {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, tiktokCfg: {},
            refreshTiktok: async (_, token) => { events.push('refresh'); assert.equal(token, 'old-refresh');
                return { accessToken: 'new-access', refreshToken: 'rotated-refresh', expiresAt: '2026-10-04T23:30:00Z', externalAccountId: 'open-1', scopes: ['video.list'] }; },
            fetchers: { tiktok: async (token, acct) => { events.push('fetch'); assert.equal(token, 'new-access'); assert.deepEqual(acct.scopes_granted, ['video.list']); return {}; } },
        });
        assert.equal(out.synced, 1);
        assert.deepEqual(events, ['refresh', 'persist', 'fetch']);
    });
});

for (const failure of ['missing-grant', 'missing-refresh', 'missing-config', 'refresh-rejected', 'wrong-identity', 'disconnected']) {
    test(`TikTok ${failure} is isolated and never fetches with an unpersisted token`, async () => {
        const row = await account({ network: 'tiktok', scopes_granted: failure === 'missing-grant' ? [] : ['video.list'],
            token_expires_at: '2026-10-03T23:00:00Z', refresh_token_enc: failure === 'missing-refresh' ? null : await encryptToken('refresh', cryptoCfg) });
        const good = await account({ account_id: 'good', network: 'tiktok', scopes_granted: ['video.list'], token_expires_at: '2026-10-04T23:30:00Z' });
        let fetched = 0;
        await withRpc({ claim_social_analytics_reads: async () => [row, good], rotate_tiktok_account_tokens: async () => null,
            record_social_analytics_failure: async (args) => { assert.equal(args.p_account_id, row.account_id); assert.ok(!args.p_error.includes('private')); return { ok: true }; },
            record_social_analytics: async () => ({ ok: true }),
        }, async () => {
            const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, tiktokCfg: failure === 'missing-config' ? null : {},
                refreshTiktok: async () => { if (failure === 'refresh-rejected') throw new Error('private vendor response');
                    return { accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: '2026-10-04T23:30:00Z', externalAccountId: failure === 'wrong-identity' ? 'foreign' : row.external_account_id, scopes: ['video.list'] }; },
                fetchers: { tiktok: async () => { fetched++; return {}; } },
            });
            assert.equal(out.failed, 1); assert.equal(out.synced, 1); assert.equal(fetched, 1);
        });
    });
}

test('posting cache is refreshed only when enabled and metrics recorded, and cache failure preserves ingestion', async () => {
    const row = await account();
    for (const enabled of [false, true]) {
        await withRpc({ claim_social_analytics_reads: async () => [row], record_social_analytics: async () => ({ ok: true }),
            refresh_social_posting_insights: async () => { throw new Error('cache down'); },
        }, async (calls) => {
            const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, postingInsightsOn: enabled,
                fetchers: { instagram: async () => ({ metrics: {}, posts: [] }) } });
            assert.equal(out.synced, 1); assert.equal(out.failed, 0); assert.equal(out.errors, enabled ? 1 : 0);
            assert.equal(calls.some((c) => c.name === 'refresh_social_posting_insights'), enabled);
        });
    }
});

// The observable contract is per account; accounts can finish in any order.
test('mixed accounts retain counters and record before insights even when failure reporting rejects', async () => {
    const rows = await Promise.all(['bad', 'good-1', 'good-2'].map(account_id => account({ account_id })));
    await withRpc({
        claim_social_analytics_reads: async () => rows,
        record_social_analytics_failure: async () => { throw new Error('report failure'); },
        record_social_analytics: async () => ({ ok: true }),
        refresh_social_posting_insights: async () => ({ ok: true }),
    }, async calls => {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, postingInsightsOn: true,
            fetchers: { instagram: async (_, row) => {
                if (row.account_id === 'bad') throw new Error('fetch failure');
                return { metrics: { followers: 1 }, posts: [] };
            } },
        });
        assert.deepEqual(out, { ok: true, claimed: 3, synced: 2, failed: 1, errors: 1 });
        for (const id of ['good-1', 'good-2']) assert.deepEqual(calls.filter(c => c.args.p_account_id === id).map(c => c.name),
            ['record_social_analytics', 'refresh_social_posting_insights']);
    });
});

test('starts another account while the first provider read is blocked', { timeout: 5000 }, async () => {
    const rows = await Promise.all(['first', 'second'].map(account_id => account({ account_id })));
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const started = [];
    await withRpc({ claim_social_analytics_reads: async () => rows, record_social_analytics: async () => ({ ok: true }) }, async () => {
        const out = await runAnalyticsSweep({ cfg, cryptoCfg, now, fetchers: { instagram: async (_, row) => {
            started.push(row.account_id);
            if (row.account_id === 'first') await gate;
            else release();
            return {};
        } } });
        assert.equal(out.synced, 2);
        assert.equal(started.length, 2);
    });
});
