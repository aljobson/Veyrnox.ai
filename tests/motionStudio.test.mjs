import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { motionTemplates, readMotion, startMotion, shotPrompt } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { motionMedia } from '../app/veyrnox/_lib/motionMedia.mjs';
import { readProducts, productProject, storeEndpoint } from '../app/veyrnox/_lib/motionProducts.mjs';
import { importCaptions, splitCaption } from '../app/veyrnox/_lib/motionCaptions.mjs';
import { subtitlesSrt, subtitlesVtt } from '../app/veyrnox/_lib/subtitleTranscript.js';
import { POST } from '../app/api/v1/storefront/route.js';

test('each template has unique footage, a poster and an editable project', () => {
  assert.equal(new Set(motionTemplates.map(t => motionMedia(t.id))).size, 127);
  for (const template of motionTemplates) {
    const base = motionMedia(template.id);
    for (const ext of ['.mp4', '.jpg']) assert.ok(statSync('public' + base + ext).size > 0);
    const project = readMotion(startMotion(template));
    assert.equal(project.template, template.id);
    assert.match(shotPrompt(project, 0, 'image', true), /Image 1 is the adult wearer. Image 2 is the garment/);
  }
});

test('storefront only accepts an authenticated public store product lookup', async t => {
  const url = 'https://demo.myshopify.com/collections/sale/products/shirt?tracking=1';
  for (const bad of ['http://demo.myshopify.com', 'https://demo.myshopify.com.example.org',
    'https://localhost', 'https://a.b.myshopify.com', 'https://x@demo.myshopify.com', 'https://demo.myshopify.com:8443']) {
    assert.equal(storeEndpoint(bad + '/products/item', 'demo.myshopify.com'), null);
  }
  const request = (headers = {}, link = url) => new Request('https://veyrnox.ai/api/v1/storefront', {
    method: 'POST', body: JSON.stringify({url: link}), headers,
  });
  const fetch = t.mock.method(globalThis, 'fetch', async (target, options) => {
    assert.equal(target, 'https://demo.myshopify.com/products/shirt.js');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    return Response.json({title:'Shirt', variants:[{title:'Red', price:1299}]});
  });
  assert.equal((await POST(request())).status, 401);
  const oversized = new Request('https://veyrnox.ai/api/v1/storefront', {
    method: 'POST', headers: { 'x-veyrnox-auth-id': crypto.randomUUID() },
    body: JSON.stringify({ url, padding: 'x'.repeat(4096) }),
  });
  assert.equal(oversized.headers.has('content-length'), false);
  assert.equal((await POST(oversized)).status, 400);
  const previous = process.env.STOREFRONT_ALLOWED_HOSTS;
  t.after(() => {
    if (previous === undefined) delete process.env.STOREFRONT_ALLOWED_HOSTS;
    else process.env.STOREFRONT_ALLOWED_HOSTS = previous;
  });
  const auth = { 'x-veyrnox-auth-id': crypto.randomUUID() };
  delete process.env.STOREFRONT_ALLOWED_HOSTS;
  assert.equal((await POST(request(auth))).status, 400);
  process.env.STOREFRONT_ALLOWED_HOSTS = '*.myshopify.com';
  assert.equal((await POST(request(auth))).status, 400);
  process.env.STOREFRONT_ALLOWED_HOSTS = 'other.myshopify.com, DEMO.myshopify.com ';
  assert.equal((await POST(request(auth, 'https://unlisted.myshopify.com/products/shirt'))).status, 400);
  assert.equal(fetch.mock.callCount(), 0);
  const result = await POST(request(auth));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).items[0].price, '12.99');
  fetch.mock.mockImplementation(() => Response.redirect('https://example.com/', 302));
  assert.equal((await POST(request({'x-veyrnox-auth-id': crypto.randomUUID()}))).status, 422);
  assert.equal(fetch.mock.callCount(), 2);
});

test('catalogue variants retain SKU and product copy without imported markup', () => {
  const items = readProducts('Handle,Title,Body (HTML),Variant SKU,Option1 Value,Variant Price\nhat,"Cap, linen",<b>Soft</b>,a,Blue,9.99\nhat,,,b,Red,10');
  const project = startMotion(motionTemplates[0]);
  const patch = productProject(items[1],project);
  assert.equal(patch.subject, 'Cap, linen · Red');
  assert.equal(patch.product.sku, 'b');
  assert.equal(patch.scenes[0].line, '10');
  assert.match(patch.direction, /^Soft /);
  assert.equal(readProducts('<script type="application/ld+json">{"@type":"Product","name":"Tee","url":"javascript:alert(1)"}</script>')[0].url, '');
});

test('timed captions survive splitting, both export formats and project reload', () => {
  const cues = splitCaption(importCaptions('1\n00:00:00,000 --> 00:00:02,000\nFirst second', 6)[0]);
  assert.equal(cues[1].start, 1);
  for (const write of [subtitlesSrt, subtitlesVtt]) assert.deepEqual(importCaptions(write(cues,6),6),cues);
  assert.deepEqual(readMotion({...startMotion(motionTemplates[0]), cues}).cues,cues);
  assert.throws(() => importCaptions(subtitlesVtt(cues,6), 1));
  assert.throws(() => importCaptions('00:00.000 --> 00:02.000\nOne\n\n00:01.000 --> 00:03.000\nTwo', 6));
});
