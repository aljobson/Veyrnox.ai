import { storySkills } from '../../../lib/i18n/messages/motion/storyPresets.mjs';
import { storyLink } from './studioShortcuts.mjs';

export { storySkills };

// An agent plan starts from a compact text brief. Full, editable shot
// directions are available separately without sending an order.
export const agentStories = storySkills.map(({id,name,sample,treatment})=>({
  id, name, brief:sample + '. ' + treatment + '.',
  href:storyLink(id),
}));
