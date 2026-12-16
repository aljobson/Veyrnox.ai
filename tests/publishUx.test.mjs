import { resolveI18nSource } from '../scripts/lib/vey-knowledge-i18n.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const read = (path) => resolveI18nSource(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

function renderPublishControls({
    locale = 'en',
    messages,
    accounts = [],
    accountLimit = null,
    plansEnabled = true,
    brandRole = 'owner',
    planTier = 'free',
    networks = [
        { key: 'twitter', available: true, status: 'available' },
        { key: 'instagram', available: true, status: 'available' },
        { key: 'youtube', available: true, status: 'available' },
    ],
    connecting = null,
} = {}) {
    const file = 'app/veyrnox/app/publish/page.js';
    const f = fixture(locale, '/app/publish', {
        messages,
        signedIn: true,
        expose: { [file]: ['PublishControls'] },
        states: {
            [file]: [
                accounts,
                accountLimit,
                false, false, false,
                plansEnabled,
                false, false, false, false, false, false, false, false, false, false, false, false, false,
                brandRole,
                planTier,
                networks,
                false,
                '',
                connecting,
            ],
        },
        moduleMocks: {
            './Composer': { Composer: () => null, ScheduledPosts: () => null },
            './DraftReview': { DraftReview: () => null },
            './BlueskyConnect': { __esModule: true, default: () => null },
            './ApprovalRequests': { ApprovalRequests: () => null },
        },
    });
    const { PublishControls } = f.load(file);
    return f.render(React.createElement(PublishControls, { initialJobId: null, initialUploadId: null }));
}

function connectButton(html, network) {
    const match = html.match(new RegExp(`<button[^>]*data-testid="social-connect-${network}"[^>]*>([\\s\\S]*?)<\\/button>`));
    if (!match) return null;
    return { tag: match[0], disabled: /\bdisabled(?:\s*=|\s|>)/.test(match[0]), text: match[1] };
}

test('Publish does not show a guessed account allowance while access is loading', () => {
    const source = read('app/veyrnox/app/publish/page.js');
    assert.match(source, /const \[reportedLimit, setAccountLimit\] = useState\(null\);/);
    assert.match(source, /if \(accounts === null\) return[\s\S]*Loading connected accounts and plan/);
    assert.ok(
        source.indexOf('if (accounts === null) return') < source.indexOf("t(canManageAccounts ? 'app.publish.connect.yourPlan'"),
        'the loading return must run before capacity copy can render',
    );
});

test('Publish schedule input advertises the future boundary enforced on submit', () => {
    const source = read('app/veyrnox/app/publish/Composer.js');
    assert.match(source, /min=\{minimumFutureLocalInput\(\)\}/);
    assert.match(source, /const schedule = futureLocalSchedule\(scheduledAt\);/);
    assert.match(source, /if \(!publishNow && !useQueue && !schedule\)/);
    assert.match(source, /value="now" formNoValidate/);
    assert.match(source, /value="queue" formNoValidate/);
});

test('Publish keeps an active Connect another action for an already-connected X account when unlimited or under limit', async () => {
    const messages = await appMessagesFor('en');
    const existingX = { id: 'acc-x-1', network: 'twitter', display_name: '@VeyrnoxAI', status: 'active' };
    const unlimitedHtml = renderPublishControls({ messages, accounts: [existingX], accountLimit: null });

    const twitterBtn = connectButton(unlimitedHtml, 'twitter');
    assert.ok(twitterBtn, 'X connect button stays visible when an X account is already connected');
    assert.equal(twitterBtn.disabled, false);
    assert.equal(twitterBtn.text, 'Connect another');
    assert.ok(unlimitedHtml.includes('>Connected<'), 'connected status remains visible alongside Connect another');
    assert.ok(unlimitedHtml.includes('@VeyrnoxAI') && unlimitedHtml.includes('>Disconnect<'), 'existing account disconnect UX stays intact');

    const instagramBtn = connectButton(unlimitedHtml, 'instagram');
    assert.ok(instagramBtn);
    assert.equal(instagramBtn.disabled, false);
    assert.equal(instagramBtn.text, 'Connect');

    const underFiniteLimitHtml = renderPublishControls({ messages, accounts: [existingX], accountLimit: 5, planTier: 'publish' });
    const underLimitBtn = connectButton(underFiniteLimitHtml, 'twitter');
    assert.ok(underLimitBtn);
    assert.equal(underLimitBtn.disabled, false);
    assert.equal(underLimitBtn.text, 'Connect another');
});

