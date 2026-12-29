import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sweepCrun, BATCH, TIMEOUT_MINUTES } from '../lib/crunSweep.js';
import { providerFor } from '../packages/provider-sdk/registry.js';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { copyUrlToR2, isAllowedSourceHost } from '../packages/adapters/r2Copy.js';

const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'test-service' };
const r2cfg = { accountId: 'acc', accessKeyId: 'key', secretAccessKey: 'secret', bucket: 'bucket' };
const now = new Date('2026-10-24T12:00:00Z');
const job = (id, state = 'SUBMITTED', age = 1) => ({ id, user_id: 'owner', credits: 9, state, provider_job_id: `task-${id}`, created_at: new Date(+now - age * 60000).toISOString() });
const args = { cfg, r2cfg, apiKey: 'test-key', now, pace: async () => true };
const ROUTES = [
  { model_id: 'veo-3.1-lite-kie', endpoint: 'crun:google/veo3-1-lite-t2v' },
  { model_id: 'stray', endpoint: 'kie:not-ours' },
];
async function withRows(rows, run, routes = ROUTES) {
  const real = globalThis.fetch; const urls = [];
  globalThis.fetch = async (url) => { urls.push(new URL(url)); return Response.json(new URL(url).pathname.endsWith('/model_routes') ? routes : rows); };
  try { await run(urls); } finally { globalThis.fetch = real; }
}

test('polling needs the database, the key and R2 before any read', async () => {
  await withRows([], async (urls) => {
    for (const over of [{ apiKey: '' }, { cfg: {} }, { r2cfg: {} }]) assert.deepEqual(await sweepCrun({ ...args, ...over }), { skipped: 'not_configured' });
    assert.equal(urls.length, 0);
  });
});

test('only models with a Crun route this adapter owns are swept, selected by the job\'s provider', async () => {
  await withRows([], async (urls) => {
    assert.deepEqual(await sweepCrun({ ...args, read: async () => assert.fail('no jobs, no reads') }), { checked: 0, applied: 0, pending: 0, errors: 0 });
    const q = urls.find((u) => u.pathname.endsWith('/jobs')).searchParams;
    assert.match(q.get('provider'), /^eq\.crun$/);
    assert.equal(q.get('model_id'), 'in.(veo-3.1-lite-kie)');
  });
  await withRows([], async () => assert.deepEqual(await sweepCrun({ ...args }), { skipped: 'no_routes' }), [{ model_id: 'x', endpoint: 'kie:not-ours' }]);
});

test('a job on the last of more than 50 Crun routes is still settled, and the routes are read in a fixed order', async () => {
  const routes = Array.from({ length: 60 }, (_, i) => ({ id: String(i).padStart(3, '0'), model_id: `crun-model-${i}`, endpoint: 'crun:google/veo3-1-lite-t2v' }));
  const real = globalThis.fetch, settled = []; let query;
  globalThis.fetch = async (target) => {
    const url = new URL(target);
    if (url.pathname.endsWith('/model_routes')) { query = url.searchParams; return Response.json(routes.slice(0, Number(query.get('limit')))); }
    return Response.json(url.searchParams.get('model_id')?.slice(4, -1).split(',').includes('crun-model-59') ? [{ ...job('last'), model_id: 'crun-model-59' }] : []);
  };
  try {
    const out = await sweepCrun({ ...args, read: async () => ({ ok: true, state: 'success', outputUrl: 'https://tempfile.mediaoss.bar/a.mp4' }),
      complete: async (x) => { settled.push(x.job.id); return { status: 200, body: { ok: true } }; } });
    assert.deepEqual([settled, out.applied], [['last'], 1]);
    assert.deepEqual([query.get('limit'), query.get('order')], ['1000', 'id.asc']);
  } finally { globalThis.fetch = real; }
});

