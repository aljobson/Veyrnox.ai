// Every price the landing film shows, keyed by catalog id. The prices set by
// migration 0637 (ADR-0386), names as shelfName() prints them.
// tests/landingFilm.test.mjs fails when one of these stops matching the
// landing page's fallback list, which is the cue to render the film again.

(() => {
  const row = (id, name, credits) => ({ id, name, credits });
  window.FilmPrices = [
    ['Video', [
      row('wan-2.5-kie', 'Wan 2.5', 93), row('kling-2.6-pro-kie', 'Kling 2.6 Pro', 83),
      row('seedance-2.0-fast', 'Seedance 2.0', 101), row('veo-3.1-fast-kie', 'Veo 3.1 Fast', 45),
      row('veo-3.1-lite-kie', 'Veo 3.1 Lite', 23), row('hailuo-02-kie', 'MiniMax Hailuo 02', 47),
    ]],
    ['Image', [
      row('nano-banana-kie', 'Nano Banana', 5), row('nano-banana-pro-grsai', 'Nano Banana Pro', 9),
      row('flux-2-pro', 'Flux.2 [pro]', 8), row('seedream-4', 'Seedream v4', 5), row('sana-1.5-4.8b', 'Sana v1.5 4.8B', 4),
    ]],
    ['Audio', [
      row('ace-step', 'ACE-Step', 18), row('ace-step-1.5', 'ACE-Step 1.5', 18),
      row('suno-sounds', 'Suno Sounds', 4),
    ]],
  ];
})();
