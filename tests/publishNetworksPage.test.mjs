import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { SOCIAL_NETWORKS } from '../lib/social/networks.js';

const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
const releasedSetting = wrangler.match(/"PUBLISH_RELEASED_NETWORKS"\s*:\s*"([^"]*)"/);
assert.ok(releasedSetting, 'PUBLISH_RELEASED_NETWORKS not found in wrangler.jsonc');
const released = releasedSetting[1].split(',').map((key) => key.trim()).filter(Boolean);
const label = (key) => SOCIAL_NETWORKS.find((network) => network.key === key).label.replace(/ \(.*\)$/, '');
const names = (text, name) => new RegExp(`(?<![A-Za-z])${name}(?![A-Za-z])`).test(text);

test('the Publish page names every network production has released, in every language', () => {
  for (const { code } of LOCALES) {
    for (const key of ['publish.meta.description', 'publish.faq.a2']) {
      for (const network of released) assert.ok(names(CATALOGS[code][key], label(network)), `${code} ${key}: ${label(network)}`);
    }
  }
});

test('the Publish page does not name a network production has not released', () => {
  for (const { code } of LOCALES) {
    for (const { key: network } of SOCIAL_NETWORKS.filter(({ key }) => !released.includes(key))) {
      for (const key of ['publish.meta.description', 'publish.faq.a2']) assert.ok(!names(CATALOGS[code][key], label(network)), `${code} ${key}: ${label(network)}`);
    }
  }
});
