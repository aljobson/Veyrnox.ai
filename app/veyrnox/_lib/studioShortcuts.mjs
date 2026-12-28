import { artDirections } from './motionArt.mjs';
import { mockups } from './motionMockups.mjs';

// Links only open a fresh draft. No source file or prompt leaves Create.
export const studioShortcuts = [
  { key: 'productSet', card: 'set-optics' },
  { key: 'productShot', card: 'shot-optics' },
  { key: 'tryOn', motion: 'fit-check', tool: 'fit' },
  { key: 'stageProduct', motion: 'packshot', tool: 'art', treatment: 3 },
  { key: 'cleanProduct', motion: 'packshot', tool: 'art', treatment: 6 },
  { key: 'shotVersions', motion: 'first-light', tool: 'versions' },
].map(entry => ({
  ...entry,
  href: '/app/templates?' + (entry.card ? 'studioCard=' + entry.card
    : 'motion=' + entry.motion + '&desk=' + entry.key) + '#motion-templates',
}));

export function studioShortcut(params) {
  const desk = params.get('desk');
  const motion = params.get('motion');
  if (motion === 'mockup' && desk === 'mock' && mockups.includes(params.get('surface'))) {
    return { tool: 'mock', treatment: params.get('surface') };
  }
  if (desk === 'art' && /^(0|[1-9][0-9]?)$/.test(params.get('look'))) {
    const treatment = Number(params.get('look'));
    if (artDirections[treatment]) return { tool: 'art', treatment };
  }
  return studioShortcuts.find(entry => entry.motion && entry.motion === params.get('motion')
    && entry.key === params.get('desk'));
}

// Direct links share only a preset identifier. No account data or draft text.
export function storyLink(skillId) {
  const params = new URLSearchParams({collection:'stories'});
  if (skillId) params.set('storySkill',skillId);
  else params.set('stories','1');
  return '/app/templates?' + params.toString() + '#motion-templates';
}