test('a finished clip completes through the shared path as an MP4 from source crun', async () => {
  const calls = [];
  await withRows([job('a')], async () => {
    const out = await sweepCrun({ ...args, read: async () => ({ ok: true, state: 'success', outputUrl: 'https://tempfile.mediaoss.bar/a.mp4' }),
      complete: async (x) => { calls.push(x); return { status: 200, body: { ok: true } }; } });
    assert.deepEqual(out, { checked: 1, applied: 1, pending: 0, errors: 0 });
  });
  assert.equal(calls[0].source, 'crun');
  assert.equal(calls[0].ext, '.mp4');
  assert.equal(calls[0].providerJobId, 'task-a');
  assert.equal(calls[0].copyOptions.expectMp4, true);
});

test('only Muse can store its alternate video output, including on a storage retry', async () => {
  const model_id = 'muse-video-2';
  const url = 'https://getapib.org/clip.mp4';
  const calls = [];
  await withRows([{ ...job('muse', 'SUCCEEDED'), model_id }, { ...job('veo'), model_id: ROUTES[0].model_id }], async () => {
    await sweepCrun({ ...args, read: async () => ({ ok: true, state: 'success', outputUrl: url }),
      complete: async (call) => { calls.push(call); return { status: 200, body: { ok: true } }; } });
  }, [...ROUTES, { model_id, endpoint: 'crun:muse-video-2-t2v' }]);
  const [muse, veo] = calls;
  assert.equal(muse.source, 'crun');
  const options = { provider: muse.source, ...muse.copyOptions };
  assert.equal(options.expectMp4, true);
  assert.equal(options.maxBytes, 60 * 1024 * 1024);
  assert.equal(isAllowedSourceHost('getapib.org', veo.copyOptions.provider ?? veo.source), false);
  for (const host of ['tempfile.mediaoss.bar', 'static.mediaoss.bar', 'getapib.org']) {
    assert.equal(isAllowedSourceHost(host, options.provider), true, host);
  }
  const real = globalThis.fetch;
  const requests = [];
  try {
    globalThis.fetch = async (target, init) => {
      requests.push({ target, init });
      return new Response('not video');
    };
    for (const origin of ['http://getapib.org', 'https://other.getapib.org', 'https://getapib.org.example',
      'https://getapib.org:8443', 'https://user@getapib.org']) {
      assert.equal((await copyUrlToR2(origin + '/clip.mp4', 'key', r2cfg, options)).error, 'source host not allowed');
    }
    assert.equal((await copyUrlToR2(url, 'key', r2cfg, { ...options, expectMp4: false })).ok, false);
    assert.equal(requests.length, 0);
    assert.equal((await copyUrlToR2(url, 'key', r2cfg, options)).error, 'source not mp4');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].target, url);
    assert.equal(requests[0].init.redirect, 'manual');
    assert.equal(requests[0].init.headers, undefined);
    const mp4 = Uint8Array.of(0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0);
    globalThis.fetch = async (target, init) => {
      if (String(target) === url) return new Response(mp4);
      assert.equal(init.method, 'PUT');
      assert.deepEqual(new Uint8Array(init.body), mp4);
      return new Response(null, { status: 200 });
    };
    const stored = await copyUrlToR2(url, 'key', r2cfg, options);
    assert.equal(stored.ok, true);
    assert.equal(stored.mimeType, 'video/mp4');
  } finally { globalThis.fetch = real; }
});

test('pending waits, a failure refunds through completeJob, a long pending job times out', async () => {
  const seen = [];
  await withRows([job('p'), job('f'), job('t', 'SUBMITTED', TIMEOUT_MINUTES + 5)], async () => {
    const out = await sweepCrun({ ...args,
      read: async (id) => (id === 'task-f' ? { ok: true, state: 'fail', errorCode: '501' } : { ok: true, state: 'pending' }),
      complete: async (x) => { seen.push([x.job.id, x.outcome.state, x.outcome.errorCode]); return { status: 200, body: { ok: true } }; } });
    assert.deepEqual(out, { checked: 3, applied: 2, pending: 1, errors: 0 });
  });
  assert.deepEqual(seen, [['f', 'fail', '501'], ['t', 'fail', 'provider_timeout']]);
});

