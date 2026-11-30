-- ADR-0381: music video API. Admission controls, composed supplier prompt, owner reads,
-- redo text for screening, one notification per video, telemetry paths. No table, no grant to a browser role.
BEGIN;
-- 0642's body plus: AI controls, a whole-press window check, and the look in every supplier prompt.
CREATE OR REPLACE FUNCTION public.music_video_submit(p_auth_id TEXT,p_quote_id UUID,p_idempotency_key TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE; q public.music_video_quotes%ROWTYPE; r public.music_video_requests%ROWTYPE;
 amount INTEGER; shot INTEGER; joining INTEGER; debit JSONB; refusal JSONB; jobs JSONB:='[]'; jid UUID; n INTEGER; key TEXT; parts TEXT[]; source_code TEXT;
 rate_limit INTEGER; used INTEGER; needed INTEGER; retry INTEGER; shot_prompt TEXT;
BEGIN
 SELECT * INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(u.id::text));
 SELECT * INTO q FROM public.music_video_quotes WHERE id=p_quote_id AND user_id=u.id;
 IF q.redo_of_request_id IS NOT NULL THEN
  PERFORM id FROM public.jobs WHERE id IN (SELECT job_id FROM private.music_video_request_shots(q.redo_of_request_id)) ORDER BY id FOR UPDATE;
  PERFORM id FROM public.assets WHERE job_id IN (SELECT job_id FROM private.music_video_request_shots(q.redo_of_request_id)) ORDER BY id FOR UPDATE;
 END IF;
 PERFORM 1 FROM public.credit_balances WHERE user_id=u.id FOR UPDATE;
 SELECT * INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF p_idempotency_key IS NULL OR p_idempotency_key!~'^[A-Za-z0-9._-]{8,128}$' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO amount FROM public.credit_balances WHERE user_id=u.id;
 SELECT * INTO r FROM public.music_video_requests WHERE user_id=u.id AND idempotency_key=p_idempotency_key;
 IF FOUND THEN IF r.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT jsonb_agg(job_id ORDER BY ordinal) INTO jobs FROM private.music_video_request_shots(r.id);
  RETURN jsonb_build_object('ok',true,'idempotent',true,'request_id',r.id,'shot_job_ids',jobs,'join_job_id',r.join_job_id, 'total_credits',(SELECT total_credits FROM public.music_video_quotes WHERE id=r.quote_id),'balance_after',amount);
 END IF;
 IF EXISTS(SELECT 1 FROM public.runtime_switches sw WHERE sw.key='generation' AND sw.state='off') THEN RETURN jsonb_build_object('ok',false,'code','FEATURE_PAUSED'); END IF;
 SELECT * INTO q FROM public.music_video_quotes WHERE id=p_quote_id AND user_id=u.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_video_requests WHERE quote_id=q.id) THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_USED'); END IF;
 IF q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 IF u.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 -- The same controls check_generation_rate_limit (0623) reads; they can only lower the limit, and a replay never reaches them.
 IF EXISTS(SELECT 1 FROM public.user_ai_controls c WHERE c.user_id=u.id AND c.ai_disabled) THEN RETURN jsonb_build_object('ok',false,'code','AI_DISABLED'); END IF;
 rate_limit:=LEAST(10,(SELECT c.gen_limit_per_window FROM public.user_ai_controls c WHERE c.user_id=u.id),(SELECT p.gen_limit_per_window FROM public.ai_limit_policy p));
 -- Deletion may have scrubbed an unused quote since it was issued. No debit may precede this check.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(q.shot_prompts) WITH ORDINALITY p(prompt,ordinal)
 WHERE (q.redo_of_request_id IS NULL OR p.ordinal=ANY(q.redo_ordinals)) AND (p.prompt IS NULL OR p.prompt !~ '[^[:space:]]')) THEN
  RETURN jsonb_build_object('ok',false,'code','PROMPT_REQUIRED'); END IF;
 IF q.look !~ '[^[:space:]]' THEN RETURN jsonb_build_object('ok',false,'code','LOOK_REQUIRED'); END IF;
 IF q.redo_of_request_id IS NOT NULL THEN
  source_code:=private.music_video_redo_source(u.id,q.redo_of_request_id);
  IF source_code IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code',source_code); END IF;
  IF cardinality(q.redo_ordinals)<>(SELECT count(DISTINCT x) FROM unnest(q.redo_ordinals) x)
  OR EXISTS(SELECT 1 FROM unnest(q.redo_ordinals) x WHERE x IS NULL OR x NOT BETWEEN 1 AND (q.length_seconds+7)/8)
  OR EXISTS(SELECT 1 FROM generate_series(1,(q.length_seconds+7)/8) i WHERE NOT i=ANY(q.redo_ordinals)
   AND (SELECT count(*) FROM private.music_video_request_shots(q.redo_of_request_id) s
    WHERE s.ordinal=i AND private.music_video_shot_usable(u.id,s.job_id))<>1) THEN
   RETURN jsonb_build_object('ok',false,'code','NOT_REUSABLE'); END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM private.music_video_song(u.id,q.song_version_id)) THEN RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 SELECT p.shot,p.joining INTO shot,joining FROM private.music_video_prices(q.length_seconds) p;
 IF shot IS DISTINCT FROM q.shot_credits OR joining IS DISTINCT FROM q.join_credits THEN RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;
 IF (SELECT count(*) FROM public.music_video_requests WHERE user_id=u.id AND status IN ('debited','joining'))>=2 THEN RETURN jsonb_build_object('ok',false,'code','TOO_MANY_OPEN'); END IF;
 IF NOT private.editor_render_capacity(u.id,p_auth_id::uuid,52428800) THEN RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 IF coalesce(amount,0)<q.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
 -- Every purchased shot and the join take one slot: refuse a press that cannot fit before any write.
 needed:=1+CASE WHEN q.redo_of_request_id IS NULL THEN jsonb_array_length(q.shot_prompts) ELSE cardinality(q.redo_ordinals) END;
 IF needed>rate_limit THEN RETURN jsonb_build_object('ok',false,'code','LIMIT_TOO_LOW'); END IF;
 SELECT count(*),greatest(1,coalesce(ceil(extract(epoch FROM (min(created_at)+interval '60 seconds'-now()))),60))::integer INTO used,retry
 FROM public.jobs WHERE user_id=u.id AND model_id<>'editor-manual-commit' AND created_at>now()-interval '60 seconds';
 IF used+needed>rate_limit THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','count',used,'limit',rate_limit,
  'retry_after_seconds',retry); END IF;
 BEGIN
  INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key) VALUES(u.id,q.id,p_idempotency_key) RETURNING * INTO r;
  key:='mv-'||replace(r.id::text,'-','');
  FOR n IN 1..jsonb_array_length(q.shot_prompts) LOOP
   IF q.redo_of_request_id IS NOT NULL AND NOT n=ANY(q.redo_ordinals) THEN
    SELECT s.job_id INTO jid FROM private.music_video_request_shots(q.redo_of_request_id) s WHERE s.ordinal=n;
    INSERT INTO public.music_video_reused_shots(request_id,ordinal,job_id) VALUES(r.id,n,jid);
    jobs:=jobs||jsonb_build_array(jid); CONTINUE;
   END IF;
   shot_prompt:=q.look||E'\n'||(q.shot_prompts->>(n-1));
   debit:=public.ledger_debit(u.id,key||'-s'||n,shot,'debit:generation',q.shot_model_id, jsonb_build_object('prompt',shot_prompt,'aspect_ratio',q.aspect),rate_limit,60);
   IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN refusal:=CASE WHEN debit->>'ok' IS DISTINCT FROM 'true' THEN debit ELSE jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT') END;
    RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
   jid:=(debit->>'job_id')::uuid; jobs:=jobs||jsonb_build_array(jid);
   INSERT INTO public.music_video_shots(request_id,ordinal,job_id) VALUES(r.id,n,jid);
   INSERT INTO public.music_video_dispatch(job_id,endpoint,payload) VALUES(jid,'crun:google/veo3-1-lite-t2v',
    jsonb_build_object('model','google/veo3-1-lite-t2v','input',jsonb_build_object('prompt',shot_prompt,'duration',8,'resolution','720p','aspect_ratio',q.aspect)));
  END LOOP;
  debit:=public.ledger_debit(u.id,key||'-join',joining,'debit:editor_render','editor-server-render',jsonb_build_object('kind','music-video-join','request_id',r.id),rate_limit,60);
  IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN refusal:=CASE WHEN debit->>'ok' IS DISTINCT FROM 'true' THEN debit ELSE jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT') END;
   RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
  UPDATE public.music_video_requests SET join_job_id=(debit->>'job_id')::uuid WHERE id=r.id;
 EXCEPTION WHEN OTHERS THEN IF refusal IS NOT NULL THEN RETURN refusal; END IF;
  IF starts_with(SQLERRM,'PROVIDER_SPEND_LIMIT:') THEN parts:=string_to_array(SQLERRM,':');
   RETURN jsonb_build_object('ok',false,'code','PROVIDER_SPEND_LIMIT','scope',parts[2],'retry_after_seconds',parts[3]::integer);
  END IF;
  RAISE;
 END;
 RETURN jsonb_build_object('ok',true,'idempotent',false,'request_id',r.id,'total_credits',q.total_credits, 'balance_after',debit->'balance_after','shot_job_ids',jobs,'join_job_id',debit->'job_id');
