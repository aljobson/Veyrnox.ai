import { redirect } from 'next/navigation';
import { getT } from '../../../../../lib/i18n/server';
import { appRuntimeFlag } from '../../../../../lib/appRuntime.js';
import { musicUiEnabled, ownAudioOpen } from '../../../../../lib/musicBackend.js';
import { isUuid } from '../../../../../lib/validate.js';
import { MusicPageMissing, MusicVideoLoader } from '../../../_components/music/MusicPreviewShell';

// /app/music sends to Create. The music video pages (/app/music/videos...) share its route and load in the browser only:
// every page route carries about 90 KiB of manifest, and the Worker has a size budget (scripts/check-worker-size.mjs).
// Every other Music page has its own folder, which wins over this one.
const viewOf = ([area, first, ...rest] = []) => {
  if (area !== 'videos' || rest.length) return null;
  if (!first) return 'home';
  return first === 'new' ? 'new' : isUuid(first) ? 'video' : null;
};
const TITLES = { home: 'app.music.video.home.title', new: 'app.music.video.new.title', video: 'app.music.video.title' };

export async function generateMetadata({ params }) {
  const { path } = await params;
  const view = viewOf(path);
  if (!view) return {};
  const { t } = await getT();
  return { title: t(TITLES[view]) };
}

export default async function MusicPage({ params, searchParams }) {
  const { path } = await params;
  if (!path?.length) redirect('/app/music/create');
  const { song } = await searchParams;
  if (path[0] === 'video' && viewOf(['videos', ...path.slice(1)])) {
    const keep = typeof song === 'string' && isUuid(song) ? `?song=${song}` : '';
    redirect(['/app/music/videos', path[1]].filter(Boolean).join('/') + keep);
  }
  const view = viewOf(path);
  // Local development is the product workbench: keep the complete flow visible
  // even when deployment bindings are unavailable. Production still fails closed
  // behind both rollout gates.
  const enabled = process.env.NODE_ENV !== 'production' || (appRuntimeFlag('musicVideo') && musicUiEnabled());
  // One video stays open when the flag is off: work that was paid for stays reachable. Only buying is hidden.
  if (!view || (!enabled && view !== 'video')) return <MusicPageMissing />;
  // Lyric captions stay off until a timing source can follow sung words: whisper-tiny matched none on staging (2026-12-06).
  return <MusicVideoLoader view={view} id={view === 'video' ? path[1] : null} enabled={enabled} initialSong={typeof song === 'string' && isUuid(song) ? song : null} beats={appRuntimeFlag('musicVideoBeats')} speech={appRuntimeFlag('musicVideoCaptions')} ownAudio={ownAudioOpen()} models={appRuntimeFlag('musicVideoModels')} />;
}
