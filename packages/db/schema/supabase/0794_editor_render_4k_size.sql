-- 0794_editor_render_4k_size.sql: lets a finished 4K cloud export over 25 MiB be saved (ADR-0261).
--
-- 0617 raised the 2160p limit to 50 MiB in admission, upload and settlement, but not in this table's own CHECK, and 0636
-- raised the CHECK for music video joins only. A 4K export between 25 and 50 MiB was charged, rendered and uploaded, then
-- finalize_server_render failed on the INSERT every time, so the job stayed SUBMITTED with no video and no refund.
--
-- A row with source_job_id is written only by finalize_server_render, which checks the size for the job's resolution
-- first (1080p and 720p stay at 25 MiB). A browser save has no source_job_id and keeps 25 MiB here. The link cannot be
-- changed after insert (0396). Every existing row passes, because the rule only widens. Replay-safe.
BEGIN;
ALTER TABLE public.editor_library_renders DROP CONSTRAINT IF EXISTS editor_library_renders_size_bytes_check;
ALTER TABLE public.editor_library_renders ADD CONSTRAINT editor_library_renders_size_bytes_check
 CHECK(size_bytes BETWEEN 1 AND CASE WHEN source_job_id IS NOT NULL THEN 52428800 ELSE 26214400 END
 AND (NOT music_video_join OR source_job_id IS NOT NULL));
COMMIT;
