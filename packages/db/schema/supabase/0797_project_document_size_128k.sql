-- 0797_project_document_size_128k.sql: a long captioned video can be saved (ADR-0416).
--
-- The Editor allows 150 captions, but a project over 32 KiB was refused, which is about 60 captions with a full style.
-- The app limit becomes 128 KiB of JSON. Postgres measures the same document with a space after every ':' and ',', which
-- adds 11 to 14% to a captioned project (up to about 20% at worst), so 128 KiB here would refuse what the app allows. The
-- ceiling here is 160 KiB for schema versions 1, 2 and 3. Oddlings (version 4) already measures the stored text and keeps
-- 32 KiB. Nothing else in the validator changes: the body is 0615 with only the size line changed.
--
-- A bigger document must not mean more storage per person, so the trigger below stops a person who has stored 64 MiB of
-- revisions in the last day, close to what 2,000 saves of 32 KiB could add before. It sits on the table, so the three
-- functions that write a revision (save_project_document, commit_smart_cut_document, reconcile_smart_cut_survivors) keep
-- their bodies and their own limits. All three hold the same per-person lock, so the sum cannot race.
--
-- The rules only widen, so every existing row passes and no row is rewritten. Replay-safe. The previous release keeps
-- working: it refuses anything over 32 KiB before it calls the database.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.project_document_within_bounds(content jsonb, project uuid) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE schema_version integer; brief_text text;
BEGIN
    IF jsonb_typeof(content) IS DISTINCT FROM 'object'
       OR jsonb_typeof(content->'schema_version') IS DISTINCT FROM 'number'
       OR content->>'schema_version' NOT IN ('1','2','3','4')
       OR jsonb_typeof(content->'project_id') IS DISTINCT FROM 'string'
       OR jsonb_typeof(content->'brief') IS DISTINCT FROM 'string'
       OR jsonb_typeof(content->'canvas') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    schema_version:=(content->>'schema_version')::integer; brief_text:=content->>'brief';
    IF schema_version NOT IN (1,2,3,4) OR content->>'project_id' IS DISTINCT FROM project::text
       OR brief_text ~ U&'[\0001-\001F]'
       OR char_length(brief_text)+char_length(regexp_replace(brief_text,U&'[^\+010000-\+10FFFF]','','g'))>6000
       OR (content->'canvas')-ARRAY['aspect_ratio','frame_rate']<>'{}'::jsonb
       OR NOT ((content->'canvas')?&ARRAY['aspect_ratio','frame_rate'])
       OR NOT private.project_canvas_aspect_within_bounds(content#>>'{canvas,aspect_ratio}')
       OR coalesce(content#>'{canvas,frame_rate}','null'::jsonb) NOT IN ('24'::jsonb,'25'::jsonb,'30'::jsonb,'60'::jsonb)
       OR octet_length(content::text)>(CASE WHEN schema_version=4 THEN 32768 ELSE 163840 END) THEN RETURN false; END IF;
    IF schema_version=1 THEN
        RETURN content-ARRAY['schema_version','project_id','brief','canvas','cover']='{}'::jsonb
           AND (NOT (content?'cover') OR private.project_cover_within_bounds(content->'cover'));
    ELSIF schema_version IN (2,3) THEN
        RETURN content-ARRAY['schema_version','project_id','brief','canvas','timeline','cover','editing_summary']='{}'::jsonb
           AND content?'timeline'
           AND (NOT (content?'cover') OR private.project_cover_within_bounds(content->'cover'))
           AND (NOT (content?'editing_summary') OR private.project_editing_summary_within_bounds(content->'editing_summary'))
           AND private.project_editor_timeline_within_bounds(content->'timeline')
           AND (schema_version<>3 OR content->'timeline'->'schemaVersion' IS NOT DISTINCT FROM '3'::jsonb)
           AND (schema_version<>2 OR content->'timeline'->'schemaVersion' IS DISTINCT FROM '3'::jsonb);
    END IF;
    RETURN content-ARRAY['schema_version','project_id','brief','canvas','oddlings']='{}'::jsonb
       AND content?&ARRAY['schema_version','project_id','brief','canvas','oddlings']
       AND private.project_oddlings_within_bounds(content->'oddlings');
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION private.project_document_within_bounds(jsonb,uuid) FROM PUBLIC,anon,service_role;

-- NOT VALID skips reading the old rows while the table is locked; VALIDATE below reads them under a lighter lock.
ALTER TABLE public.project_document_versions DROP CONSTRAINT IF EXISTS project_document_versions_document_check;
ALTER TABLE public.project_document_versions ADD CONSTRAINT project_document_versions_document_check
 CHECK (jsonb_typeof(document)='object'
    AND octet_length(document::text)<=CASE WHEN document->'schema_version'='4'::jsonb THEN 32768 ELSE 163840 END) NOT VALID;

-- pg_column_size reads the stored, compressed size without opening the document, so this counts disk, not JSON. The
-- rows come from project_document_versions_actor_created_wins_idx (0704).
-- It runs before the insert: a refused save writes nothing. The save that crosses the line goes through.
CREATE OR REPLACE FUNCTION private.project_document_daily_bytes() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
    IF (SELECT coalesce(sum(pg_column_size(v.document)),0) FROM public.project_document_versions v
         WHERE v.actor_id=NEW.actor_id AND v.created_at>now()-interval '1 day')>=67108864 THEN
        RAISE EXCEPTION 'LIMIT_REACHED' USING ERRCODE='PT429',DETAIL='daily_document_bytes';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.project_document_daily_bytes() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS project_document_daily_bytes ON public.project_document_versions;
CREATE TRIGGER project_document_daily_bytes BEFORE INSERT ON public.project_document_versions
FOR EACH ROW EXECUTE FUNCTION private.project_document_daily_bytes();
COMMIT;

-- If this is interrupted, the rule above already holds for every new row, and running the file again finishes it.
ALTER TABLE public.project_document_versions VALIDATE CONSTRAINT project_document_versions_document_check;
