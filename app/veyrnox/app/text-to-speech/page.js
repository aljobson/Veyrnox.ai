import { ClientOnlyTextToSpeechStudio } from './ClientOnlyTextToSpeechStudio';
import { ownVoicesEnabled } from '../../../../lib/ownVoiceSource.js';
import { Main } from '../../_components/Main';
import { OwnVoiceLink } from '../../_components/ownVoice/OwnVoiceLink';

export default function TextToSpeechPage() {
  return <Main><ClientOnlyTextToSpeechStudio />{ownVoicesEnabled() && <OwnVoiceLink />}</Main>;
}
