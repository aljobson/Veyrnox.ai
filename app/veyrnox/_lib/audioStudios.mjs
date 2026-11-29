// Which Audio hub cards to show. `live` is useCatalog's flag: false while it holds the static fallback, which still
// lists offers the server may have retired. A `liveOnly` card waits for the server's own list.
export function visibleStudios(studios, models, live) {
  const ids = new Set(models.map((model) => model.id));
  return studios.filter((studio) => (live || !studio.liveOnly) && studio.modelIds.some((id) => ids.has(id)));
}
