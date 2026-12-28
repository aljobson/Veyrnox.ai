import { commercialBriefs } from '../../../lib/i18n/messages/motion/commercialBriefs.mjs';
import { motionTemplates, startMotion } from './motionTemplates.mjs';
import { motionQuote, motionOffers } from './motionDraft.js';

export { commercialBriefs };
const byKey = new Map(commercialBriefs.map(b => [b.key, b]));
export const findBrief = key => byKey.get(key);
export const shelfNames = ['featured', 'marketing', 'shop'];
export const compareProducts = brief => ['creator-compare', 'compare-ad'].includes(brief?.key);

export const usesPresenter = brief => ['creator-use','creator-ad','customer-story','story-ad'].includes(brief?.key);
export const requiresPhoto = brief => usesPresenter(brief) || compareProducts(brief) || brief?.key==='photo-ad';

export function commercialProject(brief) {
  const item = motionTemplates.find(t => t.id === brief.template);
  const { ratio, subject, steps, lines } = brief;
  const direction = usesPresenter(brief)
    ? 'Use only the subject of the assigned photo. Match the original lighting and appearance. Do not invent statements, results or endorsements.'
    : [
    'Match the supplied reference exactly. Keep materials, dimensions and colour consistent. Leave room for separately edited copy. Do not invent claims.',
    compareProducts(brief) ? 'Use identical framing, light, lens and scale for both items. Show the assigned reference alone in each shot.' : '',
    brief.key === 'supplement-spot' ? 'Packaging only. No consumption, health or performance claims.' : '',
    brief.key === 'product-orbit' ? 'Turn the product clockwise around a fixed vertical axis. Keep its silhouette and details stable.' : '',
  ].filter(Boolean).join(' ');
  return {
    ...startMotion(item), ratio, subject, direction, footage:false,
    scenes:steps.map((step,i)=>({
      step, line:lines?.[i] || '', title:'',
      camera:{move:compareProducts(brief) ? 'still' : ['push','right','still','pull'][i]},
    })),
  };
}

// Use the native two-image route for fittings, even before either image is chosen.
export function fittingOffers(models, project) {
  const lists=project.scenes.map((_,i)=>motionOffers(models,project,i,'image',true,true));
  return (lists[0] || []).filter(offer=>lists.every(list=>list.some(item=>
    item.id===offer.id && item.credits===offer.credits)));
}

export function projectPrice(models, project, brief) {
  if (brief?.key !== 'fitting') return motionQuote(models,project,0,brief?.kind || 'video', requiresPhoto(brief));
  const selected=fittingOffers(models,project)[0];
  return {selected,total:selected ? selected.credits*project.scenes.length : null};
}

export function selectedAngles(project, excluded) {
  const scenes=project.scenes.filter((_,i)=>!excluded.includes(i));
  return scenes.length ? {...project,scenes} : null;
}

export function matchedReferences(first, second, presenter=false) {
  if (!first?.id || !second?.id || first.id===second.id) return null;
  return presenter ? [first.id,second.id,second.id,first.id] : [first.id,second.id,first.id,second.id];
}

export function splitScript(text) {
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  return lines.length===4 && lines.every(line=>line.length<=100) ? lines : null;
}
