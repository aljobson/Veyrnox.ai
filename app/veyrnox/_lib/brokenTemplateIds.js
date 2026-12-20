// Templates the owner asked to take out of the Create a Video catalog (2026-12-19). The recipes still run; they leave every
// public surface and direct route the same way, and a saved link answers 404.
export const OWNER_WITHDRAWN_TEMPLATE_IDS = Object.freeze([
  'community-nightclub-dj-set', 'community-nightclub-duo-recast', 'community-nightclub-sway',
]);

// Video templates withdrawn on 2026-11-13: the exact community prompt cites an
// image or placeholder no upload slot can fill (scripts/audit-template-fidelity.mjs,
// class "unsupported"), so the recipe cannot run as published. Public ids.
// Removed from every public surface and direct route, like prompt-gap templates.
export const BROKEN_TEMPLATE_IDS = Object.freeze([
  'the-last-stagecoach', 'pumpkin-lings', 'dont-blow-out-the-pumpkin',
  'community-urban-trio-performance', 'community-overhead-performance',
  'community-overhead-expression', 'community-survivor-memory-montage',
  'community-escalator-outfit-flow', 'community-overhead-outfit-switch',
  'community-urban-giant-greeting', 'community-velvet-couch-lifestyle',
  'on-game', 'frozen-time', 'with-animal', 'remote-control', 'on-the-road',
  'magical-reality', 'pov-dragon-flight', 'on-the-wave', 'seedance-3-meters',
  'seedance-jogging-in-the-subway', 'seedance-formula-1-documentary',
  ...OWNER_WITHDRAWN_TEMPLATE_IDS,
]);
