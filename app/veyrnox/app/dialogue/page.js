import { getT } from '../../../../lib/i18n/server';
import { ClientOnlyDialogueStudio } from './ClientOnlyDialogueStudio';
import { Main } from '../../_components/Main';

export async function generateMetadata() { const { t } = await getT(); return { title: t('app.audio.dialogue.title') }; }

export default function DialoguePage() {
  return <Main><ClientOnlyDialogueStudio /></Main>;
}
