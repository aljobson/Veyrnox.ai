-- Music Video lip sync: the first live purchase (2026-12-04) came out silent. Concat's join file was already
-- silent (-91 dB) and latentsync kept what it was given. The finishing pass now gets the exact song segment as
-- its audio, so the claim also returns where that song is and which part of it the video uses (ADR-0381
-- amendment). Only the returned JSON grows; selection, locking, prices and refunds are 0658's.
-- Safe to roll back to the 0658 body: the Worker falls back to its previous inputs when the 'song' key is absent.
BEGIN;

CREATE OR REPLACE FUNCTION public.claim_music_video_lip_sync()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate RECORD; token UUID:=gen_random_uuid(); result JSONB;
BEGIN
 SELECT r.id,r.lip_sync_job_id,r.join_job_id,render.r2_key,
  song.r2_key AS song_key,song.mime_type AS song_mime,song.size_bytes AS song_size,q.start_ms,
  coalesce(NULLIF(assembly.inputs->>'seconds','')::numeric,q.length_seconds) AS seconds INTO candidate
 FROM public.music_video_requests r JOIN public.jobs assembly ON assembly.id=r.join_job_id AND assembly.state='STORED'
 JOIN public.editor_library_renders render ON render.source_job_id=assembly.id AND render.state='stored' AND render.expires_at>now()
 JOIN public.jobs finished ON finished.id=r.lip_sync_job_id AND finished.state='DEBITED' AND finished.provider IS NULL AND finished.provider_job_id IS NULL
 JOIN public.music_video_lip_sync_dispatch d ON d.job_id=finished.id AND d.state='WAITING'
 JOIN public.users u ON u.id=r.user_id AND u.frozen_at IS NULL AND u.deleted_at IS NULL
 JOIN public.music_video_quotes q ON q.id=r.quote_id
 LEFT JOIN LATERAL private.music_video_song(r.user_id,q.song_version_id) song ON true
 WHERE r.status='joining' AND finished.deleted_at IS NULL AND render.r2_key IS NOT NULL
 ORDER BY r.created_at,r.id LIMIT 1 FOR UPDATE OF d,finished SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.music_video_lip_sync_dispatch SET state='STARTED',attempt_token=token,started_at=clock_timestamp(),updated_at=now()
 WHERE job_id=candidate.lip_sync_job_id;
 result:=jsonb_build_object('job_id',candidate.lip_sync_job_id,'attempt_token',token,
  'endpoint','fal-ai/latentsync','r2_key',candidate.r2_key);
 -- 'song' is always present from here on. An explicit null means the song is gone (a takedown after admission):
 -- the Worker refunds the finishing line. Only a claim with no 'song' key at all (0658's body) keeps the old inputs.
 result:=result||jsonb_build_object('song',CASE WHEN candidate.song_key IS NULL THEN NULL
  ELSE jsonb_build_object('r2_key',candidate.song_key,'mime_type',candidate.song_mime,
   'size_bytes',candidate.song_size,'start_ms',candidate.start_ms,'seconds',candidate.seconds) END);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.claim_music_video_lip_sync() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_music_video_lip_sync() TO service_role;

COMMIT;
