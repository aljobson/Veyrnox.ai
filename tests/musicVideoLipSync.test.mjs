import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runMusicVideoLipSync } from '../lib/musicVideoLipSync.js';

const env = {
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', FAL_KEY: 'key',
  PUBLIC_HOST: 'https://veyrnox.test', R2_ACCOUNT_ID: 'r2', R2_ACCESS_KEY_ID: 'access',
  R2_SECRET_ACCESS_KEY: 'secret', R2_BUCKET: 'bucket',
};
const job = '11111111-1111-4111-8111-111111111111';
const token = '22222222-2222-4222-8222-222222222222';

test('the hidden Music Video finisher submits the stored assembly and its exact embedded song clock', async () => {
  const calls = [];
  const result = await runMusicVideoLipSync(env, {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'music_video_settle_lip_sync') return { ok: true };
      if (name === 'claim_music_video_lip_sync') return { job_id: job, attempt_token: token, endpoint: 'fal-ai/latentsync', r2_key: 'private/join.mp4' };
      if (name === 'record_music_video_lip_sync') return { ok: true };
      throw new Error(name);
    },
    signGet: async () => ({ url: 'https://signed.test/join.mp4' }),
    submit: async (request) => {
      assert.deepEqual(request, { job_id: job, provider_endpoint: 'fal-ai/latentsync', inputs: {
        video_url: 'https://signed.test/join.mp4', audio_url: 'https://signed.test/join.mp4',
      } });
      return { ok: true, providerJobId: 'fal-request' };
    },
  });
  assert.deepEqual(result, { settled: { ok: true }, started: 1, failed: 0 });
  assert.deepEqual(calls.at(-1), ['record_music_video_lip_sync', {
    p_job_id: job, p_attempt_token: token, p_outcome: 'ACCEPTED',
    p_provider_job_id: 'fal-request', p_failure_code: null,
  }]);
});

test('the hidden finisher never calls fal when signing the owned assembly is unavailable', async () => {
  let submitted = false;
  const records = [];
  const result = await runMusicVideoLipSync(env, {
    rpc: async (name, args) => {
      if (name === 'music_video_settle_lip_sync') return { ok: true };
      if (name === 'claim_music_video_lip_sync') return { job_id: job, attempt_token: token, endpoint: 'fal-ai/latentsync', r2_key: 'private/join.mp4' };
      records.push(args); return { ok: true };
    },
    signGet: async () => { throw new Error('r2'); },
    submit: async () => { submitted = true; },
  });
  assert.equal(submitted, false);
  assert.equal(records[0].p_outcome, 'DEFERRED');
  assert.deepEqual(result, { settled: { ok: true }, started: 0 });
});

test('the database prepays a private final job and exposes only that finished asset', () => {
  const sql = readFileSync(new URL('../packages/db/schema/supabase/0658_music_video_hidden_lip_sync.sql', import.meta.url), 'utf8');
  assert.match(sql, /joining:=private\.editor_render_credits\([\s\S]+\)\+finish/);
  assert.match(sql, /key\|\|'-finish'[\s\S]+?'latentsync'/);
  assert.match(sql, /ledger_debit_for_admission[\s\S]+?'music-video-finish'[\s\S]+?true\)/);
  assert.match(sql, /'join',jsonb_build_object\('job_id',finished\.id/);
  assert.match(sql, /join_job_id=NEW\.id OR lip_sync_job_id=NEW\.id/);
  assert.match(sql, /WHERE r\.join_job_id=b\.id AND r\.lip_sync_job_id IS NOT NULL/);
  assert.match(sql, /refund:music_video_finish_failed/);
  assert.match(sql, /state='STARTED' AND d\.started_at<statement_timestamp\(\)-interval '2 minutes'/);
  assert.match(sql, /state='UNKNOWN' AND d\.updated_at<statement_timestamp\(\)-interval '30 minutes'/);
  assert.match(sql, /refund:provider_outcome_unknown/);
  assert.match(sql, /'music_video',private\.music_video_job_group\(o\.job_id\) IS NOT NULL/);
  assert.doesNotMatch(sql, /GRANT .*music_video_lip_sync_dispatch.*authenticated/);
});

test('web and mobile Music Video screens contain no lip-sync control or explanation', () => {
  const files = [
    '../app/veyrnox/_components/music/video/VideoNew.jsx',
    '../app/veyrnox/_components/music/video/VideoDetail.jsx',
    '../apps/mobile/src/components/music/video/VideoForm.tsx',
    '../apps/mobile/src/components/music/video/VideoDetailBody.tsx',
    '../apps/mobile/src/components/LibraryItem.tsx',
    '../apps/mobile/src/app/(app)/job/[id].tsx',
    '../app/veyrnox/app/audio/page.js',
  ].map(path => readFileSync(new URL(path, import.meta.url), 'utf8'));
  for (const source of files) assert.doesNotMatch(source, /lip[ -]?sync|latentsync/i);
});