test('a read error is retried next tick and never completes or refunds the job', async () => {
  await withRows([job('e')], async () => {
    const out = await sweepCrun({ ...args, read: async () => ({ ok: false, error: 'crun 503' }), complete: async () => assert.fail('must not complete') });
    assert.deepEqual(out, { checked: 1, applied: 0, pending: 0, errors: 1 });
  });
  assert.equal(BATCH, 50);
});

test('Crun is registered but dark: no key without CRUN_ENABLED, with the flag the key needs R2 too', () => {
  const p = providerFor('crun');
  assert.ok(p);
  const keep = { enabled: process.env.CRUN_ENABLED, key: process.env.CRUN_API_KEY };
  try {
    process.env.CRUN_API_KEY = 'k';
    delete process.env.CRUN_ENABLED;
    assert.equal(p.key(), null);
    process.env.CRUN_ENABLED = 'false';
    assert.equal(p.key(), null);
    process.env.CRUN_ENABLED = 'true';
    assert.equal(p.key(), null, 'no R2 configuration in this test environment');
  } finally {
    for (const [name, v] of [['CRUN_ENABLED', keep.enabled], ['CRUN_API_KEY', keep.key]]) { if (v === undefined) delete process.env[name]; else process.env[name] = v; }
  }
});

test('every Crun endpoint has a capability record and the gateway check accepts a plain prompt', () => {
  for (const ep of ['crun:google/veo3-1-lite-t2v', 'crun:bytedance/seedance2-0-fast-t2v']) {
    assert.equal(capabilityFor(ep)?.provider, 'crun', ep);
    assert.equal(providerFor('crun').check(capabilityFor(ep), { provider_endpoint: ep }, { prompt: 'a boat' }).ok, true, ep);
  }
  // Retired by Crun (migration 0724): the endpoints still parse for old jobs, but the check refuses every new request.
  for (const ep of ['crun:google/veo3-1-fast-t2v', 'crun:google/veo3-1-t2v']) {
    assert.equal(providerFor('crun').check(capabilityFor(ep), { provider_endpoint: ep }, { prompt: 'a boat' }).error, 'model_not_found', ep);
  }
  assert.equal(providerFor('crun').check({}, { provider_endpoint: 'crun:google/unknown' }, { prompt: 'x' }).error, 'provider_unsupported');
  assert.equal(capabilityFor('crun:suno/music-generate')?.kind, 'audio');
});

test('the Suno audio allowlist is the one probed host: video hosts, lookalikes, subdomains and http are refused', async () => {
  assert.equal(isAllowedSourceHost('audiostream.kie.ai', 'crunAudio'), true);
  assert.equal(isAllowedSourceHost('audiostream.kie.ai', 'crun'), false, 'audio host is not a video host');
  assert.equal(isAllowedSourceHost('static.mediaoss.bar', 'crunAudio'), false, 'video hosts are not audio hosts');
  assert.equal((await copyUrlToR2('http://audiostream.kie.ai/stream/a.mp3', 'k', {}, { provider: 'crunAudio' })).error, 'source host not allowed');
  const real = globalThis.fetch;
  let fetched = false;
  globalThis.fetch = async () => { fetched = true; throw new Error('must not fetch'); };
  const quiet = console.error; console.error = () => {};
  try {
    for (const host of ['static.mediaoss.bar', 'music.example', 'static.mediaoss.bar.evil.test', 'x.audiostream.kie.ai', 'audiostream.kie.ai.evil.test', 'kie.ai']) {
      const out = await copyUrlToR2(`https://${host}/song.mp3`, 'k', {}, { provider: 'crunAudio' });
      assert.equal(out.error, 'source host not allowed');
    }
    assert.equal(fetched, false);
  } finally { globalThis.fetch = real; console.error = quiet; }
});

