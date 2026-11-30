import { notFound } from 'next/navigation';
import { getT } from '../../../../../../lib/i18n/server';
import { appRuntimeFlag } from '../../../../../../lib/appRuntime.js';
import { isUuid } from '../../../../../../lib/validate.js';
import { VideoNew } from '../../../../_components/music/video/VideoNew';

export async function generateMetadata() { const { t } = await getT(); return { title: t('app.music.video.new.title') }; }

export default async function NewMusicVideoPage({ searchParams }) {
  if (!appRuntimeFlag('musicVideo')) notFound();
  const { song } = await searchParams;
  return <VideoNew initialSong={typeof song === 'string' && isUuid(song) ? song : null} />;
}
