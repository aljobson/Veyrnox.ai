-- 0688 (ADR-0401): a paid job whose supplier reply was lost gets an answer by itself.
-- The switch starts OFF: applying this file refunds nothing. Amends ADR-0307, ADR-0323 and ADR-0376.
-- Safe to apply twice. Rollback: docs/operations/provider-spend-guards.md.
BEGIN;
SET LOCAL lock_timeout = '5s';
-- ── private records ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.unknown_submit_policy (
    singleton          BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
    enabled            BOOLEAN NOT NULL DEFAULT false,
    hold_minutes       INTEGER NOT NULL DEFAULT 15 CHECK (hold_minutes BETWEEN 10 AND 60),
    batch_limit        INTEGER NOT NULL DEFAULT 5 CHECK (batch_limit BETWEEN 1 AND 25),
    daily_refund_limit INTEGER DEFAULT 5 CHECK (daily_refund_limit >= 1), -- NULL: no limit
    updated_by         TEXT NOT NULL CHECK (updated_by ~ '^[A-Za-z][A-Za-z0-9 ._-]{0,39}$'),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row for each job that settle refunded, failed on or held. Ids and fixed words only.
CREATE TABLE IF NOT EXISTS public.unknown_submit_settlements (
    job_id         UUID PRIMARY KEY REFERENCES public.jobs(id) ON DELETE RESTRICT,
    user_id        UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    kind           TEXT NOT NULL CHECK (kind IN ('generic', 'fal', 'music')),
    failures       INTEGER NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND 5),
    next_try_at    TIMESTAMPTZ,
    staff_hold_at  TIMESTAMPTZ,
    released_at    TIMESTAMPTZ,
    released_by    TEXT CHECK (released_by ~ '^[A-Za-z][A-Za-z0-9 ._-]{0,39}$'),
    release_reason TEXT CHECK (release_reason IN ('not_found_at_supplier', 'supplier_confirmed_not_run', 'approved_exception')),
    settled_at     TIMESTAMPTZ,
    ended_by       TEXT CHECK (ended_by IN ('auto', 'staff')),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT unknown_submit_settlements_release_check CHECK (num_nulls(released_at, released_by, release_reason) IN (0, 3)),
    CONSTRAINT unknown_submit_settlements_end_check CHECK ((settled_at IS NULL) = (ended_by IS NULL))
);
CREATE INDEX IF NOT EXISTS unknown_submit_settlements_user_idx ON public.unknown_submit_settlements(user_id, settled_at);
CREATE INDEX IF NOT EXISTS unknown_submit_settlements_settled_idx ON public.unknown_submit_settlements(settled_at);

CREATE TABLE IF NOT EXISTS public.unknown_submit_heartbeat (
    singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
    beat_at   TIMESTAMPTZ NOT NULL
);