END $$;
REVOKE ALL ON FUNCTION public.music_video_submit(TEXT,UUID,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_submit(TEXT,UUID,TEXT) TO service_role;

-- Credits and receipt lines come from the ledger. A reused shot was bought by an earlier press, so it costs this one nothing.
CREATE OR REPLACE FUNCTION private.music_video_view(p_request UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH lines AS (
  SELECT own.kind,own.ordinal,own.place,own.job_id,l.delta,l.created_at
  FROM (SELECT 'shot' AS kind,s.ordinal,s.ordinal AS place,s.job_id FROM public.music_video_shots s WHERE s.request_id=p_request
   UNION ALL SELECT 'join',NULL,5,r.join_job_id FROM public.music_video_requests r WHERE r.id=p_request) own
  JOIN public.ledger_entries l ON l.job_id=own.job_id
  WHERE (l.delta<0 AND l.reason LIKE 'debit:%') OR l.delta>0
 )
 SELECT jsonb_build_object('id',r.id,'idempotency_key',r.idempotency_key,'status',r.status,'aspect',q.aspect,
  'length_seconds',q.length_seconds,'redo_of',q.redo_of_request_id,'created_at',r.created_at,
  'shots',(SELECT coalesce(jsonb_agg(jsonb_build_object('ordinal',s.ordinal,'job_id',s.job_id,'state',shot.state,
   'error_code',shot.error_code,'credits',coalesce((SELECT sum(-l.delta) FROM lines l WHERE l.job_id=s.job_id AND l.delta<0),0),
   'refunded',EXISTS(SELECT 1 FROM lines l WHERE l.job_id=s.job_id AND l.delta>0),'reused',s.reused) ORDER BY s.ordinal),'[]'::jsonb)
   FROM private.music_video_request_shots(r.id) s JOIN public.jobs shot ON shot.id=s.job_id),
  'join',jsonb_build_object('job_id',j.id,'state',j.state,'refunded',EXISTS(SELECT 1 FROM lines l WHERE l.job_id=j.id AND l.delta>0)),
  'receipt',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',l.kind,'ordinal',l.ordinal,
   'type',CASE WHEN l.delta<0 THEN 'debit' ELSE 'refund' END,'credits',abs(l.delta),'created_at',l.created_at)
   ORDER BY l.place,l.delta>0),'[]'::jsonb) FROM lines l),
  'charged_credits',(SELECT coalesce(sum(-l.delta) FILTER(WHERE l.delta<0),0) FROM lines l),
  -- What the ledger returned. A part an ended subscription cycle paid for is expired again in the same call (ADR-0064).
  'refunded_credits',(SELECT coalesce(sum(l.delta) FILTER(WHERE l.delta>0),0) FROM lines l),
  'can_cancel',r.status IN ('debited','joining') AND j.state<>'SUBMITTED',
  'can_redo',private.music_video_redo_source(r.user_id,r.id) IS NULL)
 FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 JOIN public.jobs j ON j.id=r.join_job_id WHERE r.id=p_request;
