import { getT } from '../../../../lib/i18n/server';
import { ownVoicesEnabled } from '../../../../lib/ownVoiceSource.js';
import { Main } from '../../_components/Main';
import { AppNav } from '../../_components/NavBar';
import { OwnVoiceStudio } from '../../_components/ownVoice/OwnVoiceStudio';

export async function generateMetadata() { const { t } = await getT(); return { title: t('app.myVoice.title') }; }

export default function MyVoicePage() {
  return (
    <div className="min-h-dvh bg-vx-base text-vx-fg">
      <AppNav active="audio" />
      <Main className="mx-auto max-w-5xl px-4 pb-24 pt-8 sm:px-8 sm:pt-12"><OwnVoiceStudio open={ownVoicesEnabled()} /></Main>
    </div>
  );
}
