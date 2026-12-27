import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerProofReceipts, proofCost } from '../lib/ownerProofReceipts.js';

const env = { CRUN_ENABLED: 'true', CRUN_API_KEY: 'fixture', APP_RUNTIME_FLAGS: '{"ownerProof":true}' };
const req = (aal = 'aal2', client = '') => new Request('https://veyrnox.test/api/v1/owner-proof?review=receipts', { headers: {
    'x-veyrnox-auth-id': 'owner-fixture', 'x-veyrnox-auth-aal': aal, 'x-veyrnox-auth-client-id': client,
} });
async function read(table, args) {
    if (table === 'users') {
        assert.match(args.filter, /^auth_id=eq.owner-fixture/);
        return [{ id: 'verified-user', is_admin: true }];
    }
    assert.equal(table, 'jobs');
    assert.equal(args.limit, 5);
    assert.match(args.filter, /^user_id=eq.verified-user&provider=eq.crun&state=eq.STORED&inputs->>owner_proof=eq.true&/);
    return [{ id: '12345678-private', model_id: 'seedance-2.5-edit', credits: 417, provider_job_id: 'task-for-proof', created_at: '2026-12-27' }];
}

test('proof receipts never request costs for ordinary sessions, private API callers or a revoked admin', async () => {
    const unexpected = () => assert.fail('unexpected read');
    for (const input of [req('aal1'), req('aal2', 'oauth')]) {
        assert.equal(await ownerProofReceipts(input, {}, { read: unexpected, request: unexpected, env }), null);
    }
    for (const user of [[], [{ is_admin: false }]]) {
        assert.equal(await ownerProofReceipts(req(), {}, { read: async () => user, request: unexpected, env }), null);
    }
});

test('only owned stored proofs are billed, without disclosing source media, provider task IDs or credentials', async () => {
    const request = async (url, init) => {
        assert.equal(String(url), 'https://api.crun.ai/api/v1/client/job/TaskInfo?task_id=task-for-proof');
        assert.equal(init.method, 'GET');
        assert.equal(init.redirect, 'manual');
        assert.equal(init.headers['X-API-KEY'], 'fixture');
        return Response.json({ code: 200, data: { task_id: 'task-for-proof', credits: '277.66', status: 'success', result: { media_urls: ['private'] } } });
    };
    const rows = await ownerProofReceipts(req(), {}, { read, request, env });
    assert.deepEqual(rows, [{ job: '12345678', credits: 417, created: '2026-12-27',
        charge: { billed: 277.66, minimum: 417, covered: true } }]);
});

test('unavailable, mismatched or failed receipts never pass the price check', async () => {
    for (const data of [{ status: 'failed', credits: 2 }, { status: 'pending' }, { status: 'success', credits: 2 }, { status: 'success', task_id: 'another', credits: 2 }, { status: 'success' }]) {
        const rows = await ownerProofReceipts(req(), {}, { read, request: async () => Response.json({ code: 200, data }), env });
        assert.equal(rows[0].charge, null);
    }
    for (const input of [0, -1, '1.12.3', '22cr', null, '0.000000001', '0x100', true]) assert.equal(proofCost(input, 429), null);
    assert.equal(proofCost(286, 429).covered, true);
    assert.equal(proofCost('286.000001', 429).covered, false);
});