$$;
REVOKE ALL ON FUNCTION private.music_video_view(UUID) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.music_video_get(p_auth_id TEXT,p_request_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT jsonb_build_object('ok',true,'video',private.music_video_view(r.id))
 FROM public.music_video_requests r JOIN public.users u ON u.id=r.user_id
 WHERE r.id=p_request_id AND u.auth_id=p_auth_id AND u.deleted_at IS NULL),jsonb_build_object('ok',false,'code','NOT_FOUND'));
$$;
-- The cursor is the last request the caller was shown; another account's id is not a cursor.
CREATE OR REPLACE FUNCTION public.music_video_list(p_auth_id TEXT,p_limit INTEGER DEFAULT 10,p_before UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE uid UUID; edge public.music_video_requests%ROWTYPE; ids UUID[]; bound INTEGER:=greatest(1,least(coalesce(p_limit,10),20));
BEGIN
 SELECT id INTO uid FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF p_before IS NOT NULL THEN
  SELECT * INTO edge FROM public.music_video_requests WHERE id=p_before AND user_id=uid;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','INVALID_CURSOR'); END IF;
 END IF;
 SELECT array_agg(page.id ORDER BY page.created_at DESC,page.id DESC) INTO ids FROM (
  SELECT r.id,r.created_at FROM public.music_video_requests r WHERE r.user_id=uid
  AND (p_before IS NULL OR (r.created_at,r.id)<(edge.created_at,edge.id))
  ORDER BY r.created_at DESC,r.id DESC LIMIT bound+1) page;
 RETURN jsonb_build_object('ok',true,
  'videos',(SELECT coalesce(jsonb_agg(private.music_video_view(x.id) ORDER BY x.n),'[]'::jsonb)
   FROM unnest(ids[1:bound]) WITH ORDINALITY x(id,n)),
  'next_before',CASE WHEN cardinality(ids)>bound THEN ids[bound] END);
END $$;
-- The stored text a redo would keep, read by the server only, so it can be screened before it is bought again.
CREATE OR REPLACE FUNCTION public.music_video_redo_text(p_auth_id TEXT,p_request_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE uid UUID; code TEXT;
BEGIN
 SELECT id INTO uid FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 code:=private.music_video_redo_source(uid,p_request_id);
 IF code IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code',code); END IF;
 RETURN (SELECT jsonb_build_object('ok',true,'look',q.look,'shots',q.shot_prompts)
 FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id WHERE r.id=p_request_id AND r.user_id=uid);
END $$;
REVOKE ALL ON FUNCTION public.music_video_get(TEXT,UUID),public.music_video_list(TEXT,INTEGER,UUID),public.music_video_redo_text(TEXT,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_get(TEXT,UUID),public.music_video_list(TEXT,INTEGER,UUID),public.music_video_redo_text(TEXT,UUID) TO service_role;

-- 0508's body, for one notification per music video.
CREATE OR REPLACE FUNCTION public.push_enqueue_job_events(p_limit INTEGER DEFAULT 200)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_n INTEGER;
BEGIN
    WITH people AS (
        SELECT DISTINCT t.user_id FROM public.push_tokens t
         WHERE t.disabled_at IS NULL AND t.notify_jobs
    ), due AS (
        SELECT j.user_id, j.id AS job_id,
               CASE WHEN j.state = 'STORED' THEN 'job_done' ELSE 'job_failed' END AS kind
          FROM people p
          JOIN public.jobs j ON j.user_id = p.user_id
         -- A music video join waits for its shots, so its clock starts with the render.
         -- The plain bound stays indexable; the window per kind narrows it.
         WHERE j.created_at > now() - interval '6 hours'
           AND CASE WHEN private.music_video_join_job(j.id) THEN coalesce(j.editor_render_started_at, j.created_at)
                    ELSE j.created_at END > now() - interval '2 hours'
           AND j.updated_at > now() - interval '15 minutes'
           AND j.state IN ('STORED', 'FAILED', 'REFUNDED')
           AND j.error_code IS DISTINCT FROM 'user_cancelled'
           AND COALESCE(j.provider, '') <> 'openrouter-chat'
           AND j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis'
           -- A local render (0504) finishes while the person watches; it is not news.
           AND COALESCE(j.provider, '') <> 'local'
           -- The join speaks for the whole video: its shots never notify, and never take a LIMIT slot.
           AND NOT EXISTS (SELECT 1 FROM public.music_video_shots s WHERE s.job_id = j.id)
         ORDER BY j.updated_at
         LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 200), 1000))
    ), ins AS (
        INSERT INTO public.push_outbox (user_id, job_id, kind)
        SELECT user_id, job_id, kind FROM due
        ON CONFLICT (job_id, kind) DO NOTHING
        RETURNING 1
    )
    SELECT count(*) INTO v_n FROM ins;
    RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.push_enqueue_job_events(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_enqueue_job_events(INTEGER) TO service_role;

-- 0536's body; a join tells the sender it is one, because its stored shots stay charged.
CREATE OR REPLACE FUNCTION public.push_claim_batch(p_limit INTEGER DEFAULT 50, p_lease_seconds INTEGER DEFAULT 120)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_ids UUID[];
    v_out JSONB;
BEGIN
    WITH picked AS (
        SELECT o.id FROM public.push_outbox o
         WHERE o.state = 'pending' AND o.next_attempt_at <= now()
           AND (o.claimed_until IS NULL OR o.claimed_until < now())
         ORDER BY o.created_at
         LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 200))
         FOR UPDATE SKIP LOCKED
    ), claimed AS (
        UPDATE public.push_outbox o
           SET attempts = o.attempts + 1,
               claimed_until = now() + make_interval(secs => GREATEST(30, LEAST(COALESCE(p_lease_seconds, 120), 600)))
          FROM picked WHERE o.id = picked.id
        RETURNING o.id
    )
    SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_ids FROM claimed;
    -- Nobody left to tell: close the item instead of sending to no one.
    UPDATE public.push_outbox o
       SET state = 'dead', claimed_until = NULL, last_error = 'no_active_token'
     WHERE o.id = ANY(v_ids)
       AND NOT EXISTS (SELECT 1 FROM public.push_tokens t
                        WHERE t.user_id = o.user_id AND t.disabled_at IS NULL AND t.notify_jobs);

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', o.id, 'kind', o.kind, 'job_id', o.job_id, 'job_state', j.state::text,
               'modality', m.modality, 'attempts', o.attempts, 'music_path', o.music_path,
               'music_video', private.music_video_join_job(o.job_id),
               'tokens', (SELECT jsonb_agg(jsonb_build_object('id', t.id, 'token', t.token))
                            FROM public.push_tokens t
                           WHERE t.user_id = o.user_id AND t.disabled_at IS NULL AND t.notify_jobs))
               ORDER BY o.created_at), '[]'::jsonb)
      INTO v_out
      FROM public.push_outbox o
      LEFT JOIN public.jobs j ON j.id = o.job_id
      LEFT JOIN public.model_catalog m ON m.id = j.model_id
     WHERE o.id = ANY(v_ids) AND o.state = 'pending';
    RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION public.push_claim_batch(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_claim_batch(INTEGER, INTEGER) TO service_role;

DO $$
BEGIN
    IF to_regprocedure('public.telemetry_path_allowed_pre_0643(text)') IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text) RENAME TO telemetry_path_allowed_pre_0643;
    END IF;
END $$;
CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT p_path IN ('/api/v1/music/videos','/api/v1/music/videos/song','/api/v1/music/videos/quote',
        '/api/v1/music/videos/redo-quote','/api/v1/music/videos/submit','/api/v1/music/videos/:id',
        '/api/v1/music/videos/:id/cancel')
        OR public.telemetry_path_allowed_pre_0643(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC, anon, authenticated, service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
