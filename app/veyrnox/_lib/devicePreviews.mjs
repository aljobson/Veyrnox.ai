// Keep URLs by row identity for the dialog lifetime. Removed rows and closing
// release their URLs; an in-flight read can publish only for its current entry.
export function loadDevicePreviews(load, publish, urls = URL) {
  let active = true;
  const entries = new Map();
  const snapshot = () => Object.fromEntries([...entries].filter(([, entry]) => entry.url).map(([id, entry]) => [`d-${id}`, entry.url]));
  return {
    update(rows) {
      if (!active) return;
      const wanted = new Set(rows.filter(row => row.kind === 'image' || row.kind === 'video').map(row => row.id));
      let removed = false;
      for (const [id, entry] of entries) {
        if (wanted.has(id)) continue;
        if (entry.url) urls.revokeObjectURL(entry.url);
        entries.delete(id);
        removed = true;
      }
      if (removed) publish(snapshot());
      for (const id of wanted) {
        if (entries.has(id)) continue;
        const entry = {};
        entries.set(id, entry);
        Promise.resolve().then(() => {
          if (!active || entries.get(id) !== entry) return null;
          return load(id);
        }).then(result => {
          if (!result || !active || entries.get(id) !== entry) return;
          entry.url = urls.createObjectURL(result.blob);
          publish(snapshot());
        }).catch(() => { /* Unreadable local files keep the existing fallback. */ });
      }
    },
    dispose() {
      active = false;
      for (const entry of entries.values()) if (entry.url) urls.revokeObjectURL(entry.url);
      entries.clear();
    },
  };
}
