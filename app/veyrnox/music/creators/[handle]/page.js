import { MusicPublicProfile } from '../../../_components/music/MusicPublicProfile';
import { Main } from '../../../_components/Main';
import { getT } from '../../../../../lib/i18n/server';
import { musicPageMetadata } from '../../../_lib/musicPageMetadata';
import { readPublicProfile, creatorPageTitle } from '../../../../../lib/musicPublicPages.js';
import { musicAlbumsEnabled } from '../../../../../lib/musicBackend.js';

// Its own title, canonical and og:url, not the home page's (UAT F-1). An emptied profile reads as missing, so it gets
// the same generic title and noindex as an unknown handle (UAT C-8).
export async function generateMetadata({ params }) {
  const { handle } = await params;
  const { locale, t } = await getT();
  return musicPageMetadata({ locale, t, path: `/music/creators/${encodeURIComponent(handle)}`, fallback: t('music.meta.creator'), read: (key, cfg) => readPublicProfile(key, cfg, undefined, { albums: musicAlbumsEnabled() }), key: handle, titleOf: creatorPageTitle });
}
export default async function PublicCreatorPage({ params }) { const { handle } = await params; return <Main><MusicPublicProfile handle={handle} /></Main>; }
