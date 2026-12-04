-- AI Social Streaming: music videos use the existing reviewed Cinema publication
-- pipeline, distinguished by a dedicated category. Songs remain in the existing
-- music publication pipeline. Nothing is public until its creator explicitly
-- submits or publishes it.
INSERT INTO public.cinema_categories (slug, label, position)
VALUES ('music-video', 'Music video', 130)
ON CONFLICT (slug) DO UPDATE SET label = EXCLUDED.label, position = EXCLUDED.position, active = true;
