-- Auto Short scenes from Crun (ADR-0029, amendment 2026-12-23).
-- job_steps.provider gains 'crun'. Every kind already allowed is kept, whichever
-- migrations this database has. No row, price or grant changes. Replay is a no-op.
-- The autoShortCrun switch stays off until this is applied.
DO $$
DECLARE
    def   TEXT;
    kinds TEXT[];
BEGIN
    SELECT pg_get_constraintdef(c.oid) INTO def
    FROM pg_constraint c
    WHERE c.conrelid = 'public.job_steps'::regclass AND c.conname = 'job_steps_provider_check';
    IF def IS NULL THEN
        RAISE EXCEPTION 'job_steps_provider_check is missing; 0091 must be applied first';
    END IF;
    IF def NOT LIKE '%''crun''%' THEN
        SELECT array_agg(DISTINCT m[1]) INTO kinds
        FROM regexp_matches(def, '''([a-z_-]+)''::text', 'g') AS m;
        IF kinds IS NULL OR NOT kinds @> ARRAY['fal', 'kie', 'openrouter'] THEN
            RAISE EXCEPTION 'job_steps_provider_check has an unexpected shape: %', def;
        END IF;
        kinds := array_append(kinds, 'crun');
        ALTER TABLE public.job_steps DROP CONSTRAINT job_steps_provider_check;
        EXECUTE format(
            'ALTER TABLE public.job_steps ADD CONSTRAINT job_steps_provider_check CHECK (provider IN (%s))',
            (SELECT string_agg(quote_literal(k), ', ' ORDER BY k) FROM unnest(kinds) AS k)
        );
    END IF;
END
$$;
