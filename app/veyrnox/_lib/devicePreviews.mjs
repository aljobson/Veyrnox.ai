// Keep browser object URLs out of IndexedDB and release them on list/account
// changes or dialog close, including reads that finish after cleanup.
export function loadDevicePreviews(rows, load, publish, urls = URL) {
  let active = true;
  const previews = {};
  for (const row of rows) {
    if (row.kind !== 'image' && row.kind !== 'video') continue;
    Promise.resolve().then(() => load(row.id)).then(({ blob }) => {
      if (!active) return;
      previews[`d-${row.id}`] = urls.createObjectURL(blob);
      publish({ ...previews });
    }).catch(() => { /* Unreadable local files keep the existing fallback. */ });
  }
  return () => {
    active = false;
    for (const url of Object.values(previews)) urls.revokeObjectURL(url);
  };
}
