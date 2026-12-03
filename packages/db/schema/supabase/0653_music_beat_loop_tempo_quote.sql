-- 0653: let the beat editor's AI parts quote again.
--
-- 0591 (Crun Suno, ADR-0376) made the 11-argument public.music_create_quote accept a tempo,
-- key or time signature only for 'ace-step-1.5'. The beat editor prices an AI part with model
-- 'ace-step-loop' and always sends its tempo and time signature (0549, ADR-0347), so every
-- such quote answered INVALID_INPUTS, the route returned 400 invalid_inputs, and the phone
-- and web beat editors showed a generic error before any Credit moved.
--
-- The only change from 0591 is that second guard: it now allows 'ace-step-1.5' and
-- 'ace-step-loop'. A Crun-contract model still refuses the three fields (first guard), the
-- value checks are unchanged, and the inner 8-argument call still decides whether the model
-- is active, priced and allowed for the account. No catalog or ledger write. Idempotent.

BEGIN;

CREATE OR REPLACE FUNCTION public.music_create_quote(
 p_auth_id TEXT,p_prompt TEXT,p_title TEXT,p_model_id TEXT,p_variety INTEGER,
 p_style_influence INTEGER,p_exclude_styles TEXT,p_duration_seconds INTEGER,
 p_bpm INTEGER,p_key_scale TEXT,p_time_signature TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result JSONB; spec UUID;
BEGIN
 IF (p_bpm IS NOT NULL OR p_key_scale IS NOT NULL OR p_time_signature IS NOT NULL)
   AND private.music_active_provider_contract(p_model_id)='crun-suno-v1' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 IF (p_bpm IS NOT NULL OR p_key_scale IS NOT NULL OR p_time_signature IS NOT NULL)
   AND p_model_id IS DISTINCT FROM 'ace-step-1.5' AND p_model_id IS DISTINCT FROM 'ace-step-loop' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 IF (p_bpm IS NOT NULL AND p_bpm NOT BETWEEN 40 AND 220)
  OR (p_key_scale IS NOT NULL AND p_key_scale!~'^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B) (Major|Minor)$')
  OR (p_time_signature IS NOT NULL AND p_time_signature NOT IN ('2','3','4','6')) THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 result:=public.music_create_quote(p_auth_id,p_prompt,p_title,p_model_id,p_variety,p_style_influence,
  p_exclude_styles,p_duration_seconds);
 IF result->>'ok' IS DISTINCT FROM 'true' OR (p_bpm IS NULL AND p_key_scale IS NULL AND p_time_signature IS NULL) THEN
  RETURN result; END IF;
 SELECT q.prompt_spec_id INTO spec FROM public.music_generation_quotes q JOIN public.users u ON u.id=q.user_id
  WHERE q.id=(result->>'quote_id')::UUID AND u.auth_id=p_auth_id;
 IF spec IS NULL THEN RAISE EXCEPTION 'music quote prompt snapshot missing'; END IF;
 UPDATE public.music_prompt_specs SET bpm=p_bpm,key_scale=p_key_scale,time_signature=p_time_signature WHERE id=spec;
 RETURN result||jsonb_build_object('bpm',p_bpm,'key_scale',p_key_scale,'time_signature',p_time_signature);
END $$;
REVOKE ALL ON FUNCTION public.music_create_quote(TEXT,TEXT,TEXT,TEXT,INTEGER,INTEGER,TEXT,INTEGER,INTEGER,TEXT,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_create_quote(TEXT,TEXT,TEXT,TEXT,INTEGER,INTEGER,TEXT,INTEGER,INTEGER,TEXT,TEXT) TO service_role;

COMMIT;
