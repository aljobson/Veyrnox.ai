import test from 'node:test';
import assert from 'node:assert/strict';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import * as smartCut from '../app/veyrnox/_lib/smartCut.js';
import * as shapes from '../lib/videoShape.mjs';
import * as performanceSubmit from '../app/veyrnox/_lib/performanceSubmit.js';
import messages from '../lib/i18n/messages/app/en/editor-sheet.mjs';

class GatewayError extends Error {
    constructor(code, status) { super(code); this.code = code; this.status = status; }
}
const flush = () => new Promise(resolve => setImmediate(resolve));

/** One server that charges once per key, as ledger_debit does, behind the real EditSheet. */
function editSheet({ onPost }) {
    const jobs = new Map(), posts = [], submitted = [];
    let keys = 0;
    const charge = (key) => {
        if (!jobs.has(key)) jobs.set(key, { id: `job-${jobs.size + 1}`, refunded: false });
        return jobs.get(key);
    };
    const gatewayFetch = async (path, options) => {
        if (path.endsWith('/media-info')) return { has_audio: true };
        if (path.startsWith('/jobs?idempotency_key=')) return { job: jobs.get(decodeURIComponent(path.split('=')[1])) || null };
        const body = JSON.parse(options.body);
        posts.push(body);
        return onPost({ body, attempt: posts.length, charge: () => charge(body.idempotency_key) });
    };
    const h = hookHarness();
    const { EditSheet } = h.load('app/veyrnox/_components/EditSheet.js', {
        './HardPaywallFlag': { usePaidPress: () => (_, send) => send },
        '../../../components/I18nProvider': { useI18n: () => ({ locale: 'en', t: (key, values) => values?.cost ? `${key}:${values.cost}` : key }) },
        '../../../lib/videoShape.mjs': shapes,
        '../../../lib/i18n/translate.mjs': { pluralKey: (_t, _locale, key) => key, tOr: (_t, key, fallback) => key in messages ? key : fallback },
        '../../lib/authClient': { getStoredUserId: () => 'account-a' },
        '../_lib/smartCut': smartCut,
        '../_lib/performanceSubmit': performanceSubmit,
        '../_lib/jobHistory': { pushJobHistory() {} },
        './Modal': { Modal: 'modal' },
        '../_lib/gateway': { GatewayError, gatewayFetch, makeIdempotencyKey: () => `key-${keys += 1}` },
    });
    const render = () => h.render(EditSheet, { clips: [{ job_id: 'clip' }], audios: [], credits5s: 2, onClose() {}, onSubmitted: r => submitted.push(r) });
    const button = () => nodes(render()).find(n => n.type === 'button' && String(n.props.children).startsWith('app.editor.sheet.createCost:'));
    return {
        jobs, posts, submitted,
        async open(length = 5) {
            h.remount();
            const row = () => nodes(render()).find(n => n.props?.onMetadata);
            row().props.onMetadata({ duration: 10 });
            row().props.onChange({ out_s: length });
            await flush();
        },
        trim(length) { nodes(render()).find(n => n.props?.onMetadata).props.onChange({ out_s: length }); },
        create: () => button().props.onClick(),
        errors: () => nodes(render()).filter(n => n.props?.role === 'alert').flatMap(nodes).map(n => n.props?.children).flat().filter(x => typeof x === 'string'),
    };
}

const lostReply = ({ attempt, charge }) => {
    const job = charge();
    if (attempt === 1) throw new GatewayError('network_error');
    return { job_id: job.id, balance_after: 98 };
};

test('pressing Create again after a lost reply opens the first video and charges once', async () => {
    const page = editSheet({ onPost: lostReply });
    await page.open();
    await page.create();
    assert.equal(page.submitted.length, 0);
    await page.create();
    assert.equal(page.jobs.size, 1);
    assert.equal(page.submitted[0].job_id, 'job-1');
});

test('closing and reopening after a lost reply still charges once', async () => {
    const page = editSheet({ onPost: lostReply });
    await page.open();
    await page.create();
    await page.open();
    await page.create();
    assert.equal(page.jobs.size, 1);
    assert.equal(page.submitted[0].job_id, 'job-1');
});

test('a reply cut off halfway is not called uncharged, and trying again charges once', async () => {
    const page = editSheet({ onPost: ({ attempt, charge }) => {
        const job = charge();
        return attempt === 1 ? null : { job_id: job.id };
    } });
    await page.open();
    await page.create();
    assert.deepEqual(page.errors(), ['app.editor.sheet.unconfirmed']);
    await page.create();
    assert.equal(page.jobs.size, 1);
    assert.equal(page.submitted[0].job_id, 'job-1');
});

test('a request that never arrived is sent again with the same key and body', async () => {
    const page = editSheet({ onPost: ({ attempt, charge }) => {
        if (attempt === 1) throw new GatewayError('network_error');
        return { job_id: charge().id };
    } });
    await page.open();
    await page.create();
    await page.create();
    assert.equal(page.posts.length, 2);
    assert.deepEqual(page.posts[1], page.posts[0]);
    assert.equal(page.jobs.size, 1);
});

test('a lost reply never says the credits were not taken', async () => {
    const page = editSheet({ onPost: lostReply });
    await page.open();
    await page.create();
    assert.deepEqual(page.errors(), ['app.editor.sheet.unconfirmed']);
    assert.match(messages['app.editor.sheet.unconfirmed'], /pay twice/);
});

test('a plain refusal still says nothing was taken, and the next press is a new request', async () => {
    const page = editSheet({ onPost: ({ attempt, charge }) => {
        if (attempt === 1) throw new GatewayError('debit_rejected', 400);
        return { job_id: charge().id };
    } });
    await page.open();
    await page.create();
    assert.deepEqual(page.errors(), ['app.editor.sheet.fallback']);
    await page.create();
    assert.notEqual(page.posts[1].idempotency_key, page.posts[0].idempotency_key);
});

test('not enough credits keeps its own message and link after a lost reply', async () => {
    const page = editSheet({ onPost: ({ attempt }) => {
        throw attempt === 1 ? new GatewayError('network_error') : new GatewayError('insufficient_balance', 402);
    } });
    await page.open();
    await page.create();
    await page.create();
    assert.ok(page.errors().includes('app.editor.sheet.error.insufficient_balance'));
    assert.ok(page.errors().includes('app.create.addCredits'));
});

test('a refunded first video makes a new one on the next press', async () => {
    const page = editSheet({ onPost: ({ attempt, charge }) => {
        const job = charge();
        if (attempt === 1) { job.refunded = true; throw new GatewayError('provider_submit_failed', 502); }
        return { job_id: job.id };
    } });
    await page.open();
    await page.create();
    await page.create();
    assert.equal(page.submitted[0].job_id, 'job-2');
});

test('a changed edit is a different video, so it gets its own key', async () => {
    const page = editSheet({ onPost: lostReply });
    await page.open();
    await page.create();
    page.trim(4);
    await page.create();
    assert.notEqual(page.posts[1].idempotency_key, page.posts[0].idempotency_key);
});
