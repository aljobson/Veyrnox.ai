// Every price the landing film shows, keyed by catalog id. The prices set by
// migration 0637 (ADR-0386), Wan 2.5 at 180 since 0727, names as shelfName() prints them.
// Only models the live catalog sells: no staged model (Veo 3.1 Fast), no legacy
// ACE-Step row, and no Nano Banana Pro while its fallback price (9) differs from live (12).
// tests/landingFilm.test.mjs fails when one of these stops matching the
// landing page's fallback list, which is the cue to render the film again.

(() => {
  const row = (id, name, credits) => ({ id, name, credits });
  window.FilmPrices = [
    ['Video', [
      row('wan-2.5-kie', 'Wan 2.5', 180), row('kling-2.6-pro-kie', 'Kling 2.6 Pro', 83),
      row('seedance-2.0-fast', 'Seedance 2.0', 101), row('veo-3.1-lite-kie', 'Veo 3.1 Lite', 23),
      row('hailuo-02-kie', 'MiniMax Hailuo 02', 47),
    ]],
    ['Image', [
      row('nano-banana-kie', 'Nano Banana', 5), row('flux-2-pro', 'Flux.2 [pro]', 8),
      row('seedream-4', 'Seedream v4', 5),
    ]],
    ['Audio', [
      row('ace-step-1.5', 'ACE-Step 1.5', 18), row('suno-sounds', 'Suno Sounds', 4),
    ]],
  ];
})();
