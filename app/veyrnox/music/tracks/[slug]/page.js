import { MusicPublicTrack } from '../../../_components/music/MusicPublicTrack';
import { Main } from '../../../_components/Main';
import { getT } from '../../../../../lib/i18n/server';
import { musicPageMetadata } from '../../../_lib/musicPageMetadata';
import { readPublishedTrack, trackPageTitle } from '../../../../../lib/musicPublicPages.js';

// Its own title, canonical and og:url, not the home page's (UAT F-1).
export async function generateMetadata({ params }) {
  const { slug } = await params;
  const { locale, t } = await getT();
  return musicPageMetadata({ locale, t, path: `/music/tracks/${encodeURIComponent(slug)}`, fallback: t('music.track.eyebrow'), read: readPublishedTrack, key: slug, titleOf: trackPageTitle });
}
export default async function PublicTrackPage({ params }) { const { slug } = await params; return <Main><MusicPublicTrack slug={slug} /></Main>; }