test('Publish allows connecting a sixth account and additional X accounts while preserving per-account disconnect and reconnect UX', async () => {
    const messages = await appMessagesFor('en');
    const fiveAccounts = [
        { id: 'acc-1', network: 'twitter', display_name: '@VeyrnoxAI', status: 'active' },
        { id: 'acc-2', network: 'twitter', display_name: '@VeyrnoxWallet', status: 'active' },
        { id: 'acc-3', network: 'instagram', display_name: 'Veyrnox IG', status: 'active' },
        { id: 'acc-4', network: 'linkedin', display_name: 'Veyrnox LI', status: 'active' },
        { id: 'acc-5', network: 'tiktok', display_name: 'Veyrnox TT', status: 'active' },
    ];
    const html = renderPublishControls({ messages, accounts: fiveAccounts, accountLimit: null });
    assert.equal(connectButton(html, 'twitter')?.disabled, false);
    assert.equal(connectButton(html, 'twitter')?.text, 'Connect another');
    assert.equal(connectButton(html, 'youtube')?.disabled, false);
    assert.equal(connectButton(html, 'youtube')?.text, 'Connect');
    assert.ok(html.includes('@VeyrnoxAI') && html.includes('@VeyrnoxWallet'));
    assert.equal((html.match(/>Disconnect</g) || []).length, 5);

    const legacy = renderPublishControls({ messages, accounts: fiveAccounts, accountLimit: 5, planTier: 'publish' });
    assert.equal(connectButton(legacy, 'twitter')?.text, 'Connect another');
    assert.equal(connectButton(legacy, 'twitter')?.disabled, false);
    assert.equal(connectButton(legacy, 'youtube')?.disabled, false);
    assert.doesNotMatch(legacy, /limit reached|up to 5/i);

    const expiredXOnly = renderPublishControls({
        messages,
        accounts: [{ id: 'acc-exp', network: 'twitter', display_name: '@VeyrnoxAI', status: 'expired' }],
        accountLimit: null,
    });
    assert.equal(connectButton(expiredXOnly, 'twitter')?.disabled, false);
    assert.equal(connectButton(expiredXOnly, 'twitter')?.text, 'Connect');
    assert.ok(!expiredXOnly.includes('>Connected<'));
});

test('Publish still blocks additional connections when a finite account limit is reached', async () => {
    const messages = await appMessagesFor('en');
    const existingX = { id: 'acc-x-1', network: 'twitter', display_name: '@VeyrnoxAI', status: 'active' };
    const atLimitHtml = renderPublishControls({ messages, accounts: [existingX], accountLimit: 1, planTier: 'free' });
    assert.equal(connectButton(atLimitHtml, 'twitter'), null, 'connected network does not advertise another connection at finite cap');
    assert.ok(atLimitHtml.includes('>Connected<'));
    assert.equal(connectButton(atLimitHtml, 'instagram')?.disabled, true);
});

test('Publish renders translated Connect another copy across non-English locales', async () => {
    const existingX = { id: 'acc-x-1', network: 'twitter', display_name: '@VeyrnoxAI', status: 'active' };
    for (const locale of ['de', 'ja', 'ar']) {
        const messages = await appMessagesFor(locale);
        const html = renderPublishControls({ locale, messages, accounts: [existingX], accountLimit: null });
        const btn = connectButton(html, 'twitter');
        assert.ok(btn, `${locale}: twitter connect button missing`);
        assert.equal(btn.disabled, false, locale);
        assert.equal(btn.text, messages['app.publish.connect.connectAnother'], locale);
        assert.doesNotMatch(html, /app\.publish\.connect\./, locale);
    }
});
