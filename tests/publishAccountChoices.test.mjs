// The website's Publish composer lists every connected account and says which cannot take the chosen file.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { accountReason } from '../lib/social/carouselSelection.js';

const account = (id, network, supportedMedia, extra = {}) => ({ id, network, display_name: `Studio ${id}`, status: 'active', publishingEnabled: true, supportedMedia, ...extra });
const video = [{ jobId: 'v', mediaType: 'video' }], image = [{ jobId: 'i', mediaType: 'image' }];
const accounts = [account('ig', 'instagram', ['image']), account('tt', 'tiktok', ['image', 'video']), account('yt', 'youtube', ['video']),
    account('th', 'threads', ['image'], { publishingEnabled: false }), account('old', 'linkedin', ['image'], { status: 'expired' }), account('gone', 'facebook', ['image'], { status: 'revoked' })];

test('the reason names what stops the account, and there is none when it can post', () => {
    const reasons = items => Object.fromEntries(accounts.slice(0, 5).map(a => [a.id, accountReason(a, items, true)]));
    assert.deepEqual(reasons(video), { ig: 'noVideo', tt: null, yt: null, th: 'closed', old: 'reconnect' });
    assert.deepEqual(reasons(image), { ig: null, tt: null, yt: 'videoOnly', th: 'closed', old: 'reconnect' });
    assert.deepEqual(reasons([]), { ig: null, tt: null, yt: null, th: 'closed', old: 'reconnect' });
    const five = Array.from({ length: 5 }, (_, i) => ({ jobId: `${i}`, mediaType: 'image' }));
    assert.equal(accountReason(account('x', 'twitter', ['image']), five, true), 'files');
    assert.equal(accountReason({ network: 'instagram', status: 'active' }, video, true), 'noVideo', 'an older list without media never promises video');
});

const file = 'app/veyrnox/app/publish/Composer.js';
const buttonOf = (html, id) => new RegExp(`<button[^>]*data-testid="publish-account-${id}"[^>]*>.*?</button>`, 's').exec(html)?.[0];
for (const { code } of LOCALES) test(`unavailable accounts stay listed with a reason in ${code}`, async () => {
    const messages = await appMessagesFor(code), t = translator(code, messages);
    const f = fixture(code, '/app/publish', { messages, signedIn: true, states: { [file]: [new Set(), '', {}, '', 'private', '2030-01-01T10:00', video] } });
    const html = f.render(React.createElement(f.load(file).Composer, { accounts }));
    for (const [id, reason] of [['ig', 'noVideo'], ['th', 'closed'], ['old', 'reconnect']]) {
        assert.match(buttonOf(html, id), /aria-disabled="true"/); assert.ok(buttonOf(html, id).includes(t(`app.publish.accountReason.${reason}`)));
    }
    for (const id of ['tt', 'yt']) assert.doesNotMatch(buttonOf(html, id), /aria-disabled/);
    assert.equal(buttonOf(html, 'gone'), undefined);
    assert.ok(html.indexOf('publish-account-yt') < html.indexOf('publish-account-ig'), 'usable accounts come first');
    assert.doesNotMatch(html, /app\.publish\.accountReason/);
});

test('an unavailable account cannot be chosen, but one chosen before the file changed can still be removed', async () => {
    const messages = await appMessagesFor('en'), runtime = await import('react/jsx-runtime');
    const clicks = {}, toggled = [];
    const intercept = fn => (type, props, ...rest) => { if (type === 'button') clicks[props['data-testid']] = props.onClick; return fn(type, props, ...rest); };
    const f = fixture('en', '/app/publish', { messages, moduleMocks: { 'react/jsx-runtime': { ...runtime, jsx: intercept(runtime.jsx), jsxs: intercept(runtime.jsxs) } } });
    f.render(React.createElement(f.load('app/veyrnox/app/publish/AccountChoices.js').default, { accounts: [accounts[0], account('x', 'twitter', ['image']), accounts[1]], items: video,
        selectedIds: new Set(['x']), networkName: key => key, onToggle: id => toggled.push(id) }));
    for (const id of ['ig', 'x', 'tt']) clicks[`publish-account-${id}`]();
    assert.deepEqual(toggled, ['x', 'tt']);
});
