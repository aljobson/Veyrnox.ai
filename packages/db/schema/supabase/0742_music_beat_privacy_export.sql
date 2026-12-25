-- ADR-0345 amendment 1: saved beats join the privacy export, the prerequisite for MUSIC_RUNTIME_FLAGS.beatCloud.
-- Read only: no ledger, balance or beat row is written. Object keys and request keys are never projected.
BEGIN;
CREATE OR REPLACE FUNCTION private.music_beat_export_page(
 p_section text,p_auth_id text,p_aal text,p_export_id uuid,p_after text,p_key text,p_page_size integer
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE guard jsonb; actor uuid; cutoff timestamptz; after_at timestamptz; after_id uuid; items jsonb; boundary jsonb;
 -- A document is at most 256 KiB, so eight rows keep a page near 2 MiB.
 n integer := least(coalesce(p_page_size,8),8);
BEGIN
 IF (p_after IS NULL)<>(p_key IS NULL) OR p_page_size NOT BETWEEN 1 AND 200 THEN
 RETURN pg_catalog.jsonb_build_object('ok',false,'error','invalid_section'); END IF;
 BEGIN after_at := p_after::timestamptz; after_id := p_key::uuid;
 EXCEPTION WHEN data_exception THEN RETURN pg_catalog.jsonb_build_object('ok',false,'error','invalid_section'); END;
 -- The generic reader stays the one authority on ownership, expiry, restrictions and MFA.
 guard := public.read_privacy_export_page(p_auth_id,p_aal,p_export_id,'profile',NULL,NULL,NULL,1);
 IF (guard->>'ok') IS DISTINCT FROM 'true' THEN RETURN guard; END IF;
 SELECT u.auth_id::uuid,r.as_of INTO actor,cutoff FROM public.users u JOIN public.privacy_export_requests r ON r.user_id=u.id
 WHERE u.auth_id=p_auth_id AND u.deleted_at IS NULL AND r.id=p_export_id;
 IF actor IS NULL THEN RETURN pg_catalog.jsonb_build_object('ok',false,'error','export_not_found'); END IF;
 IF p_section='music_beats' THEN
 WITH page AS (
 SELECT pg_catalog.jsonb_build_object('id',b.id,'beat_id',b.beat_id,'title',b.title,'doc_version',b.doc_version,'revision',b.revision,
 'doc_json',b.doc_json,'created_at',b.created_at,'updated_at',b.updated_at,
 'takes',(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',t.id,'take_ref',t.take_ref,'byte_size',t.byte_size,
 'duration_sec',t.duration_sec,'status',t.status,'created_at',t.created_at,'ready_at',t.ready_at) ORDER BY t.created_at,t.id),'[]'::jsonb)
 FROM public.music_beat_project_takes t WHERE t.project_id=b.id AND t.created_at<=cutoff)) AS data,b.created_at AS ord,b.id AS tie
 FROM public.music_beat_projects b WHERE b.user_id=actor AND b.created_at<=cutoff
 AND (after_at IS NULL OR (b.created_at,b.id)>(after_at,after_id)) ORDER BY b.created_at,b.id LIMIT n
 ) SELECT coalesce(pg_catalog.jsonb_agg(data ORDER BY ord,tie),'[]'::jsonb),
 (SELECT pg_catalog.jsonb_build_object('after',ord,'key',tie) FROM page ORDER BY ord DESC,tie DESC LIMIT 1) INTO items,boundary FROM page;
 ELSIF p_section='music_beat_versions' THEN
 -- Choose the page by key first, so only its own documents are read and not all of the account's (up to 1,000).
 WITH chosen AS MATERIALIZED (
 SELECT v.id FROM public.music_beat_project_versions v WHERE v.user_id=actor AND v.saved_at<=cutoff
 AND (after_at IS NULL OR (v.saved_at,v.id)>(after_at,after_id)) ORDER BY v.saved_at,v.id LIMIT n
 ), page AS (
 SELECT pg_catalog.jsonb_build_object('id',v.id,'project_id',v.project_id,'revision',v.revision,'title',v.title,'doc_json',v.doc_json,
 'reason',v.reason,'saved_at',v.saved_at) AS data,v.saved_at AS ord,v.id AS tie
 FROM chosen c JOIN public.music_beat_project_versions v ON v.id=c.id
 ) SELECT coalesce(pg_catalog.jsonb_agg(data ORDER BY ord,tie),'[]'::jsonb),
 (SELECT pg_catalog.jsonb_build_object('after',ord,'key',tie) FROM page ORDER BY ord DESC,tie DESC LIMIT 1) INTO items,boundary FROM page;
 ELSE RETURN pg_catalog.jsonb_build_object('ok',false,'error','invalid_section'); END IF;
 RETURN pg_catalog.jsonb_build_object('ok',true,'rows',items,'next',CASE WHEN pg_catalog.jsonb_array_length(items)=n THEN boundary END);
END $$;
REVOKE ALL ON FUNCTION private.music_beat_export_page(text,text,text,uuid,text,text,integer) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.read_music_beat_export_page(p_auth_id text,p_aal text,p_export_id uuid,p_after text,p_key text,p_page_size integer DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT private.music_beat_export_page('music_beats',p_auth_id,p_aal,p_export_id,p_after,p_key,p_page_size); $$;
REVOKE ALL ON FUNCTION public.read_music_beat_export_page(text,text,uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_music_beat_export_page(text,text,uuid,text,text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.read_music_beat_version_export_page(p_auth_id text,p_aal text,p_export_id uuid,p_after text,p_key text,p_page_size integer DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT private.music_beat_export_page('music_beat_versions',p_auth_id,p_aal,p_export_id,p_after,p_key,p_page_size); $$;
REVOKE ALL ON FUNCTION public.read_music_beat_version_export_page(text,text,uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_music_beat_version_export_page(text,text,uuid,text,text,integer) TO service_role;
COMMIT;
