import { notFound } from 'next/navigation';
import { getT } from '../../../../../../lib/i18n/server';
import { appRuntimeFlag } from '../../../../../../lib/appRuntime.js';
import { isUuid } from '../../../../../../lib/validate.js';
import { VideoDetail } from '../../../../_components/music/video/VideoDetail';

export async function generateMetadata() { const { t } = await getT(); return { title: t('app.music.video.title') }; }

// Open when the flag is off: work that was paid for stays reachable. Only buying again is hidden.
export default async function MusicVideoPage({ params }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  return <VideoDetail id={id} enabled={appRuntimeFlag('musicVideo')} />;
}
