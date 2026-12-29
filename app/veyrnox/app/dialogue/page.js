import { ClientOnlyDialogueStudio } from './ClientOnlyDialogueStudio';
import { Main } from '../../_components/Main';

export const metadata = { title: 'Dialogue studio' };

export default function DialoguePage() {
  return <Main><ClientOnlyDialogueStudio /></Main>;
}
