-- Music Library rows say what each track is (owner request 2026-12-06).
-- Every version already keeps the settings it was made from: its generation request points at the
-- prompt spec (the person's style or prompt, vocals, tempo, key) and its asset records the real
-- length. music_library_songs now returns those as `about`, so the Library can describe a track
-- without a second copy of the person's words. That keeps account erasure (0649) and every
-- version writer (0457-0546) unchanged, and tracks made before this migration are described too.
--
-- about.style      the custom style, else the prompt; whitespace folded, at most 160 characters;
--                  absent for a beat-editor mixdown (no request) and for erased words
-- about.instrumental, bpm, key_scale  from the prompt spec, absent when unknown
-- about.duration_seconds  the asset's measured length; a preview-only crop reports its range
-- about.operation  how the version was made (generation, cover, crop, studio_mixdown, ...)
--
-- Same signature as 0468, so REVOKE/GRANT name it again and nothing else changes. Read only.

CREATE OR REPLACE FUNCTION public.music_library_songs(
    p_auth_id TEXT,
    p_workspace_id UUID DEFAULT NULL,
    p_query TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 50,
    p_status TEXT DEFAULT 'active'
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user UUID;
    v_rows JSONB;
    v_query TEXT := btrim(COALESCE(p_query, ''));
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 50);
BEGIN
    IF char_length(v_query) > 100 OR p_status NOT IN ('active','trashed') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    SELECT id INTO v_user FROM public.users WHERE auth_id = p_auth_id;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok', true, 'songs', '[]'::jsonb); END IF;
    PERFORM private.music_ensure_default_workspace(v_user);
    IF p_workspace_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.music_workspaces
        WHERE id = p_workspace_id AND user_id = v_user AND status = 'active'
    ) THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); END IF;
    SELECT COALESCE(jsonb_agg(x.song ORDER BY x.updated_at DESC, x.id DESC), '[]'::jsonb) INTO v_rows
    FROM (
        SELECT s.id, s.updated_at, jsonb_build_object(
            'id', s.id, 'title', s.title, 'visibility', s.visibility,
            'workspace_id', s.workspace_id, 'workspace_name', w.name,
            'revision', s.revision, 'created_at', s.created_at, 'updated_at', s.updated_at,
            'version_id', v.id, 'job_id', v.job_id,
            'audio_url', CASE WHEN s.status = 'active' THEN '/api/v1/jobs/' || v.job_id || '/asset' END,
            'status', 'ready', 'lifecycle_status', s.status,
            'feedback', f.value,
            'about', jsonb_strip_nulls(jsonb_build_object(
                'style', NULLIF(NULLIF(left(btrim(regexp_replace(
                    COALESCE(NULLIF(btrim(ps.styles), ''), ps.prompt, ''), '\s+', ' ', 'g')), 160), ''), 'erased'),
                'instrumental', ps.instrumental,
                'bpm', ps.bpm,
                'key_scale', ps.key_scale,
                'duration_seconds', CASE
                    WHEN v.provenance->>'render_state' = 'preview_only'
                         AND jsonb_typeof(v.provenance->'crop'->'start_seconds') = 'number'
                         AND jsonb_typeof(v.provenance->'crop'->'end_seconds') = 'number'
                    THEN round((v.provenance->'crop'->>'end_seconds')::numeric
                             - (v.provenance->'crop'->>'start_seconds')::numeric)::integer
                    WHEN a.duration_ms > 0 THEN round(a.duration_ms / 1000.0)::integer
                END,
                'operation', v.operation
            ))
        ) AS song
        FROM public.music_songs s
        JOIN public.music_song_versions v ON v.id = s.current_version_id
        JOIN public.music_workspaces w ON w.id = s.workspace_id
        LEFT JOIN public.music_generation_requests gr ON gr.id = v.generation_request_id
        LEFT JOIN public.music_prompt_specs ps ON ps.id = gr.prompt_spec_id
        LEFT JOIN public.assets a ON a.id = v.audio_asset_id
        LEFT JOIN public.music_song_feedback f ON f.song_id = s.id AND f.user_id = v_user
        WHERE s.user_id = v_user AND s.status = p_status
          AND (p_workspace_id IS NULL OR s.workspace_id = p_workspace_id)
          AND (v_query = '' OR position(lower(v_query) in lower(s.title)) > 0)
        ORDER BY s.updated_at DESC, s.id DESC LIMIT v_limit
    ) x;
    RETURN jsonb_build_object('ok', true, 'songs', v_rows);
END $$;
REVOKE ALL ON FUNCTION public.music_library_songs(TEXT,UUID,TEXT,INTEGER,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.music_library_songs(TEXT,UUID,TEXT,INTEGER,TEXT) TO service_role;