test('the cron runs the sweep only when CRUN_ENABLED is "true", and R2 copies only from the observed hosts', () => {
  const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  assert.match(worker, /env\.CRUN_ENABLED === 'true' \? \[sweepCrun\(/);
  assert.doesNotMatch(worker, /observeRecovery\('crun'/);
  const r2 = readFileSync(new URL('../packages/adapters/r2Copy.js', import.meta.url), 'utf8');
  assert.match(r2, /const CRUN_MEDIA_HOSTS = \['tempfile\.mediaoss\.bar', 'static\.mediaoss\.bar'\]/);
  assert.match(r2, /crun: \{ hosts: CRUN_MEDIA_HOSTS, suffixes: \[\] \}/);
});

test('an ambiguous Crun submit is held, never refunded: crun is in the guarded list', () => {
  const route = readFileSync(new URL('../lib/generationProviderSubmit.js', import.meta.url), 'utf8');
  assert.match(route, /\['fal', 'kie', 'grsai', 'openrouter', 'crun', 'higgsfield'\]\.includes\(servedBy\)/);
});

test('the R2 copy accepts only Crun\'s two exact output hosts and refuses lookalikes, before any fetch', async () => {
  const real = globalThis.fetch;
  let fetched = [];
  globalThis.fetch = async (url) => { fetched.push(String(url)); return new Response('x', { status: 403 }); };
  const quiet = console.error; console.error = () => {};
  try {
    for (const host of ['tempfile.mediaoss.bar', 'static.mediaoss.bar']) {
      fetched = [];
      const r = await copyUrlToR2(`https://${host}/v/a.mp4`, 'k', {}, { provider: 'crun' });
      assert.notEqual(r.error, 'source host not allowed', host);
      assert.equal(fetched.length, 1, `${host} is fetched`);
    }
    for (const host of ['mediaoss.bar', 'evil.mediaoss.bar', 'static.mediaoss.bar.evil.test', 'tempfile.mediaoss.bar.example']) {
      fetched = [];
      const r = await copyUrlToR2(`https://${host}/v/a.mp4`, 'k', {}, { provider: 'crun' });
      assert.equal(r.error, 'source host not allowed', host);
      assert.equal(fetched.length, 0, `${host} is never fetched`);
    }
  } finally { globalThis.fetch = real; console.error = quiet; }
});

test('an image offer completes as a picture: its own extension and no MP4 rule', async () => {
  const calls = [];
  const routes = [...ROUTES, { model_id: 'nano-banana-kie', endpoint: 'crun:google/nano-banana' }];
  await withRows([{ ...job('i'), model_id: 'nano-banana-kie' }, { ...job('v'), model_id: 'veo-3.1-lite-kie' }], async () => {
    const out = await sweepCrun({ ...args,
      read: async (id) => ({ ok: true, state: 'success', outputUrl: id === 'task-i' ? 'https://static.mediaoss.bar/x/y.jpeg' : 'https://tempfile.mediaoss.bar/v.mp4' }),
      complete: async (x) => { calls.push(x); return { status: 200, body: { ok: true } }; } });
    assert.deepEqual(out, { checked: 2, applied: 2, pending: 0, errors: 0 });
  }, routes);
  const image = calls.find((c) => c.job.id === 'i'), video = calls.find((c) => c.job.id === 'v');
  assert.equal(image.ext, '.jpeg');
  assert.equal(image.copyOptions.expectMp4, undefined);
  assert.equal(image.copyOptions.maxBytes, 20 * 1024 * 1024);
  assert.equal(video.ext, '.mp4');
  assert.equal(video.copyOptions.expectMp4, true);
});

test('standby Qwen route discovers its jobs and completes audio as WAV without MP4 enforcement', async () => {
  const calls = [];
  await withRows([{ ...job('qwen'), model_id: 'qwen3-tts' }], async urls => {
    const out = await sweepCrun({ ...args,
      read: async () => ({ ok: true, state: 'success', outputUrl: 'https://static.mediaoss.bar/audio.wav' }),
      complete: async value => { calls.push(value); return { status: 200, body: { ok: true } }; },
    });
    assert.equal(urls.find(url => url.pathname.endsWith('/jobs')).searchParams.get('model_id'), 'in.(qwen3-tts)');
    assert.equal(out.applied, 1);
  }, [{ model_id: 'qwen3-tts', supplier: 'crun', state: 'standby', endpoint: 'crun:qwen3-tts/speech-synthesis' }]);
  assert.equal(calls[0].ext, '.wav');
  assert.equal(calls[0].copyOptions.expectMp4, undefined);
  assert.equal(calls[0].outcome.outputUrl, 'https://static.mediaoss.bar/audio.wav');
});

test('a failed Qwen speech task refunds through completeJob and a pending one waits', async () => {
  const seen = [];
  const routes = [{ model_id: 'qwen3-tts', supplier: 'crun', state: 'standby', endpoint: 'crun:qwen3-tts/speech-synthesis' }];
  await withRows([{ ...job('qf'), model_id: 'qwen3-tts' }, { ...job('qp'), model_id: 'qwen3-tts' }], async () => {
    const out = await sweepCrun({ ...args,
      read: async id => (id === 'task-qf' ? { ok: true, state: 'fail', errorCode: 'provider_failed' } : { ok: true, state: 'pending' }),
      complete: async x => { seen.push([x.job.id, x.outcome.state, x.outcome.errorCode]); return { status: 200, body: { ok: true } }; } });
    assert.deepEqual(out, { checked: 2, applied: 1, pending: 1, errors: 0 });
  }, routes);
  assert.deepEqual(seen, [['qf', 'fail', 'provider_failed']]);
});

test('an audio (Suno) route is never swept as video: the video sweep skips audio-kind routes', async () => {
  const routes = [{ model_id: 'ace-step', endpoint: 'crun:suno/music-generate' }];
  await withRows([], async () => assert.deepEqual(await sweepCrun({ ...args, read: async () => assert.fail('audio must not be read here') }), { skipped: 'no_routes' }), routes);
  const mixed = [...ROUTES, ...routes];
  await withRows([], async (urls) => {
    await sweepCrun({ ...args, read: async () => assert.fail('no jobs') });
    assert.equal(urls.find((u) => u.pathname.endsWith('/jobs')).searchParams.get('model_id'), 'in.(veo-3.1-lite-kie)');
  }, mixed);
});

test('generic Suno Sounds is swept, read as audio, and stored as MP3 without MP4 enforcement', async () => {
  const calls = [];
  const routes = [{ model_id: 'suno-sounds', endpoint: 'crun:suno/sounds-generate' }];
  await withRows([{ ...job('sound'), model_id: 'suno-sounds' }], async (urls) => {
    const out = await sweepCrun({ ...args,
      read: async (_id, options) => {
        assert.equal(options.kind, 'audio');
        return { ok: true, state: 'success', outputUrl: 'https://audiostream.kie.ai/stream/effect.mp3' };
      },
      complete: async (value) => { calls.push(value); return { status: 200, body: { ok: true } }; },
    });
    assert.equal(urls.find((url) => url.pathname.endsWith('/jobs')).searchParams.get('model_id'), 'in.(suno-sounds)');
    assert.deepEqual(out, { checked: 1, applied: 1, pending: 0, errors: 0 });
  }, routes);
  assert.equal(calls[0].ext, '.mp3');
  assert.equal(calls[0].copyOptions.expectMp4, undefined);
  assert.equal(calls[0].copyOptions.provider, 'crunAudio');
  assert.equal(calls[0].copyOptions.expectAudio, true);
  assert.equal(calls[0].copyOptions.maxBytes, 60 * 1024 * 1024);
});

test('the Music Video finishing pass (latentsync held by Crun) is swept and completes as an MP4', async () => {
  const routes = [...ROUTES, { model_id: 'latentsync', endpoint: 'crun:vidu/lip-sync' }];
  const finished = { ...job('final'), model_id: 'latentsync' };
  const done = [];
  await withRows([finished], async (urls) => {
    const out = await sweepCrun({ ...args,
      read: async (id, opts) => { assert.equal(opts.kind, 'video'); return { ok: true, state: 'success', outputUrl: 'https://crun.test/out.mp4' }; },
      complete: async (call) => { done.push(call); return { status: 200, body: {} }; } });
    assert.equal(out.applied, 1);
    assert.match(urls.find((u) => u.pathname.endsWith('/jobs')).searchParams.get('model_id'), /latentsync/);
  }, routes);
  assert.equal(done[0].source, 'crun');
  assert.equal(done[0].ext, '.mp4');
  assert.equal(done[0].copyOptions.expectMp4, true);
});
