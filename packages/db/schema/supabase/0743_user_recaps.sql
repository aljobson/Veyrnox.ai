-- ADR-0407: a person's recap of one finished month or year. Three cards, worked out once from their own creations and
-- saved. Read only over jobs: no ledger, balance or job row is written here.
--
-- Reached only through build_user_recap, which the Worker calls with the service role. Idempotent: IF NOT EXISTS,
-- OR REPLACE, DROP TRIGGER IF EXISTS, REVOKE/GRANT re-run; the two renames are guarded.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.user_recaps (
    user_id      UUID        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    period_start DATE        NOT NULL,
    period_end   DATE        NOT NULL,
    figures      JSONB       NOT NULL,
    built_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(), -- first saved; a rebuild keeps it
    PRIMARY KEY (user_id, period_start, period_end),
    CHECK (period_end > period_start)
);
ALTER TABLE public.user_recaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_recaps FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_recaps FROM PUBLIC, anon, authenticated, service_role;

-- The figures for one person from p_start up to, not including, p_end, in their own time zone. NULL means too little to
-- tell: fewer than 5 creations, or all of them on one day. What counts as a creation is read_your_wins (0658) exactly;
-- scripts/test-user-recap.mjs compares the two.
CREATE OR REPLACE FUNCTION private.user_recap_figures(p_user_id UUID, p_start DATE, p_end DATE, p_time_zone TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH made AS MATERIALIZED (
        SELECT j.created_at AT TIME ZONE p_time_zone AS at,
            CASE WHEN m.modality LIKE '%-image' THEN 'image' WHEN m.modality LIKE '%-video' THEN 'video'
                 WHEN m.modality IN ('audio','text-to-speech','text-to-audio','audio-to-audio') THEN 'audio' ELSE 'other' END AS kind
          FROM public.jobs j LEFT JOIN public.model_catalog m ON m.id = j.model_id
         WHERE j.user_id = p_user_id AND j.deleted_at IS NULL AND j.state = 'STORED'
           AND j.created_at >= p_start::timestamp AT TIME ZONE p_time_zone
           AND j.created_at < p_end::timestamp AT TIME ZONE p_time_zone
           AND j.inputs->>'kind' IS DISTINCT FROM 'chat' AND j.inputs->>'kind' IS DISTINCT FROM 'editor_ai_edit'
           AND j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis'
           AND NOT EXISTS (SELECT 1 FROM public.music_video_requests r WHERE r.join_job_id = j.id AND r.lip_sync_job_id IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM public.music_video_shots s WHERE s.job_id = j.id)
    ), totals AS (
        SELECT count(*)::integer AS total, count(DISTINCT at::date)::integer AS days,
            count(*) FILTER (WHERE extract(hour FROM at) >= 22 OR extract(hour FROM at) < 5) AS night,
            count(*) FILTER (WHERE extract(hour FROM at) >= 5 AND extract(hour FROM at) < 9) AS morning,
            count(*) FILTER (WHERE extract(isodow FROM at) >= 6) AS weekend,
            count(DISTINCT kind) FILTER (WHERE kind <> 'other') AS kinds
          FROM made
    ), ranked AS (
        SELECT kind, count(*)::integer AS n, rank() OVER (ORDER BY count(*) DESC) AS place FROM made GROUP BY kind
    ), top AS (
        SELECT min(kind) AS kind, max(n) AS n, count(*) AS tied, bool_or(kind = 'other') AS unnamed FROM ranked WHERE place = 1
    ), by_day AS (
        SELECT at::date AS d, count(*)::integer AS n FROM made GROUP BY 1
    ), best_day AS (
        SELECT d, n FROM by_day ORDER BY n DESC, d LIMIT 1
    ), best_run AS (
        SELECT count(*)::integer AS n FROM (SELECT d - (row_number() OVER (ORDER BY d))::integer AS run FROM by_day) x
         GROUP BY run ORDER BY n DESC LIMIT 1
    )
    SELECT CASE WHEN t.total >= 5 AND t.days >= 2 THEN pg_catalog.jsonb_build_object(
        'total', t.total,
        -- A tie is said as a tie. A period led by work with no plain name has no favourite.
        'favourite', CASE WHEN top.unnamed THEN NULL WHEN top.tied > 1 THEN pg_catalog.jsonb_build_object('kind', 'tie')
                          ELSE pg_catalog.jsonb_build_object('kind', top.kind, 'count', top.n) END,
        -- Only a result worth showing; otherwise there is no card.
        'best', CASE WHEN r.n >= 7 THEN pg_catalog.jsonb_build_object('kind', 'run', 'count', r.n)
                     WHEN b.n >= 3 THEN pg_catalog.jsonb_build_object('kind', 'day', 'count', b.n, 'date', b.d)
                     WHEN r.n >= 3 THEN pg_catalog.jsonb_build_object('kind', 'run', 'count', r.n) END,
        -- First match wins, so everybody has exactly one type. The last one holds for anyone with one or two kinds.
        'type', CASE WHEN t.night >= t.total * 0.3 THEN 'night_owl'
                     WHEN t.morning >= t.total * 0.3 THEN 'early_bird'
                     WHEN t.weekend >= t.total * 0.5 THEN 'weekender'
                     WHEN t.days >= GREATEST(8, (p_end - p_start) / 15) THEN 'regular'
                     WHEN t.kinds >= 3 THEN 'all_rounder'
                     ELSE 'specialist' END) END
      FROM totals t, top, best_day b, best_run r
$$;
REVOKE ALL ON FUNCTION private.user_recap_figures(UUID, DATE, DATE, TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- Returns the saved recap, or works it out once and saves it. It is worked out again only when something in that period
-- was deleted or finished after it was saved, so the count always matches the Library.
CREATE OR REPLACE FUNCTION public.build_user_recap(p_auth_id TEXT, p_start DATE, p_end DATE, p_time_zone TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user_id UUID;
    v_saved   public.user_recaps%ROWTYPE;
    v_figures JSONB;
    v_today   DATE;
BEGIN
    IF p_time_zone IS NULL OR length(p_time_zone) > 64 OR p_time_zone !~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+){0,2}$' THEN
        RETURN pg_catalog.jsonb_build_object('ok', false, 'code', 'INVALID_TIME_ZONE');
    END IF;
    BEGIN
        v_today := (pg_catalog.now() AT TIME ZONE p_time_zone)::date;
    EXCEPTION WHEN invalid_parameter_value THEN
        RETURN pg_catalog.jsonb_build_object('ok', false, 'code', 'INVALID_TIME_ZONE');
    END;
    -- A period still running would be saved with days missing.
    IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start OR p_end - p_start > 366 OR p_end > v_today THEN
        RETURN pg_catalog.jsonb_build_object('ok', false, 'code', 'INVALID_PERIOD');
    END IF;
    -- FOR SHARE waits for an account deletion in progress, so no recap is saved after its rows are removed.
    SELECT id INTO v_user_id FROM public.users WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE'); END IF;

    SELECT * INTO v_saved FROM public.user_recaps WHERE user_id = v_user_id AND period_start = p_start AND period_end = p_end;
    IF FOUND AND NOT EXISTS (
        SELECT 1 FROM public.jobs j WHERE j.user_id = v_user_id
           -- Two days either side covers every time zone the recap could have been built in.
           AND j.created_at >= p_start - 2 AND j.created_at < p_end + 2
           -- Both times are when a transaction began. The slack catches a delete that was still open while this was built.
           AND GREATEST(j.updated_at, j.deleted_at) > v_saved.built_at - interval '5 minutes'
    ) THEN
        RETURN pg_catalog.jsonb_build_object('ok', true, 'status', 'ready', 'figures', v_saved.figures);
    END IF;

    v_figures := private.user_recap_figures(v_user_id, p_start, p_end, p_time_zone);
    IF v_figures IS NULL THEN
        DELETE FROM public.user_recaps WHERE user_id = v_user_id AND period_start = p_start AND period_end = p_end;
        RETURN pg_catalog.jsonb_build_object('ok', true, 'status', 'not_enough');
    END IF;
    INSERT INTO public.user_recaps (user_id, period_start, period_end, figures) VALUES (v_user_id, p_start, p_end, v_figures)
    ON CONFLICT (user_id, period_start, period_end) DO UPDATE SET figures = EXCLUDED.figures, built_at = EXCLUDED.built_at;
    RETURN pg_catalog.jsonb_build_object('ok', true, 'status', 'ready', 'figures', v_figures);
END $$;
REVOKE ALL ON FUNCTION public.build_user_recap(TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.build_user_recap(TEXT, DATE, DATE, TEXT) TO service_role;

-- Account deletion (ADR-0111): the rows go in the same transaction.
CREATE OR REPLACE FUNCTION private.user_recaps_forget_erased_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
        DELETE FROM public.user_recaps WHERE user_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.user_recaps_forget_erased_user() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS users_recaps_forget_erased ON public.users;
CREATE TRIGGER users_recaps_forget_erased AFTER UPDATE OF deleted_at ON public.users
    FOR EACH ROW EXECUTE FUNCTION private.user_recaps_forget_erased_user();

-- Privacy export (ADR-0250): the profile row gains `recaps`.
DO $$
BEGIN
    IF to_regprocedure('private.read_privacy_export_page_pre_0743(text,text,uuid,text,uuid,text,text,integer)') IS NULL THEN
        ALTER FUNCTION public.read_privacy_export_page(text,text,uuid,text,uuid,text,text,integer) SET SCHEMA private;
        ALTER FUNCTION private.read_privacy_export_page(text,text,uuid,text,uuid,text,text,integer)
            RENAME TO read_privacy_export_page_pre_0743;
    END IF;
END $$;
REVOKE ALL ON FUNCTION private.read_privacy_export_page_pre_0743(text,text,uuid,text,uuid,text,text,integer)
    FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.read_privacy_export_page(
    p_auth_id text, p_aal text, p_export_id uuid, p_section text,
    p_thread_id uuid, p_after text, p_key text, p_page_size integer DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    result jsonb;
    recaps jsonb;
BEGIN
    -- The earlier function stays the one authority on ownership, expiry, restrictions and MFA.
    result := private.read_privacy_export_page_pre_0743(p_auth_id, p_aal, p_export_id, p_section, p_thread_id, p_after, p_key, p_page_size);
    IF p_section = 'profile' AND result->>'ok' = 'true' THEN
        SELECT jsonb_agg(jsonb_build_object('period_start', s.period_start, 'period_end', s.period_end, 'figures', s.figures,
                   'built_at', s.built_at) ORDER BY s.period_start, s.period_end) INTO recaps
          FROM public.user_recaps s
          JOIN public.users u ON u.id = s.user_id AND u.auth_id = p_auth_id AND u.deleted_at IS NULL
          JOIN public.privacy_export_requests r ON r.id = p_export_id AND r.user_id = u.id
         WHERE s.created_at <= r.as_of;
        result := jsonb_set(result, '{rows,0,recaps}', COALESCE(recaps, '[]'::jsonb), true);
    END IF;
    RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.read_privacy_export_page(text,text,uuid,text,uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_privacy_export_page(text,text,uuid,text,uuid,text,text,integer) TO service_role;

-- Admin telemetry may count the page and the route by name. Same guard as 0741: an unexpected head stops the migration.
DO $$
DECLARE
    v_cur oid := to_regprocedure('public.telemetry_path_allowed(text)');
    v_pre oid := to_regprocedure('public.telemetry_path_allowed_pre_0743(text)');
    v_0741_sha256 CONSTANT text := '734d61f01fedc0b0fa0d08126f82ce06683eb96a7b1e4fba421249b8e7560b6c';
BEGIN
    -- Only accept the 0741 head (first run) or an already-rebuilt 0743 head (replay).
    IF v_cur IS NULL OR to_regprocedure('public.telemetry_path_allowed_pre_0741(text)') IS NULL THEN
        RAISE EXCEPTION 'Broken telemetry allowlist chain';
    END IF;

    IF v_pre IS NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
             WHERE p.oid = v_cur
               AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') = v_0741_sha256
               AND p.proowner = current_user::regrole
               AND l.lanname = 'sql' AND p.prokind = 'f'
               AND p.prorettype = 'boolean'::regtype AND NOT p.proretset
               AND p.provolatile = 'i' AND NOT p.prosecdef AND NOT p.proisstrict
               AND NOT p.proleakproof AND p.proparallel = 'u'
               AND p.proargnames = ARRAY['p_path'] AND p.pronargdefaults = 0
               AND p.proconfig = ARRAY['search_path=""']
               AND p.proacl IS NOT NULL
               AND NOT EXISTS (
                   SELECT 1 FROM aclexplode(p.proacl)
                    WHERE grantee <> p.proowner OR privilege_type <> 'EXECUTE' OR is_grantable
               )
        ) THEN
            RAISE EXCEPTION 'Telemetry allowlist drift or later wrapper at %', v_cur::regprocedure;
        END IF;

        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0743;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT p_path IN ('/api/v1/recap', '/app/account/recap')
        OR public.telemetry_path_allowed_pre_0743(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
