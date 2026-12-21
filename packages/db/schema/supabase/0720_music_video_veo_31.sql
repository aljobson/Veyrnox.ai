-- 0720 — Veo 3.1 (veo-3.1-kie) becomes an AI Music Video shot model.
--
-- Owner decision, 21 Dec 2026: every Create model must be choosable, so Veo 3.1 joins the music video models next to
-- Veo 3.1 Lite and Fast (app/veyrnox/_lib/music/video/model.mjs). 0716 lists the sold shot models in one table
-- function, private.mv716_models(); the quote, its terms check, the dispatch endpoint check, the payload and the price
-- all read it. This adds one row for Veo 3.1 with the same terms as Lite and Fast: Crun, google/veo3-1-t2v, 8 s at
-- 720p, a 3500-character shot prompt, lip-sync finishing, priced per generation from the live catalog row (338).
-- packages/adapters/crun.js already builds google/veo3-1-t2v (8 s, 720p, 16:9 and 9:16) and lib/musicVideoDispatch.js
-- accepts the endpoint, so the frozen payload (duration, resolution, aspect_ratio, prompt) is the same shape as Fast.
--
-- Only the table function changes; every other 0716 function, trigger, check and grant is untouched. Adding a row only
-- widens the CHECK constraints that read it, so existing quotes, requests and dispatch rows stay valid.
-- The price is the catalog's (mv716_price): if Veo 3.1's first route is not Crun at google/veo3-1-t2v the quote is
-- refused, as for the other Crun shot models. Nothing is activated here: choosing a model still needs the
-- musicVideoModels runtime switch.
--
-- Idempotent: the guard accepts the 0716 table or this one and the replacement is the same definition.
-- Rollback: a forward migration that redefines private.mv716_models() without the veo-3.1-kie row (only once no open
-- quote or queued shot uses it).

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = '';
SELECT pg_catalog.pg_advisory_xact_lock(716, 716);

DO $guard$
DECLARE listed text[];
BEGIN
    IF to_regprocedure('private.mv716_models()') IS NULL THEN
        RAISE EXCEPTION '0720 needs 0716 (private.mv716_models) applied first';
    END IF;
    SELECT array_agg(m.model || '|' || m.supplier || '|' || m.endpoint || '|' || m.seconds || '|' || m.clip || '|'
                     || m.cap || '|' || m.mode || '|' || m.basis ORDER BY m.model COLLATE "C")
      INTO listed FROM private.mv716_models() m;
    IF listed IS DISTINCT FROM ARRAY[
        'hailuo-02-kie|kie|market:hailuo/02-text-to-video-standard|6|768p|1500|assembly|per_second',
        'kling-2.6-pro-kie|crun|crun:kling/v2-6|5|1080p|2500|assembly|per_second',
        'magi-2|crun|crun:sandai/magi-2-t2v|5|1080p|15000|assembly|per_generation',
        'seedance-2.0-fast|crun|crun:bytedance/seedance2-0-fast-t2v|5|720p|30000|assembly|per_generation',
        'veo-3.1-fast-kie|crun|crun:google/veo3-1-fast-t2v|8|720p|3500|lip_sync|per_generation',
        'veo-3.1-lite-kie|crun|crun:google/veo3-1-lite-t2v|8|720p|3500|lip_sync|per_generation',
        'wan-2.5-kie|kie|market:wan/2-5-text-to-video|5|720p|800|assembly|per_second']
       AND listed IS DISTINCT FROM ARRAY[
        'hailuo-02-kie|kie|market:hailuo/02-text-to-video-standard|6|768p|1500|assembly|per_second',
        'kling-2.6-pro-kie|crun|crun:kling/v2-6|5|1080p|2500|assembly|per_second',
        'magi-2|crun|crun:sandai/magi-2-t2v|5|1080p|15000|assembly|per_generation',
        'seedance-2.0-fast|crun|crun:bytedance/seedance2-0-fast-t2v|5|720p|30000|assembly|per_generation',
        'veo-3.1-fast-kie|crun|crun:google/veo3-1-fast-t2v|8|720p|3500|lip_sync|per_generation',
        'veo-3.1-kie|crun|crun:google/veo3-1-t2v|8|720p|3500|lip_sync|per_generation',
        'veo-3.1-lite-kie|crun|crun:google/veo3-1-lite-t2v|8|720p|3500|lip_sync|per_generation',
        'wan-2.5-kie|kie|market:wan/2-5-text-to-video|5|720p|800|assembly|per_second'] THEN
        RAISE EXCEPTION '0720 music video model table drift: %', listed;
    END IF;
END $guard$;

CREATE OR REPLACE FUNCTION private.mv716_models()
RETURNS TABLE(model text,supplier text,endpoint text,seconds integer,clip text,cap integer,mode text,basis text) LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
 VALUES
 ('veo-3.1-lite-kie','crun','crun:google/veo3-1-lite-t2v',8,'720p',3500,'lip_sync','per_generation'),
 ('veo-3.1-fast-kie','crun','crun:google/veo3-1-fast-t2v',8,'720p',3500,'lip_sync','per_generation'),
 ('kling-2.6-pro-kie','crun','crun:kling/v2-6',5,'1080p',2500,'assembly','per_second'),
 ('seedance-2.0-fast','crun','crun:bytedance/seedance2-0-fast-t2v',5,'720p',30000,'assembly','per_generation'),
 ('magi-2','crun','crun:sandai/magi-2-t2v',5,'1080p',15000,'assembly','per_generation'),
 ('hailuo-02-kie','kie','market:hailuo/02-text-to-video-standard',6,'768p',1500,'assembly','per_second'),
 ('wan-2.5-kie','kie','market:wan/2-5-text-to-video',5,'720p',800,'assembly','per_second'),
 ('veo-3.1-kie','crun','crun:google/veo3-1-t2v',8,'720p',3500,'lip_sync','per_generation')
$fn$;
REVOKE ALL ON FUNCTION private.mv716_models() FROM PUBLIC,anon,authenticated,service_role;

DO $verify$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM private.mv716_models()
                    WHERE (model, supplier, endpoint, seconds, clip, cap, mode, basis)
                        = ('veo-3.1-kie', 'crun', 'crun:google/veo3-1-t2v', 8, '720p', 3500, 'lip_sync', 'per_generation'))
       OR (SELECT count(*) FROM private.mv716_models()) <> 8 THEN
        RAISE EXCEPTION '0720 did not add Veo 3.1 to the music video models';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure('private.mv716_models()')
               AND (NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
                    OR pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                    OR pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE'))) THEN
        RAISE EXCEPTION '0720 music video model table privilege drift';
    END IF;
END $verify$;

NOTIFY pgrst, 'reload schema';
COMMIT;
