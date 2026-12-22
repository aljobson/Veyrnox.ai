// UAT 22 Dec INFO-9: Publish showed a blank circle when a network's avatar link was blocked by img-src or had expired.
// A picture that fails to load now falls back to the network logo. The content security policy is not widened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Publish renders account pictures through AccountAvatar and remembers failed links', () => {
  const page = read('app/veyrnox/app/publish/page.js');
  const avatar = read('app/veyrnox/app/publish/AccountAvatar.js');
  assert.match(page, /<AccountAvatar url=\{a\.avatar_url\} network=\{a\.network\} failed=\{failedAvatars\.has\(a\.avatar_url\)\} onFailed=\{avatarFailed\} \/>/);
  assert.match(page, /const avatarFailed = useCallback\(\(url\) => setFailedAvatars/);
  assert.doesNotMatch(page, /src=\{a\.avatar_url\}/, 'no bare avatar img without a fallback is left');
  assert.match(avatar, /onError=\{\(\) => onFailed\?\.\(url\)\}/);
  assert.match(avatar, /if \(url && !failed\)/);
});

test('the image policy is not widened for network avatar hosts', () => {
  const csp = read('lib/contentSecurityPolicy.mjs');
  for (const host of ['licdn.com', 'cdninstagram.com', 'fbcdn', 'tiktokcdn', 'pbs.twimg.com', 'ggpht.com']) {
    assert.equal(csp.includes(host), false, host);
  }
});

// Rendered (react-dom/server; CI has the packages): the picture, its error handler, and the logo after a failure.
test('a failed account picture shows the network logo', async (t) => {
  let React;
  let fixture;
  let appMessagesFor;
  try {
    React = await import('react');
    ({ fixture } = await import('./helpers/publicSiteRender.mjs'));
    ({ appMessagesFor } = await import('../lib/i18n/appMessages.mjs'));
  } catch {
    t.skip('react is not installed here; CI runs this');
    return;
  }
  const f = fixture('en', '/app/publish', {
    messages: await appMessagesFor('en'),
    moduleMocks: {
      './NetworkLogo': {
        __esModule: true,
        default: () => React.createElement('svg', { viewBox: '0 0 24 24' }),
      },
    },
  });
  const { AccountAvatar } = f.load('app/veyrnox/app/publish/AccountAvatar.js');
  const url = 'https://media.licdn.com/dms/image/avatar.jpg';
  const failures = [];
  const element = AccountAvatar({ url, network: 'linkedin', onFailed: (u) => failures.push(u) });
  assert.equal(element.type, 'img');
  assert.equal(element.props.src, url);
  element.props.onError();
  assert.deepEqual(failures, [url], 'an error reports the failed link');

  const shown = f.render(React.createElement(AccountAvatar, { url, network: 'linkedin' }));
  assert.match(shown, /<img[^>]*src="https:\/\/media\.licdn\.com\/dms\/image\/avatar\.jpg"/);
  const fallback = f.render(React.createElement(AccountAvatar, { url, network: 'linkedin', failed: true }));
  assert.doesNotMatch(fallback, /<img/);
  assert.match(fallback, /<svg[^>]*viewBox="0 0 24 24"/, 'the LinkedIn logo is drawn');
  const none = f.render(React.createElement(AccountAvatar, { url: null, network: 'linkedin' }));
  assert.doesNotMatch(none, /<img/);
  assert.match(none, /<svg/);
});
