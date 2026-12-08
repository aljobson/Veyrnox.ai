-- Every song gets a real title (owner, 2026-12-08: "Every song needs a title on web and mobile app").
-- 0620 set a song made without a typed title to the placeholder 'Music draft', even when Suno had named the track
-- (the name is kept in music_supplier_tracks.title by 0632). Now the placeholder is replaced, in this order:
--   1. the supplier's own track title, when there is one;
--   2. a short title made from the person's prompt (first words, up to 40 characters);
--   3. otherwise 'Music draft' stays.
-- A title the person typed, or renamed the song to, is never touched: only the exact placeholder is replaced.
-- Existing 'Music draft' songs are renamed by the same rule at the end. Mashup drafts ('Music draft A'/'B') keep
-- their names.
BEGIN;

CREATE OR REPLACE FUNCTION private.music_title_from_prompt(p_prompt TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE v TEXT; word TEXT; result TEXT := '';
BEGIN
 v := coalesce(p_prompt, '');
 v := regexp_replace(v, '\[[^]]*\]', ' ', 'g');                   -- [Smart direction: ...] and other bracket notes
 v := regexp_replace(v, '^\s*(style\s+prompt|prompt|style)\s*:\s*', '', 'i');
 v := btrim(regexp_replace(v, '\s+', ' ', 'g'));
 IF v = '' THEN RETURN NULL; END IF;
 FOREACH word IN ARRAY string_to_array(v, ' ') LOOP
  EXIT WHEN char_length(result) > 0 AND char_length(result) + 1 + char_length(word) > 40;
  result := CASE WHEN result = '' THEN word ELSE result || ' ' || word END;
 END LOOP;
 result := btrim(regexp_replace(left(result, 80), '[[:punct:][:space:]]+$', ''));
 IF result = '' THEN RETURN NULL; END IF;
 RETURN upper(left(result, 1)) || substr(result, 2);
END $$;

CREATE OR REPLACE FUNCTION private.music_song_best_title(p_song_id UUID)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v TEXT;
BEGIN
 SELECT left(btrim(t.title), 80) INTO v
  FROM public.music_song_versions sv
  JOIN public.music_supplier_tracks t ON t.job_id = sv.job_id
  WHERE sv.song_id = p_song_id AND nullif(btrim(coalesce(t.title, '')), '') IS NOT NULL
  ORDER BY sv.version_number, t.ordinal LIMIT 1;
 IF v IS NOT NULL THEN RETURN v; END IF;
 SELECT private.music_title_from_prompt(ps.prompt) INTO v
  FROM public.music_generation_candidates c
  JOIN public.music_generation_requests r ON r.id = c.generation_request_id
  JOIN public.music_prompt_specs ps ON ps.id = r.prompt_spec_id
  WHERE c.song_id = p_song_id LIMIT 1;
 RETURN v;
END $$;

-- A song being given the placeholder takes the best title available at that moment instead.
CREATE OR REPLACE FUNCTION private.music_song_title_placeholder()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v TEXT;
BEGIN
 IF NEW.title IS DISTINCT FROM 'Music draft' THEN RETURN NEW; END IF;
 v := private.music_song_best_title(NEW.id);
 IF v IS NOT NULL THEN NEW.title := v; END IF;
 RETURN NEW;
END $$;

-- A supplier title that arrives after the song was saved still replaces the placeholder.
CREATE OR REPLACE FUNCTION private.music_supplier_track_titles_song()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF nullif(btrim(coalesce(NEW.title, '')), '') IS NULL THEN RETURN NEW; END IF;
 UPDATE public.music_songs s SET title = left(btrim(NEW.title), 80), updated_at = now()
  FROM public.music_song_versions sv
  WHERE sv.job_id = NEW.job_id AND s.id = sv.song_id AND s.user_id = NEW.user_id AND s.title = 'Music draft';
 RETURN NEW;
END $$;

-- A song is saved before its version and its generation candidate point at it, so the title is looked at again
-- when either link lands: setting the placeholder again makes the trigger above pick the best title.
CREATE OR REPLACE FUNCTION private.music_song_link_retitles()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.song_id IS NULL THEN RETURN NEW; END IF;
 UPDATE public.music_songs SET title = 'Music draft' WHERE id = NEW.song_id AND title = 'Music draft';
 RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS music_songs_title_placeholder ON public.music_songs;
CREATE TRIGGER music_songs_title_placeholder BEFORE INSERT OR UPDATE OF title ON public.music_songs
 FOR EACH ROW EXECUTE FUNCTION private.music_song_title_placeholder();

DROP TRIGGER IF EXISTS music_supplier_tracks_title_song ON public.music_supplier_tracks;
CREATE TRIGGER music_supplier_tracks_title_song AFTER INSERT ON public.music_supplier_tracks
 FOR EACH ROW EXECUTE FUNCTION private.music_supplier_track_titles_song();

DROP TRIGGER IF EXISTS music_song_versions_retitle ON public.music_song_versions;
CREATE TRIGGER music_song_versions_retitle AFTER INSERT ON public.music_song_versions
 FOR EACH ROW EXECUTE FUNCTION private.music_song_link_retitles();

DROP TRIGGER IF EXISTS music_generation_candidates_retitle ON public.music_generation_candidates;
CREATE TRIGGER music_generation_candidates_retitle AFTER INSERT OR UPDATE OF song_id ON public.music_generation_candidates
 FOR EACH ROW EXECUTE FUNCTION private.music_song_link_retitles();

REVOKE ALL ON FUNCTION private.music_title_from_prompt(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.music_song_best_title(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.music_song_title_placeholder() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.music_supplier_track_titles_song() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.music_song_link_retitles() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.music_title_from_prompt(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION private.music_song_best_title(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION private.music_song_title_placeholder() TO service_role;
GRANT EXECUTE ON FUNCTION private.music_supplier_track_titles_song() TO service_role;
GRANT EXECUTE ON FUNCTION private.music_song_link_retitles() TO service_role;

-- Rename the songs that already carry the placeholder. Setting the same value fires the trigger above, which
-- swaps in the best title; songs with nothing better keep 'Music draft'. updated_at is left alone on purpose.
UPDATE public.music_songs SET title = 'Music draft' WHERE title = 'Music draft';

COMMIT;
