import { MusicPreviewShell } from '../../_components/music/MusicPreviewShell';
import { cookies } from 'next/headers';
import { MUSIC_PREVIEW_FLAG } from '../../_lib/music/previewStore';
import { getT } from '../../../../lib/i18n/server';
import { appRuntimeFlag } from '../../../../lib/appRuntime.js';
import { OneCreateBoxProvider } from '../../_components/OneCreateBoxFlag';
import { musicBeatEditorEnabled, musicLibraryEnabled, musicUiEnabled } from '../../../../lib/musicBackend.js';

export async function generateMetadata() {
  const { t } = await getT();
  return {
    title: { default: t('music.meta.preview'), template: t('music.meta.template') },
    description: t('music.meta.previewDescription'),
    robots: { index: false, follow: false },
  };
}

export default async function MusicLayout({ children }) {
  const serverMode = musicUiEnabled();
  const libraryMode = serverMode && musicLibraryEnabled();
  const videosMode = process.env.NODE_ENV !== 'production' || (serverMode && appRuntimeFlag('musicVideo'));
  const editorMode = serverMode && musicBeatEditorEnabled();
  const initialEnabled = serverMode || (process.env.NODE_ENV === 'development'
    && (await cookies()).get(MUSIC_PREVIEW_FLAG)?.value === '1');
  return <OneCreateBoxProvider enabled={appRuntimeFlag('oneCreateBox')}><MusicPreviewShell initialEnabled={initialEnabled} serverMode={serverMode} libraryMode={libraryMode} videosMode={videosMode} editorMode={editorMode}>{children}</MusicPreviewShell></OneCreateBoxProvider>;
}
