// Command palette: a flat list of things you can do or jump to, ranked by what was typed. Pure logic.
export const PALETTE_MAX = 30;

// Items are { id, group, label, keywords? }. Empty query keeps the given order.
export function rankCommands(items, query, max = PALETTE_MAX) {
  const needle = String(query ?? '').trim().toLowerCase();
  if (!needle) return items.slice(0, max);
  const scored = [];
  items.forEach((item, order) => {
    const hay = [item.label, ...(item.keywords || [])].map((s) => String(s).toLowerCase());
    let best = Infinity;
    for (const text of hay) {
      const at = text.indexOf(needle);
      if (at < 0) continue;
      const start = at === 0 ? 0 : /\s/.test(text[at - 1]) ? 1 : 2;
      if (start < best) best = start;
    }
    if (best < Infinity) scored.push({ item, best, order });
  });
  return scored.sort((a, b) => a.best - b.best || a.order - b.order).slice(0, max).map((s) => s.item);
}

// Not every instrument family has a translated name; fall back to its id with a capital.
const familyName = (t, family) => { const key = `app.music.beat.dock.family.${family}`, text = t(key); return text && text !== key ? text : family[0].toUpperCase() + family.slice(1); };

// t gets a key and optional values. canAddTrack is false at the 16-track limit.
export function buildCommands({ doc, t, families = [], canAddTrack = true, canEdit = true, layers = false, mixerOpen = false }) {
  const list = [];
  const add = (id, group, label, keywords) => list.push({ id, group, label, ...(keywords ? { keywords } : {}) });
  add('play', 'actions', t('app.music.beat.palette.play'), ['stop', 'pause', 'start']);
  add('mixer', 'actions', t(mixerOpen ? 'app.music.beat.palette.mixerHide' : 'app.music.beat.palette.mixerShow'), ['mix', 'volume']);
  add('view', 'actions', t(layers ? 'app.music.beat.palette.viewStudio' : 'app.music.beat.palette.viewLayers'), ['layers', 'studio']);
  add('shortcuts', 'actions', t('app.music.beat.palette.shortcuts'), ['keys', 'help']);
  if (canEdit) {
    add('undo', 'actions', t('app.music.beat.palette.undo'));
    add('redo', 'actions', t('app.music.beat.palette.redo'));
    add('ripple', 'actions', t('app.music.beat.palette.ripple'));
    if (canAddTrack) {
      add('addDrums', 'add', t('app.music.beat.palette.addDrums'), ['track', 'drum machine']);
      add('addAudio', 'add', t('app.music.beat.palette.addAudio'), ['track', 'record']);
      for (const family of families) add(`add:${family}`, 'add', t('app.music.beat.palette.addInstrument', { name: familyName(t, family) }), ['track', 'instrument', family]);
    }
  }
  for (const track of doc.tracks) add(`track:${track.id}`, 'go', t('app.music.beat.palette.goTrack', { name: track.name }), ['track']);
  for (const track of doc.tracks) for (const region of track.regions) {
    const name = region.name || doc.clips?.[region.clipId]?.name || doc.assets?.[region.assetId]?.name || track.name;
    add(`clip:${region.id}`, 'go', t('app.music.beat.palette.goClip', { name, track: track.name }), ['clip', 'region']);
  }
  return list;
}