-- Who changed a setting and who released a job. job_id has no foreign key: this log outlives the cleanup.
CREATE TABLE IF NOT EXISTS private.unknown_submit_change_log (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    kind       TEXT NOT NULL CHECK (kind IN ('setting', 'release')),
    actor      TEXT NOT NULL,
    db_role    TEXT NOT NULL DEFAULT session_user,
    job_id     UUID,
    old_values JSONB,
    new_values JSONB,
    reason     TEXT,
    idempotency_key UUID -- of a release: the same command sent again finds its first answer here
);
CREATE UNIQUE INDEX IF NOT EXISTS unknown_submit_change_log_key_idx
    ON private.unknown_submit_change_log(kind, idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.unknown_submit_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unknown_submit_policy FORCE ROW LEVEL SECURITY;
ALTER TABLE public.unknown_submit_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unknown_submit_settlements FORCE ROW LEVEL SECURITY;
ALTER TABLE public.unknown_submit_heartbeat ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unknown_submit_heartbeat FORCE ROW LEVEL SECURITY;
ALTER TABLE private.unknown_submit_change_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.unknown_submit_change_log FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.unknown_submit_policy, public.unknown_submit_settlements, public.unknown_submit_heartbeat,
    private.unknown_submit_change_log FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.unknown_submit_append_only()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    RAISE EXCEPTION '% refuses % (0688)', TG_TABLE_NAME, TG_OP;
END $$;

CREATE OR REPLACE FUNCTION private.unknown_submit_policy_stamp()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.unknown_submit_policy_log()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    INSERT INTO private.unknown_submit_change_log(kind, actor, old_values, new_values)
    VALUES ('setting',
        CASE WHEN TG_OP = 'DELETE' THEN session_user::text ELSE NEW.updated_by END,
        CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
        CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
    RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION private.unknown_submit_append_only(), private.unknown_submit_policy_stamp(),
    private.unknown_submit_policy_log() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE TRIGGER unknown_submit_change_log_no_update
    BEFORE UPDATE OR DELETE ON private.unknown_submit_change_log
    FOR EACH ROW EXECUTE FUNCTION private.unknown_submit_append_only();
CREATE OR REPLACE TRIGGER unknown_submit_change_log_no_truncate
    BEFORE TRUNCATE ON private.unknown_submit_change_log
    FOR EACH STATEMENT EXECUTE FUNCTION private.unknown_submit_append_only();
CREATE OR REPLACE TRIGGER unknown_submit_policy_stamp
    BEFORE INSERT OR UPDATE ON public.unknown_submit_policy
    FOR EACH ROW EXECUTE FUNCTION private.unknown_submit_policy_stamp();
CREATE OR REPLACE TRIGGER unknown_submit_policy_log
    AFTER INSERT OR UPDATE OR DELETE ON public.unknown_submit_policy
    FOR EACH ROW EXECUTE FUNCTION private.unknown_submit_policy_log();
CREATE OR REPLACE TRIGGER unknown_submit_policy_no_truncate
    BEFORE TRUNCATE ON public.unknown_submit_policy
    FOR EACH STATEMENT EXECUTE FUNCTION private.unknown_submit_append_only();

INSERT INTO public.unknown_submit_policy(updated_by) VALUES ('migration-0688') ON CONFLICT DO NOTHING;

INSERT INTO public.security_rules(rule_id, title, level, tags, window_minutes, threshold)
VALUES ('SEC-009', 'Unknown jobs of one account wait for staff', 'high', ARRAY['attack.impact', 'attack.t1657'], 1440, 1)
ON CONFLICT (rule_id) DO NOTHING;

-- ── which jobs wait, and since when ─────────────────────────────────────
-- Only unknown jobs are in this index, so it stays tiny.
CREATE INDEX IF NOT EXISTS jobs_unknown_submit_idx ON public.jobs(updated_at)
    WHERE state = 'DEBITED' AND error_code = 'provider_outcome_unknown' AND provider_job_id IS NULL;

-- Every job that waits now. A settlement row says nothing once its job has ended, so all readers
-- (settle, release, status, staff) start here. Only the kinds generic, fal and music are settled:
-- every other kind has its own flow, a saved supplier answer, or is refunded by sweep_stuck_jobs.
CREATE OR REPLACE VIEW private.unknown_submit_jobs WITH (security_invoker = true) AS
SELECT j.id AS job_id, j.user_id, j.created_at,
    CASE
        WHEN l.job_id IS NOT NULL THEN 'lip_sync'
        WHEN v.job_id IS NOT NULL THEN 'video'
        WHEN private.music_video_join_job(j.id) THEN 'join'
        WHEN j.inputs->>'kind' = 'speech_analysis' THEN 'speech'
        WHEN j.inputs->>'kind' = 'chat' THEN 'chat'
        WHEN j.inputs->>'kind' = 'editor_ai_edit'
            OR EXISTS (SELECT 1 FROM public.editor_manual_commit_operations o WHERE o.job_id = j.id) THEN 'editor'
        WHEN c.state <> 'UNKNOWN' THEN 'music_other_state'
        WHEN c.state = 'UNKNOWN' THEN 'music'
        WHEN f.state <> 'UNKNOWN' THEN 'fal_other_state'
        WHEN NOT EXISTS (SELECT 1 FROM public.provider_spend_reservations r WHERE r.user_id = j.user_id
            AND (r.effect_key = j.idempotency_key OR starts_with(r.effect_key, j.idempotency_key || ':a'))) THEN 'unreserved'
        WHEN f.state = 'UNKNOWN' THEN 'fal'
        ELSE 'generic'
    END AS kind,
    -- The clock starts when the reply was lost, not when the job was paid.
    coalesce(l.updated_at, v.resolved_at, c.resolved_at, f.resolved_at, j.updated_at) AS start_at,
    coalesce(l.job_id, v.job_id, c.job_id, f.job_id) IS NOT NULL AS has_record,
    coalesce(s.failures, 0) AS failures, s.next_try_at, s.staff_hold_at, s.released_at
FROM public.jobs j
LEFT JOIN public.music_video_lip_sync_dispatch l ON l.job_id = j.id
LEFT JOIN public.music_video_dispatch v ON v.job_id = j.id
LEFT JOIN public.crun_dispatch c ON c.job_id = j.id
LEFT JOIN public.fal_dispatch f ON f.job_id = j.id
LEFT JOIN public.unknown_submit_settlements s ON s.job_id = j.id
WHERE j.state = 'DEBITED' AND j.error_code = 'provider_outcome_unknown' AND j.provider_job_id IS NULL;
REVOKE ALL ON private.unknown_submit_jobs FROM PUBLIC, anon, authenticated, service_role;

-- A job without a send record can be marked again and again, so its age alone ends the wait at 70 minutes.
CREATE OR REPLACE FUNCTION private.unknown_submit_due(p_start TIMESTAMPTZ, p_created TIMESTAMPTZ, p_has_record BOOLEAN, p_hold INTEGER)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT p_start <= now() - make_interval(mins => p_hold)
        OR (p_created <= now() - interval '60 minutes' AND p_start <= now() - interval '10 minutes')
        OR (NOT p_has_record AND p_created <= now() - interval '70 minutes')
$$;
-- The same idea for the alert: how long a job may wait before somebody must look.
CREATE OR REPLACE FUNCTION private.unknown_submit_late(p_start TIMESTAMPTZ, p_created TIMESTAMPTZ, p_has_record BOOLEAN, p_minutes INTEGER)
RETURNS BOOLEAN LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT p_start <= now() - make_interval(mins => p_minutes)
        OR (NOT p_has_record AND p_created <= now() - interval '75 minutes' AND p_start <= now() - interval '3 minutes')
$$;

-- ── settle ──────────────────────────────────────────────────────────────
-- One job. Everything here succeeds together or is undone together: the caller catches the error.
CREATE OR REPLACE FUNCTION private.settle_one_unknown_submit(p_job_id UUID, p_hold INTEGER, p_limit INTEGER)
RETURNS TEXT LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_job   public.jobs%ROWTYPE;
    v_token UUID;
    v_wait  RECORD;
    v_held  INTEGER;
    v_res   JSONB;
BEGIN
    -- Lock order: job, send record, settlement row, balance (inside the refund).
    SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN 'busy'; END IF;
    SELECT attempt_token INTO v_token FROM public.crun_dispatch WHERE job_id = p_job_id FOR UPDATE;
    PERFORM 1 FROM public.fal_dispatch WHERE job_id = p_job_id FOR UPDATE;
    PERFORM 1 FROM public.unknown_submit_settlements WHERE job_id = p_job_id FOR UPDATE;

    -- Look again now that nobody else can change it.
    SELECT * INTO v_wait FROM private.unknown_submit_jobs w WHERE w.job_id = p_job_id;
    IF NOT FOUND OR v_wait.kind NOT IN ('generic', 'fal', 'music') OR v_wait.staff_hold_at IS NOT NULL
       OR v_wait.failures >= 5 OR v_wait.next_try_at > now()
       OR NOT private.unknown_submit_due(v_wait.start_at, v_wait.created_at, v_wait.has_record, p_hold) THEN
        RETURN 'skipped';
    END IF;

    IF v_wait.released_at IS NULL AND p_limit IS NOT NULL AND p_limit <= (
        SELECT count(*) FROM public.unknown_submit_settlements s
         WHERE s.user_id = v_job.user_id AND s.ended_by = 'auto' AND s.settled_at > now() - interval '24 hours') THEN
        INSERT INTO public.unknown_submit_settlements(job_id, user_id, kind, staff_hold_at)
        VALUES (p_job_id, v_job.user_id, v_wait.kind, now())
        ON CONFLICT (job_id) DO UPDATE SET staff_hold_at = now(), next_try_at = NULL, updated_at = now();
        SELECT count(*) INTO v_held FROM private.unknown_submit_jobs w WHERE w.user_id = v_job.user_id AND w.staff_hold_at IS NOT NULL;
        INSERT INTO public.security_alerts(rule_id, dedup_key, severity, title, entity, tags, event_count, first_seen, last_seen)
        SELECT r.rule_id, format('%s|%s|%s', r.rule_id, v_job.user_id, to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD')),
               r.level, r.title, v_job.user_id::text, r.tags, v_held, now(), now()
          FROM public.security_rules r WHERE r.rule_id = 'SEC-009'
        ON CONFLICT (dedup_key) DO UPDATE SET event_count = EXCLUDED.event_count, last_seen = now(), updated_at = now(),
            status = CASE WHEN security_alerts.status IN ('resolved', 'false_positive') THEN 'open' ELSE security_alerts.status END,
            updated_by = CASE WHEN security_alerts.status IN ('resolved', 'false_positive') THEN 'settle_unknown_submits' ELSE security_alerts.updated_by END;
        IF NOT FOUND THEN RAISE EXCEPTION 'hold without an alert'; END IF;
        RETURN 'held';
    END IF;

    IF v_wait.kind = 'music' THEN
        v_res := public.reconcile_crun_dispatch_unknown(p_job_id, v_token, 'REJECTED');
        IF v_res->>'code' = 'UNKNOWN_TOO_YOUNG' THEN RETURN 'skipped'; END IF;
        IF v_res->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'refund refused'; END IF;
        UPDATE public.jobs SET error_code = 'provider_outcome_expired' WHERE id = p_job_id;
        PERFORM public.music_project_candidate(p_job_id); -- the song copies the job's code
    ELSE
        UPDATE public.jobs SET error_code = 'provider_outcome_expired' WHERE id = p_job_id;
        v_res := public.ledger_refund(p_job_id, v_job.user_id, v_job.credits, 'refund:submit_unknown_expired');
        IF v_res->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'refund refused'; END IF;
    END IF;
    -- ledger_refund also answers ok for an old refund entry, and then leaves the job open.
    IF NOT EXISTS (SELECT 1 FROM public.jobs WHERE id = p_job_id AND state = 'REFUNDED' AND error_code = 'provider_outcome_expired') THEN
        RAISE EXCEPTION 'job did not end as refunded';
    END IF;

    INSERT INTO public.unknown_submit_settlements(job_id, user_id, kind, settled_at, ended_by)
    VALUES (p_job_id, v_job.user_id, v_wait.kind, now(), 'auto')
    ON CONFLICT (job_id) DO UPDATE SET failures = 0, next_try_at = NULL, settled_at = now(), updated_at = now(),
        ended_by = CASE WHEN unknown_submit_settlements.released_at IS NULL THEN 'auto' ELSE 'staff' END;
    RETURN 'settled';
END $$;

-- Runs every 2 minutes as owner. No supplier access, never sends a job, never changes a spend reservation.
-- The short lock_timeout makes this function give way to sweep_stuck_jobs, not the other way round.
CREATE OR REPLACE FUNCTION public.settle_unknown_submits()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '500ms' AS $$
DECLARE
    v_policy  public.unknown_submit_policy%ROWTYPE;
    v_item    RECORD;
    v_result  TEXT;
    v_settled INTEGER := 0; v_held INTEGER := 0; v_failed INTEGER := 0; v_busy INTEGER := 0;
BEGIN
    IF NOT pg_catalog.pg_try_advisory_xact_lock(688, 1) THEN
        RETURN jsonb_build_object('ok', true, 'state', 'busy');
    END IF;
    INSERT INTO public.unknown_submit_heartbeat(beat_at) VALUES (now())
    ON CONFLICT (singleton) DO UPDATE SET beat_at = EXCLUDED.beat_at;
    SELECT * INTO v_policy FROM public.unknown_submit_policy;
    IF v_policy.enabled IS DISTINCT FROM true THEN
        RETURN jsonb_build_object('ok', true, 'state', 'off');
    END IF;

    FOR v_item IN
        SELECT w.job_id, w.user_id, w.kind FROM private.unknown_submit_jobs w
         WHERE w.kind IN ('generic', 'fal', 'music') AND w.staff_hold_at IS NULL AND w.failures < 5
           AND (w.next_try_at IS NULL OR w.next_try_at <= now())
           AND private.unknown_submit_due(w.start_at, w.created_at, w.has_record, v_policy.hold_minutes)
         ORDER BY w.start_at, w.job_id LIMIT v_policy.batch_limit
    LOOP
        BEGIN
            v_result := private.settle_one_unknown_submit(v_item.job_id, v_policy.hold_minutes, v_policy.daily_refund_limit);
        EXCEPTION
            WHEN lock_not_available OR deadlock_detected THEN v_result := 'busy'; -- the next run tries again
            WHEN OTHERS THEN
                v_result := 'failed';
                RAISE WARNING 'settle_unknown_submits: job % failed (%)', v_item.job_id, SQLSTATE;
        END;
        IF v_result = 'failed' THEN
            v_failed := v_failed + 1;
            BEGIN -- wait 2, 4, 8, 16 minutes, then stop after the fifth failure
                INSERT INTO public.unknown_submit_settlements AS s (job_id, user_id, kind, failures, next_try_at)
                VALUES (v_item.job_id, v_item.user_id, v_item.kind, 1, now() + interval '2 minutes')
                ON CONFLICT (job_id) DO UPDATE SET failures = least(s.failures + 1, 5), updated_at = now(),
                    next_try_at = CASE WHEN s.failures < 4 THEN now() + make_interval(mins => (2 ^ (s.failures + 1))::integer) END;
            EXCEPTION WHEN OTHERS THEN
                RAISE WARNING 'settle_unknown_submits: failure of job % not recorded (%)', v_item.job_id, SQLSTATE;
            END;
        END IF;
        v_settled := v_settled + (v_result = 'settled')::integer;
        v_held := v_held + (v_result = 'held')::integer;
        v_busy := v_busy + (v_result = 'busy')::integer;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'state', 'ran', 'settled', v_settled, 'held', v_held, 'failed', v_failed, 'busy', v_busy);
END $$;

-- ── staff release, cleanup and status ───────────────────────────────────
-- Refunds nothing itself: the next run does, through every check except the limit.
-- The same key and values again: the first answer, and no change, even when the job is held again by then.
CREATE OR REPLACE FUNCTION public.release_unknown_submit(p_job_id UUID, p_staff TEXT, p_reason TEXT, p_idempotency_key UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_old  public.unknown_submit_settlements%ROWTYPE; v_new public.unknown_submit_settlements%ROWTYPE;
    v_done private.unknown_submit_change_log%ROWTYPE;
BEGIN
    IF p_staff IS NULL OR p_staff !~ '^[A-Za-z][A-Za-z0-9 ._-]{0,39}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STAFF');
    END IF;
    IF p_reason IS NULL OR p_reason NOT IN ('not_found_at_supplier', 'supplier_confirmed_not_run', 'approved_exception') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_REASON');
    END IF;
    IF p_idempotency_key IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'INVALID_IDEMPOTENCY_KEY'); END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(688, 2); -- one release at a time, so a repeat sees the first one
    SELECT * INTO v_done FROM private.unknown_submit_change_log WHERE kind = 'release' AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
        IF (v_done.job_id, v_done.actor, v_done.reason) IS DISTINCT FROM (p_job_id, p_staff, p_reason) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT');
        END IF;
        RETURN jsonb_build_object('ok', true, 'job_id', v_done.job_id);
    END IF;
    PERFORM 1 FROM public.jobs WHERE id = p_job_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'JOB_NOT_FOUND'); END IF;
    SELECT * INTO v_old FROM public.unknown_submit_settlements WHERE job_id = p_job_id FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM private.unknown_submit_jobs w WHERE w.job_id = p_job_id
        AND w.kind IN ('generic', 'fal', 'music') AND (w.staff_hold_at IS NOT NULL OR w.failures >= 5)) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_WAITING_FOR_STAFF');
    END IF;
    UPDATE public.unknown_submit_settlements SET staff_hold_at = NULL, failures = 0, next_try_at = now(),
        released_at = now(), released_by = p_staff, release_reason = p_reason, updated_at = now()
     WHERE job_id = p_job_id RETURNING * INTO v_new;
    INSERT INTO private.unknown_submit_change_log(kind, actor, job_id, old_values, new_values, reason, idempotency_key)
    VALUES ('release', p_staff, p_job_id, to_jsonb(v_old), to_jsonb(v_new), p_reason, p_idempotency_key);
    RETURN jsonb_build_object('ok', true, 'job_id', p_job_id);
