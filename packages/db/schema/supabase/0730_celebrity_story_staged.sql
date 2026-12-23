-- Celebrity Story catalog row, INACTIVE (ADR-0029, Celebrity Story amendment).
--
-- One 32-second labelled, drawn story that may show an adult public figure: the
-- Auto Short pipeline with four Seedance 2.0 Mini scenes from Crun.
-- provider_cost_per_unit is a ceiling: 4 x $0.25 scenes plus the $0.10 that 0093
-- leaves for script, voice and stitch. 341 credits is $1.10 at the 310 credits a
-- dollar 0641 gave Auto Short ($0.70, 217). Needs 0729 for the Crun steps.
-- Turning it on is a later migration, after the owner agrees the price.
INSERT INTO public.model_catalog
    (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
    ('celebrity-story-32s', 'Celebrity Story (32s)', 'veyrnox', 'auto-short:story', 'text-to-video', 341, 1.1000, 'per_generation', NULL, false, false)
ON CONFLICT (id) DO NOTHING;
