import { getStoredUserId } from '../../lib/authClient.js';
import { motionConcepts } from '../../../lib/i18n/messages/motion/en.mjs';

export { storyLink } from './studioShortcuts.mjs';
export { agentStories } from './storyPresets.mjs';

// Carry only the user's reviewed text across routes, never media or approval.
const key = 'vx:motion-brief:v1';

export function agentBrief(project) {
  return [project.subject.trim() || motionConcepts[project.template], project.direction, ...project.scenes.map((scene, i) => (i + 1) + '. ' + scene.step)]
    .filter(Boolean).join('\n');
}

export function saveAgentBrief(brief, aspect) {
  try {
    const owner = getStoredUserId();
    if (!owner || brief.trim().length < 3 || brief.length > 500) return false;
    sessionStorage.setItem(key, JSON.stringify({ owner, brief, aspect, at: Date.now() }));
    return true;
  } catch { return false; }
}

export function takeAgentBrief() {
  try {
    if (new URLSearchParams(location.search).get('from') !== 'motion') return;
    const data = JSON.parse(sessionStorage.getItem(key));
    sessionStorage.removeItem(key);
    if (!data?.owner || data.owner !== getStoredUserId() || typeof data.brief !== 'string'
      || data.brief.length > 500 || data.brief.trim().length < 3 || !Number.isFinite(data.at)
      || data.at > Date.now() || Date.now() - data.at > 600000 || !['9:16', '16:9', '1:1'].includes(data.aspect)) return;
    return data;
  } catch { return; }
}
