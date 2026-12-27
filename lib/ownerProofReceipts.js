import { nativeTrials, availableTrials } from './nativeTrials.js';
import { FRAME_OFFER } from './klingFrames.js';
import { select } from '../packages/db/supabase-client.js';
import { CRUN_API_BASE } from '../packages/adapters/crun.js';
import { OWNER_PROOF_OFFERS, ownerProofEligible } from './ownerProof.js';

const eligibleOffers = [...OWNER_PROOF_OFFERS, FRAME_OFFER, ...nativeTrials.map(item => item.id)];
// Only the signed-in website owner's own stored proof jobs. No caller-selected task IDs.
const decimal = /^(?:0|[1-9]\d{0,6})(?:\.\d{1,8})?$/;
export function proofCost(raw, retail) {
    if (!['number','string'].includes(typeof raw) || !decimal.test(String(raw)) || Number(raw) <= 0
        || !Number.isSafeInteger(retail) || retail <= 0) return null;
    const [units, fraction = ''] = String(raw).split('.');
    const amount = BigInt(units + fraction), scale = 10n ** BigInt(fraction.length);
    // 0641 and 0740: $1 buys 206 supplier credits. Each retail credit pays at least $0.00649.
    const ceil = (n, d) => Number((n + d - 1n) / d);
    const minimum = Math.max(ceil(amount * 3n, 2n * scale), ceil(amount * 1000000n, 206n * 3245n * scale));
    return { billed: Number(raw), minimum, covered: retail >= minimum };
}

async function readCharge(job, key, request) {
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(job.provider_job_id || '')) return null;
    const url = new URL('/api/v1/client/job/TaskInfo', CRUN_API_BASE);
    url.searchParams.set('task_id', job.provider_job_id);
    try {
        const response = await request(url, { method: 'GET', cache: 'no-store', redirect: 'manual',
            signal: AbortSignal.timeout(6000), headers: { 'X-API-KEY': key } });
        if (response.status !== 200) return null;
        const body = await response.json();
        const task = body?.data;
        if (body?.code !== 200 || task?.status !== 'success' || task.task_id !== job.provider_job_id) return null;
        return proofCost(task.credits, job.credits);
    } catch { return null; }
}

export async function ownerProofReceipts(req, cfg, { read = select, request = fetch, env = process.env, includeTrials = false } = {}) {
    if (!await ownerProofEligible(req, cfg, { read, env })) return null;
    const owner = encodeURIComponent(req.headers.get('x-veyrnox-auth-id'));
    const users = await read('users', { columns: 'id', filter: 'auth_id=eq.' + owner + '&is_admin=eq.true', limit: 1 }, cfg);
    if (!users?.[0]?.id || env.CRUN_ENABLED !== 'true' || !env.CRUN_API_KEY) return null;
    const jobs = await read('jobs', {
        columns: 'id,model_id,credits,provider_job_id,created_at',
        filter: 'user_id=eq.' + encodeURIComponent(users[0].id)
            + '&provider=eq.crun&state=eq.STORED&inputs->>owner_proof=eq.true&order=created_at.desc'
            + '&model_id=in.(' + eligibleOffers.join(',') + ')',
        limit: 5,
    }, cfg);
    const receipts = await Promise.all(jobs.slice(0, 5).filter(job => eligibleOffers.includes(job.model_id)).map(async job => ({
        job: job.id.slice(0, 8), created: job.created_at, credits: job.credits,
        charge: await readCharge(job, env.CRUN_API_KEY, request),
    })));
    if (!includeTrials) return receipts;
    const trials = await availableTrials(users[0].id, read, cfg).catch(() => []);
    return { receipts, trials };
}