END $$;

-- Daily. Keeps the rows of open jobs and never touches the change log.
CREATE OR REPLACE FUNCTION public.prune_unknown_submit_settlements()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count INTEGER;
BEGIN
    WITH old AS MATERIALIZED ( -- read once: an IN list may be read again and pass the limit
        SELECT s.job_id FROM public.unknown_submit_settlements s JOIN public.jobs j ON j.id = s.job_id
         WHERE j.state <> 'DEBITED' AND s.updated_at < now() - interval '90 days'
         ORDER BY s.updated_at LIMIT 1000 FOR UPDATE OF s SKIP LOCKED)
    DELETE FROM public.unknown_submit_settlements d USING old WHERE d.job_id = old.job_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END $$;

-- Read by the staff alert with the public key, like spend_watch_status(): two fixed words, nothing else.
CREATE OR REPLACE FUNCTION public.unknown_jobs_status()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_on BOOLEAN; v_hold INTEGER; v RECORD; v_accounts INTEGER; v_status TEXT := 'critical'; v_reason TEXT;
BEGIN
    SELECT p.enabled, p.hold_minutes INTO v_on, v_hold FROM public.unknown_submit_policy p;
    v_on := coalesce(v_on, false); v_hold := coalesce(v_hold, 15);
    SELECT coalesce(bool_or(w.settled_kind AND w.failures >= 5), false) AS failed,
        coalesce(bool_or(w.settled_kind AND w.staff_hold_at IS NULL AND (w.released_at IS NULL OR w.released_at <= now() - interval '10 minutes')
            AND private.unknown_submit_late(w.start_at, w.created_at, w.has_record, 75)), false) AS overdue,
        coalesce(bool_or(NOT w.settled_kind AND private.unknown_submit_late(w.start_at, w.created_at, w.has_record,
            CASE WHEN w.kind = 'lip_sync' THEN 45 ELSE 30 END)), false) AS excluded,
        coalesce(bool_or(w.staff_hold_at IS NOT NULL), false) AS staff,
        coalesce(bool_or(w.settled_kind AND private.unknown_submit_due(w.start_at, w.created_at, w.has_record, v_hold)), false) AS due
      INTO v FROM (SELECT u.*, u.kind IN ('generic', 'fal', 'music') AS settled_kind FROM private.unknown_submit_jobs u) w;
    SELECT count(*) INTO v_accounts FROM (
        SELECT w.user_id FROM private.unknown_submit_jobs w WHERE w.start_at > now() - interval '1 hour'
        UNION
        SELECT s.user_id FROM public.unknown_submit_settlements s JOIN public.jobs j ON j.id = s.job_id
         WHERE s.settled_at > now() - interval '1 hour' AND j.created_at > now() - interval '1 hour') a;

    -- The first match wins.
    IF v_on AND NOT EXISTS (SELECT 1 FROM public.unknown_submit_heartbeat h WHERE h.beat_at > now() - interval '10 minutes') THEN v_reason := 'settle_stalled';
    ELSIF v.failed THEN v_reason := 'settle_failed';
    ELSIF v_on AND v.overdue THEN v_reason := 'overdue';
    ELSIF v.excluded THEN v_reason := 'excluded_waiting';
    ELSE
        v_status := 'warn';
        IF v.staff THEN v_reason := 'staff_review';
        ELSIF NOT v_on AND v.due THEN v_reason := 'settle_off';
        ELSIF v_accounts >= 3 THEN v_reason := 'supplier_unclear';
        ELSE v_status := 'ok'; v_reason := 'none';
        END IF;
    END IF;
    RETURN jsonb_build_object('status', v_status, 'reason', v_reason);
