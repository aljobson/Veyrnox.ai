import { getT } from '../../../../lib/i18n/server';
import { ClientOnlyTextToSpeechStudio } from './ClientOnlyTextToSpeechStudio';
import { ownVoicesEnabled } from '../../../../lib/ownVoiceSource.js';
import { Main } from '../../_components/Main';
import { OwnVoiceLink } from '../../_components/ownVoice/OwnVoiceLink';

export async function generateMetadata() { const { t } = await getT(); return { title: t('app.audio.speech.title') }; }

export default function TextToSpeechPage() {
  return <Main><ClientOnlyTextToSpeechStudio />{ownVoicesEnabled() && <OwnVoiceLink />}</Main>;
}
