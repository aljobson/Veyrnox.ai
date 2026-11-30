import { notFound } from 'next/navigation';
import { getT } from '../../../../../../lib/i18n/server';
import { appRuntimeFlag } from '../../../../../../lib/appRuntime.js';
import { musicUiEnabled } from '../../../../../../lib/musicBackend.js';
import { isUuid } from '../../../../../../lib/validate.js';
import { MusicVideoLoader } from '../../../../_components/music/video/MusicVideoLoader';

// The list, the form and one video share this route and load in the browser only: every page route has its own copy
// of the Worker's manifests, and the Worker has a size budget (scripts/check-worker-size.mjs).
const viewOf = ([first, ...rest] = []) => {
  if (rest.length) return null;
  if (!first) return 'home';
  return first === 'new' ? 'new' : isUuid(first) ? 'video' : null;
};
const TITLES = { home: 'app.music.video.home.title', new: 'app.music.video.new.title', video: 'app.music.video.title' };

export async function generateMetadata({ params }) {
  const { path } = await params;
  const { t } = await getT();
  return { title: t(TITLES[viewOf(path)] || TITLES.home) };
}

export default async function MusicVideosPage({ params, searchParams }) {
  const { path } = await params;
  const { song } = await searchParams;
  const view = viewOf(path);
  const enabled = appRuntimeFlag('musicVideo') && musicUiEnabled();
  // One video stays open when the flag is off: work that was paid for stays reachable. Only buying is hidden.
  if (!view || (!enabled && view !== 'video')) notFound();
  return <MusicVideoLoader view={view} id={view === 'video' ? path[0] : null} enabled={enabled} initialSong={typeof song === 'string' && isUuid(song) ? song : null} />;
}