END $$;

REVOKE ALL ON FUNCTION private.unknown_submit_due(TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN, INTEGER),
    private.unknown_submit_late(TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN, INTEGER),
    private.settle_one_unknown_submit(UUID, INTEGER, INTEGER), public.settle_unknown_submits(),
    public.release_unknown_submit(UUID, TEXT, TEXT, UUID), public.prune_unknown_submit_settlements(),
    public.unknown_jobs_status() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unknown_jobs_status() TO anon, service_role;

-- ── two existing functions, one change each ─────────────────────────────
-- 0007 plus: a save that arrives late clears the unknown mark. Any other code stays.
CREATE OR REPLACE FUNCTION public.job_submitted(
    p_job_id UUID,
    p_provider TEXT,
    p_provider_job_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_state TEXT;
BEGIN
    UPDATE public.jobs
    SET state = 'SUBMITTED',
        provider = p_provider,
        provider_job_id = p_provider_job_id,
        error_code = CASE WHEN error_code = 'provider_outcome_unknown' THEN NULL ELSE error_code END,
        updated_at = now()
    WHERE id = p_job_id AND state = 'DEBITED'
    RETURNING state::text INTO v_state;

    IF v_state IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'BAD_STATE_FOR_SUBMIT');
    END IF;
    RETURN jsonb_build_object('ok', true, 'state', v_state);
