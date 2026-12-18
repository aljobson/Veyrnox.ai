import { licensedArtworkUrl, licensedMusicUrl } from '../../../../lib/licensedMusicCatalog.js';
import { licensedTemplateHref } from '../../../../lib/licensedTrackTemplates.js';

export const MUSIC_DISCOVER_STATE_KEY = 'veyrnox.music.discover.browse.v1';

export function formatDiscoverDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return '';
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function moodSlug(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function isPlayableLicensedTrack(track) {
  return Boolean(
    track
    && typeof track.id === 'string' && track.id
    && typeof track.title === 'string' && track.title
    && typeof track.file === 'string' && track.file
    && typeof track.artwork === 'string' && track.artwork
    && Number(track.durationSec) > 0,
  );
}

export function isPlayableSampleBeat(beat) {
  return Boolean(
    beat
    && typeof beat.id === 'string' && beat.id
    && typeof beat.title === 'string' && beat.title
    && typeof beat.artwork === 'string' && beat.artwork
    && Number(beat.bpm) > 0,
  );
}

export function normalizeLicensedItem(track) {
  if (!isPlayableLicensedTrack(track)) return null;
  return {
    key: `licensed:${track.id}`,
    kind: 'licensed',
    id: track.id,
    title: track.title,
    subtitle: track.creator,
    mood: track.category,
    duration: formatDiscoverDuration(track.durationSec),
    durationSec: track.durationSec,
    artwork: licensedArtworkUrl(track),
    audioSrc: licensedMusicUrl(track),
    createHref: licensedTemplateHref(track.id),
    attribution: track.attribution,
    sourceUrl: track.sourceUrl,
  };
}

export function normalizeSampleItem(beat) {
  if (!isPlayableSampleBeat(beat)) return null;
  return {
    key: `sample:${beat.id}`,
    kind: 'sample',
    id: beat.id,
    title: beat.title,
    subtitle: `${beat.bpm} BPM · ${beat.musicalKey}`,
    mood: beat.mood,
    duration: beat.duration || '0:12',
    durationSec: 12,
    artwork: beat.artwork,
    audioSrc: null,
    beat,
    createHref: `/app/music/create?sample=${encodeURIComponent(beat.id)}`,
  };
}

export function buildPublicMoodCatalog(licensedTracks = [], sampleBeats = []) {
  const items = [];
  for (const beat of sampleBeats) {
    const normalized = normalizeSampleItem(beat);
    if (normalized) items.push(normalized);
  }
  for (const track of licensedTracks) {
    const normalized = normalizeLicensedItem(track);
    if (normalized) items.push(normalized);
  }
  return items;
}

export function buildMoodCollections(licensedTracks = [], sampleBeats = []) {
  const catalog = buildPublicMoodCatalog(licensedTracks, sampleBeats);
  const byMood = new Map();
  for (const item of catalog) {
    if (!item.mood || !item.artwork) continue;
    const existing = byMood.get(item.mood);
    if (existing) {
      existing.count += 1;
    } else {
      byMood.set(item.mood, {
        id: `mood:${moodSlug(item.mood)}`,
        mood: item.mood,
        slug: moodSlug(item.mood),
        artwork: item.artwork,
        count: 1,
      });
    }
  }
  return Array.from(byMood.values()).filter((collection) => collection.count > 0);
}

export function buildMoodBrowseRows(licensedTracks = [], sampleBeats = [], { mood = 'All', query = '' } = {}) {
  const needle = String(query || '').trim().toLowerCase();
  const matches = (item) => {
    if (mood !== 'All' && item.mood !== mood) return false;
    if (!needle) return true;
    return [item.title, item.subtitle, item.mood].some((field) => String(field || '').toLowerCase().includes(needle));
  };

  const rows = [];
  const templateItems = sampleBeats.map(normalizeSampleItem).filter((item) => item && matches(item));
  if (templateItems.length > 0) {
    rows.push({
      id: 'row:templates',
      kind: 'templates',
      mood: null,
      titleKey: 'musicDiscover.home.songTemplates',
      fallbackTitle: 'Song templates',
      items: templateItems,
    });
  }

  const licensedItems = licensedTracks.map(normalizeLicensedItem).filter((item) => item && matches(item));
  const grouped = new Map();
  for (const item of licensedItems) {
    const list = grouped.get(item.mood);
    if (list) list.push(item);
    else grouped.set(item.mood, [item]);
  }
  for (const [moodName, items] of grouped.entries()) {
    if (!items.length) continue;
    rows.push({
      id: `row:mood:${moodSlug(moodName)}`,
      kind: 'mood',
      mood: moodName,
      titleKey: `musicDiscover.cat.${moodSlug(moodName)}`,
      fallbackTitle: moodName,
      items,
    });
  }
  return rows;
}

export function normalizePersonalSong(song) {
  if (!song || typeof song.id !== 'string' || !song.id) return null;
  const status = String(song.status || 'completed').toLowerCase();
  const failed = status === 'failed' || status === 'error';
  const playable = Boolean(song.audio_url) && !failed;
  if (!playable && !failed) return null;
  return {
    key: `personal:${song.id}`,
    kind: 'personal',
    id: song.id,
    title: song.title || 'Untitled song',
    subtitle: song.workspace_name || '',
    duration: formatDiscoverDuration(song.duration_seconds),
    artwork: song.cover_url || null,
    audioSrc: song.audio_url || null,
    failed,
    detailHref: `/app/music/songs/${encodeURIComponent(song.id)}`,
  };
}

export function buildPersonalRows(historySongs = [], ownedSongs = []) {
  const recentlyPlayed = (Array.isArray(historySongs) ? historySongs : [])
    .map(normalizePersonalSong)
    .filter((item) => item && !item.failed);
  const yourSongs = (Array.isArray(ownedSongs) ? ownedSongs : [])
    .map(normalizePersonalSong)
    .filter(Boolean);
  return { recentlyPlayed, yourSongs };
}

export function buildMusicShortcuts({ library = false, albums = false, playlists = false, beats = false } = {}) {
  const list = [];
  if (library) list.push({ id: 'songs', href: '/app/music/library', labelKey: 'musicDiscover.home.shortcut.songs', fallback: 'Songs', icon: 'library' });
  if (albums) list.push({ id: 'albums', href: '/app/music/albums', labelKey: 'musicDiscover.home.shortcut.albums', fallback: 'Albums', icon: 'songs' });
  if (playlists) list.push({ id: 'playlists', href: '/app/music/playlists', labelKey: 'musicDiscover.home.shortcut.playlists', fallback: 'Playlists', icon: 'songs' });
  if (beats) list.push({ id: 'beats', href: '/app/music/beats', labelKey: 'musicDiscover.home.shortcut.beats', fallback: 'Beats', icon: 'studio' });
  return list;
}

export function saveDiscoverBrowseState(storage, state) {
  if (!storage || typeof storage.setItem !== 'function') return;
  try {
    const payload = {
      query: typeof state?.query === 'string' ? state.query.slice(0, 120) : '',
      mood: typeof state?.mood === 'string' ? state.mood.slice(0, 60) : 'All',
      seeAllRow: typeof state?.seeAllRow === 'string' ? state.seeAllRow.slice(0, 80) : '',
      scrollRowId: typeof state?.scrollRowId === 'string' ? state.scrollRowId.slice(0, 80) : '',
      scrollLeft: Number.isFinite(Number(state?.scrollLeft)) ? Math.max(0, Math.round(Number(state.scrollLeft))) : 0,
      tileId: typeof state?.tileId === 'string' ? state.tileId.slice(0, 120) : '',
      playbackId: typeof state?.playbackId === 'string' ? state.playbackId.slice(0, 120) : '',
      playbackTime: Number.isFinite(Number(state?.playbackTime)) ? Math.max(0, Number(state.playbackTime)) : 0,
    };
    storage.setItem(MUSIC_DISCOVER_STATE_KEY, JSON.stringify(payload));
  } catch {}
}

export function readDiscoverBrowseState(storage) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(MUSIC_DISCOVER_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      query: typeof parsed.query === 'string' ? parsed.query.slice(0, 120) : '',
      mood: typeof parsed.mood === 'string' ? parsed.mood.slice(0, 60) : 'All',
      seeAllRow: typeof parsed.seeAllRow === 'string' ? parsed.seeAllRow.slice(0, 80) : '',
      scrollRowId: typeof parsed.scrollRowId === 'string' ? parsed.scrollRowId.slice(0, 80) : '',
      scrollLeft: Number.isFinite(Number(parsed.scrollLeft)) ? Math.max(0, Math.round(Number(parsed.scrollLeft))) : 0,
      tileId: typeof parsed.tileId === 'string' ? parsed.tileId.slice(0, 120) : '',
      playbackId: typeof parsed.playbackId === 'string' ? parsed.playbackId.slice(0, 120) : '',
      playbackTime: Number.isFinite(Number(parsed.playbackTime)) ? Math.max(0, Number(parsed.playbackTime)) : 0,
    };
  } catch {
    return null;
  }
}
