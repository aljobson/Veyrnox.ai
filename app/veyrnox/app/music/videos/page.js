import { notFound } from 'next/navigation';
import { getT } from '../../../../../lib/i18n/server';
import { appRuntimeFlag } from '../../../../../lib/appRuntime.js';
import { VideosHome } from '../../../_components/music/video/VideosHome';

export async function generateMetadata() { const { t } = await getT(); return { title: t('app.music.video.home.title') }; }

export default function MusicVideosPage() {
  if (!appRuntimeFlag('musicVideo')) notFound();
  return <VideosHome />;
}
