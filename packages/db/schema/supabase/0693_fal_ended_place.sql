-- 0693 (ADR-0402): a refunded fal job gives its capacity place back, but only with proof that fal is done with it.
-- Applying this file frees nothing, moves no credits and opens nothing. Needs 0688 (its change log).
-- Safe to apply twice. Undo: docs/operations/fal-ended-places.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- ── two new reasons, one new kind of log entry ──────────────────────────
ALTER TABLE public.fal_capacity_reservations
    DROP CONSTRAINT IF EXISTS fal_capacity_reservations_release_reason_check,
    ADD CONSTRAINT fal_capacity_reservations_release_reason_check CHECK (
        release_reason IN ('REJECTED', 'NOT_SUBMITTED', 'STORED', 'CALLBACK_ENDED', 'STAFF_CONFIRMED_ENDED'));
ALTER TABLE private.unknown_submit_change_log
    DROP CONSTRAINT IF EXISTS unknown_submit_change_log_kind_check,
    ADD CONSTRAINT unknown_submit_change_log_kind_check CHECK (kind IN ('setting', 'release', 'fal_place'));

-- ── automatic: our own processed, signed callback says that it ended ────
-- The body of 0238 plus the CALLBACK_ENDED branch. The callback handler also marks messages about a job that still
-- runs as processed, so the final status is checked here. It locks only the places.
CREATE OR REPLACE FUNCTION public.release_fal_capacity(p_limit INTEGER DEFAULT 25)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count INTEGER;
BEGIN
    WITH eligible AS (
        SELECT r.job_id, CASE WHEN d.state = 'REJECTED' THEN 'REJECTED'
            WHEN d.state = 'CLOSED' THEN 'NOT_SUBMITTED'
            WHEN j.state = 'REFUNDED' THEN 'CALLBACK_ENDED' ELSE 'STORED' END AS reason
        FROM public.fal_capacity_reservations r
        JOIN public.fal_dispatch d ON d.job_id = r.job_id
        JOIN public.jobs j ON j.id = r.job_id
        WHERE r.released_at IS NULL AND (
            d.state = 'REJECTED'
            OR (d.state = 'CLOSED' AND d.attempt_token IS NULL)
            OR (d.state = 'ACCEPTED' AND d.provider_job_id IS NOT NULL
                AND j.provider = 'fal' AND j.provider_job_id = d.provider_job_id
                AND (j.state = 'STORED' OR (j.state = 'REFUNDED' AND EXISTS (
                    SELECT 1 FROM public.webhook_events w
                    WHERE w.source = 'fal' AND w.external_id = d.provider_job_id AND w.processed_at IS NOT NULL
                      AND w.payload->>'status' IN ('OK', 'SUCCESS', 'completed', 'ERROR', 'failed'))))))
        ORDER BY r.created_at, r.job_id
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit,25),25))
    )
    UPDATE public.fal_capacity_reservations r SET released_at = now(), release_reason = e.reason
    FROM eligible e WHERE r.job_id = e.job_id AND r.released_at IS NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.release_fal_capacity(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_fal_capacity(INTEGER) TO service_role;

-- ── staff: fal's own history says that it ended, or that it never ran ───
-- For the database owner only. It never changes credits, the job, or the daily count and cost.
CREATE OR REPLACE FUNCTION public.release_ended_fal_place(
    p_job_id UUID, p_request_id TEXT, p_outcome TEXT, p_staff TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    v_job      public.jobs%ROWTYPE;
    v_send     public.fal_dispatch%ROWTYPE;
    v_never    BOOLEAN := p_outcome IS NOT DISTINCT FROM 'never_ran';
    v_reason   TEXT := CASE WHEN p_outcome = 'never_ran' THEN 'REJECTED' ELSE 'STAFF_CONFIRMED_ENDED' END;
    v_new      TEXT := CASE WHEN p_outcome = 'never_ran' THEN 'REJECTED' ELSE 'ACCEPTED' END;
    v_taken    BOOLEAN;
    v_known    BOOLEAN;
    v_recorded JSONB;
BEGIN
    IF p_staff IS NULL OR p_staff !~ '^[A-Za-z][A-Za-z0-9 ._-]{0,39}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STAFF');
    END IF;
    IF p_outcome IS NULL OR p_outcome NOT IN ('completed', 'failed', 'cancelled', 'never_ran') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_OUTCOME');
    END IF;
    IF (v_never AND p_request_id IS NOT NULL)
       OR (NOT v_never AND (p_request_id IS NULL OR p_request_id !~ '^[A-Za-z0-9._-]{1,128}$')) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_REQUEST_ID');
    END IF;

    -- One staff call at a time: two people cannot use one fal request for two jobs. Then job, send record, place,
    -- the order of every other function that locks them.
    PERFORM pg_catalog.pg_advisory_xact_lock(693, 1);
    SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'JOB_NOT_FOUND'); END IF;
    IF v_job.state <> 'REFUNDED' THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_REFUNDED'); END IF;
    SELECT * INTO v_send FROM public.fal_dispatch WHERE job_id = p_job_id FOR UPDATE;
    PERFORM 1 FROM public.fal_capacity_reservations WHERE job_id = p_job_id AND released_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'NO_HELD_PLACE'); END IF;
    IF v_send.state IS NULL OR v_send.state NOT IN ('UNKNOWN', 'ACCEPTED') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'WRONG_SEND_STATE');
    END IF;

    -- Every place where a supplier task id is kept. v_taken: another job has this id. v_known: this job has one.
    SELECT COALESCE(bool_or(s.job_id <> p_job_id AND s.task = p_request_id), false), COALESCE(bool_or(s.job_id = p_job_id), false)
      INTO v_taken, v_known
      FROM (SELECT id AS job_id, provider_job_id AS task FROM public.jobs
            UNION ALL SELECT job_id, provider_job_id FROM public.crun_dispatch
            UNION ALL SELECT job_id, provider_job_id FROM public.music_video_dispatch
            UNION ALL SELECT job_id, provider_job_id FROM public.fal_dispatch
            UNION ALL SELECT job_id, provider_job_id FROM public.job_steps
            UNION ALL SELECT job_id, supplier_job_id FROM public.job_attempts) s
     WHERE s.task IS NOT NULL AND (s.job_id = p_job_id OR s.task = p_request_id);

    IF v_never THEN
        IF v_known OR v_send.state <> 'UNKNOWN' THEN RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_KNOWN'); END IF;
    ELSIF (v_send.state = 'ACCEPTED' AND v_send.provider_job_id IS DISTINCT FROM p_request_id)
       OR (v_job.provider_job_id IS NOT NULL AND v_job.provider_job_id <> p_request_id) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_MISMATCH');
    ELSIF v_taken THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_TAKEN');
    END IF;

    IF v_send.state = 'UNKNOWN' THEN
        v_recorded := public.record_fal_dispatch(p_job_id, v_send.attempt_token, v_new, p_request_id);
        IF v_recorded->>'ok' IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION 'fal send record refused: %', v_recorded->>'code';
        END IF;
    END IF;
    UPDATE public.fal_capacity_reservations SET released_at = now(), release_reason = v_reason
     WHERE job_id = p_job_id AND released_at IS NULL;
    INSERT INTO private.unknown_submit_change_log(kind, actor, job_id, old_values, new_values, reason)
    VALUES ('fal_place', p_staff, p_job_id,
            jsonb_build_object('send_state', v_send.state, 'request_id', v_send.provider_job_id),
            jsonb_build_object('send_state', v_new, 'request_id', p_request_id, 'release_reason', v_reason), p_outcome);
    RETURN jsonb_build_object('ok', true, 'job_id', p_job_id, 'release_reason', v_reason);
END $$;
REVOKE ALL ON FUNCTION public.release_ended_fal_place(UUID, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