END $$;
REVOKE ALL ON FUNCTION public.job_submitted(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_submitted(UUID, TEXT, TEXT) TO service_role;

-- 0643 plus: an unanswered fal send no longer blocks the delete of a job that 0688 refunded.
CREATE OR REPLACE FUNCTION public.delete_user_job(p_auth_id TEXT,p_job_id UUID)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user public.users%ROWTYPE; v_job public.jobs%ROWTYPE; v_rate JSONB; scrub RECORD;
BEGIN
 SELECT * INTO v_user FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 v_rate:=public.consume_job_read_request(v_user.id);
 IF v_rate->>'ok' IS DISTINCT FROM 'true' THEN RETURN v_rate; END IF;
 -- Manual editor callers already hold their job lock. Those jobs have no music membership:
 -- do not introduce an owner fence on that path. Submission/deletion share owner -> job ordering.
 IF EXISTS(SELECT 1 FROM private.music_video_job_requests(p_job_id)) THEN
  PERFORM pg_advisory_xact_lock(261,hashtext(v_user.id::text));
 END IF;
 SELECT * INTO v_job FROM public.jobs WHERE id=p_job_id AND user_id=v_user.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF v_job.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
 IF v_job.inputs->>'kind' IN ('chat','editor_ai_edit','speech_analysis') THEN
  RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF v_user.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 IF private.music_video_job_live(v_job.id) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_MUSIC_VIDEO'); END IF;
 IF v_job.state NOT IN ('STORED','FAILED','REFUNDED')
    OR EXISTS(SELECT 1 FROM public.fal_dispatch d WHERE d.job_id=v_job.id
      AND d.state NOT IN ('CLOSED','ACCEPTED','REJECTED')
      AND NOT (d.state='UNKNOWN' AND v_job.state='REFUNDED' AND v_job.error_code='provider_outcome_expired'))
    OR EXISTS(SELECT 1 FROM public.crun_dispatch d WHERE d.job_id=v_job.id
      AND d.state NOT IN ('CLOSED','REJECTED')) THEN
  RETURN jsonb_build_object('ok',false,'code','IN_PROGRESS');
 END IF;
 IF EXISTS(SELECT 1 FROM public.evidence_holds h WHERE h.job_id=v_job.id AND h.released_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=v_job.id AND a.held_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.content_reports r WHERE r.subject_kind='job' AND r.subject_id=v_job.id AND r.status='open') THEN
  RETURN jsonb_build_object('ok',false,'code','ON_HOLD');
 END IF;
 IF EXISTS(SELECT 1 FROM public.social_post_media m JOIN public.social_posts p ON p.id=m.post_id
    WHERE m.source_job_id=v_job.id AND p.status IN ('draft','scheduled','published')) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_POST'); END IF;
 IF EXISTS(SELECT 1 FROM public.cinema_uploads u WHERE u.source_job_id=v_job.id) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_CINEMA'); END IF;
 IF EXISTS(SELECT 1 FROM public.film_library_masters m WHERE m.source_job_id=v_job.id) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_LIBRARY'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_song_versions v WHERE v.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.music_generation_candidates c WHERE c.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.music_stem_requests r WHERE r.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.music_target_stem_requests r WHERE r.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.music_track_add_requests r WHERE r.track_job_id=v_job.id OR r.upload_job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.assets a JOIN public.music_song_versions v ON v.audio_asset_id=a.id WHERE a.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.assets a JOIN public.music_target_stem_assets t
      ON a.id IN (t.target_asset_id,t.residual_asset_id) WHERE a.job_id=v_job.id) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_MUSIC');
 END IF;
 PERFORM 1 FROM public.assets WHERE job_id=v_job.id ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.evidence_holds h WHERE h.job_id=v_job.id AND h.released_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=v_job.id AND a.held_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.content_reports r WHERE r.subject_kind='job' AND r.subject_id=v_job.id AND r.status='open') THEN
  RETURN jsonb_build_object('ok',false,'code','ON_HOLD');
 END IF;
 WITH gone AS (DELETE FROM public.assets WHERE job_id=v_job.id AND held_at IS NULL RETURNING r2_key)
 INSERT INTO public.asset_reap_queue(r2_key) SELECT r2_key FROM gone ON CONFLICT(r2_key) DO NOTHING;
 INSERT INTO public.asset_reap_queue(r2_key)
  SELECT output_r2_key FROM public.job_steps WHERE job_id=v_job.id AND output_r2_key IS NOT NULL
  ON CONFLICT(r2_key) DO NOTHING;
 UPDATE public.job_steps SET output_r2_key=NULL,output_text=NULL WHERE job_id=v_job.id;
 UPDATE public.fal_dispatch SET payload='{}'::jsonb WHERE job_id=v_job.id;
 UPDATE public.crun_dispatch SET payload='{}'::jsonb WHERE job_id=v_job.id;
 UPDATE public.jobs SET inputs='{}'::jsonb,deleted_at=now(),updated_at=now() WHERE id=v_job.id;
 UPDATE public.music_video_dispatch SET payload='{}'::jsonb WHERE job_id=v_job.id;
 -- Follow every quote branch, including unused quotes. Scrub only copies of the deleted text.
 FOR scrub IN WITH RECURSIVE copies(id,ordinal,prompt,depth) AS (
  SELECT q.id,s.ordinal,q.shot_prompts->>(s.ordinal-1),0 FROM public.music_video_shots s
  JOIN public.music_video_requests r ON r.id=s.request_id JOIN public.music_video_quotes q ON q.id=r.quote_id WHERE s.job_id=v_job.id
  UNION ALL SELECT q.id,c.ordinal,c.prompt,c.depth+1 FROM copies c
  JOIN public.music_video_requests r ON r.quote_id=c.id JOIN public.music_video_quotes q ON q.redo_of_request_id=r.id
 ) SELECT c.* FROM copies c JOIN public.music_video_quotes q ON q.id=c.id
 WHERE q.shot_prompts->>(c.ordinal-1)=c.prompt ORDER BY c.depth DESC,c.id LOOP
  UPDATE public.music_video_quotes SET look='',shot_prompts=jsonb_set(shot_prompts,ARRAY[(scrub.ordinal-1)::text],'""'::jsonb) WHERE id=scrub.id;
  UPDATE public.music_video_dispatch SET payload='{}'::jsonb WHERE job_id IN
   (SELECT s.job_id FROM public.music_video_requests r JOIN public.music_video_shots s ON s.request_id=r.id
    WHERE r.quote_id=scrub.id AND s.ordinal=scrub.ordinal);
 END LOOP;
 RETURN jsonb_build_object('ok',true,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.delete_user_job(TEXT,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_job(TEXT,UUID) TO service_role;

-- ── schedules ───────────────────────────────────────────────────────────
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
    PERFORM cron.unschedule(jobname) FROM cron.job
      WHERE jobname IN ('veyrnox-settle-unknown-submits', 'veyrnox-prune-unknown-settlements');
    PERFORM cron.schedule('veyrnox-settle-unknown-submits', '*/2 * * * *', $cmd$SELECT public.settle_unknown_submits();$cmd$);
    PERFORM cron.schedule('veyrnox-prune-unknown-settlements', '41 3 * * *', $cmd$SELECT public.prune_unknown_submit_settlements();$cmd$);
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
