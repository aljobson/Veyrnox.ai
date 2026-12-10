// Which Audio hub cards to show. `live` is useCatalog's flag: false while it holds the static fallback, which still
// lists offers the server may have retired. A `liveOnly` card waits for the server's own list.
export function visibleStudios(studios, models, live) {
  const ids = new Set(models.map((model) => model.id));
  return studios.filter((studio) => studio.always || ((live || !studio.liveOnly) && studio.modelIds.some((id) => ids.has(id))));
}

// With the shared menu (ADR-0380 phase 7) the hub is what Music opens, so while the Music pages are closed it leaves out
// the two cards that would lead to a closed page.
export function visibleHubStudios(studios, models, live, { enabled, music }) {
  const shown = visibleStudios(studios, models, live);
  return enabled && !music ? shown.filter((studio) => studio.id !== 'music' && studio.id !== 'sounds') : shown;
}

// The voice options in the Music creation switch. Music Video owns lip sync privately.
export const VOICE_TYPES = [
  { key: 'speech', href: '/app/text-to-speech', modelIds: ['qwen3-tts'], liveOnly: true },
];
