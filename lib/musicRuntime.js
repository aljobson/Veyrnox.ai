export const MUSIC_LEGACY_FLAGS = Object.freeze({
  ui: 'MUSIC_UI_ENABLED',
  secondTake: 'MUSIC_SECOND_TAKE_ENABLED',
  schema: 'MUSIC_SCHEMA_ENABLED',
  library: 'MUSIC_LIBRARY_ENABLED',
  references: 'MUSIC_REFERENCES_ENABLED',
  generation: 'MUSIC_GENERATION_ENABLED',
  sources: 'MUSIC_SOURCES_ENABLED',
  distribution: 'MUSIC_DISTRIBUTION_ENABLED',
  publication: 'MUSIC_PUBLICATION_ENABLED',
  editing: 'MUSIC_EDITING_ENABLED',
  playlists: 'MUSIC_PLAYLISTS_ENABLED',
  studio: 'MUSIC_STUDIO_ENABLED',
  beatCloud: 'MUSIC_BEAT_CLOUD_ENABLED',
  beatLibrarySave: 'MUSIC_BEAT_LIBRARY_SAVE_ENABLED',
  beatEditor: 'MUSIC_BEAT_EDITOR_ENABLED',
  magicBar: 'MUSIC_MAGIC_BAR_ENABLED',
  labs: 'MUSIC_LABS_ENABLED',
  ranking: 'MUSIC_RANKING_ENABLED',
  reuse: 'MUSIC_REUSE_ENABLED',
  collaboration: 'MUSIC_COLLABORATION_ENABLED',
  cover: 'MUSIC_COVER_ENABLED',
  stems: 'MUSIC_STEMS_ENABLED',
  targetStems: 'MUSIC_TARGET_STEMS_ENABLED',
  trackAdd: 'MUSIC_TRACK_ADD_ENABLED',
  extend: 'MUSIC_EXTEND_ENABLED',
  replace: 'MUSIC_REPLACE_ENABLED',
  addSection: 'MUSIC_ADD_SECTION_ENABLED',
  reactions: 'MUSIC_REACTIONS_ENABLED',
  follows: 'MUSIC_FOLLOWS_ENABLED',
  rails: 'MUSIC_RAILS_ENABLED',
  comments: 'MUSIC_COMMENTS_ENABLED',
  notifications: 'MUSIC_NOTIFICATIONS_ENABLED',
  plays: 'MUSIC_PLAYS_ENABLED',
  songReports: 'MUSIC_SONG_REPORTS_ENABLED',
  reverse: 'MUSIC_REVERSE_ENABLED',
  lyrics: 'MUSIC_LYRICS_ENABLED',
  bestOf: 'MUSIC_BEST_OF_ENABLED',
  remix: 'MUSIC_REMIX_ENABLED',
  libraryTabs: 'MUSIC_LIBRARY_TABS_ENABLED',
});

export const MUSIC_EXPLICIT_FLAGS = Object.freeze([
  'beatV5Writes', 'beatAi', 'longSongs', 'blocks',
  'albums', 'inspiration', 'studioChat', 'dailyChallenge', 'persistentQueue', 'dailyCredits', 'nativeSources', 'voices', 'soundcloudPublish',
]);

export const MUSIC_MOBILE_ROLLOUT_FLAGS = Object.freeze([
  'albums', 'inspiration', 'studioChat', 'dailyChallenge', 'persistentQueue', 'sources', 'voices',
]);

const EXPLICIT_FLAGS = new Set(MUSIC_EXPLICIT_FLAGS);

export const MUSIC_RUNTIME_FLAG_NAMES = Object.freeze([
  ...Object.keys(MUSIC_LEGACY_FLAGS),
  ...MUSIC_EXPLICIT_FLAGS,
  'dispatch',
]);

function runtimeFlags(env) {
  try {
    const parsed = JSON.parse(env?.MUSIC_RUNTIME_FLAGS || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** One production binding carries Music's rollout switches; explicit legacy flags remain valid overrides. */
export function musicRuntimeFlag(name, env = process.env) {
  const legacy = MUSIC_LEGACY_FLAGS[name];
  if (!legacy && !EXPLICIT_FLAGS.has(name)) return false;
  if (legacy && env?.[legacy] !== undefined) return env[legacy] === 'true';
  const value = runtimeFlags(env)[name];
  return value === true || value === 'true';
}

/** Music's pair queue may enable the already-migrated fal recovery schema without enabling generic durable admission. */
export function musicDispatchSchemaEnabled(env = process.env) {
  if (env?.FAL_DISPATCH_SCHEMA_ENABLED !== undefined) return env.FAL_DISPATCH_SCHEMA_ENABLED === 'true';
  const value = runtimeFlags(env).dispatch;
  return value === true || value === 'true';
}
