import { productRoutes } from '../../../lib/i18n/messages/motion/productRoutes.mjs';
import { placementBriefs, placementLooks } from '../../../lib/i18n/messages/motion/placementBriefs.mjs';
import { commercialBriefs, commercialLooks, sampleCaptions } from '../../../lib/i18n/messages/motion/commercialBriefs.mjs';
import { motionTemplates, startMotion } from './motionTemplates.mjs';
import { motionQuote, motionOffers } from './motionDraft.js';

export { commercialBriefs };
export function briefLooks(brief) {
  return commercialLooks.get(brief.key) || placementLooks.get(brief.key) || [];
}

// Keep the style in the existing portable elements field. Replacing it should
// never erase imported product details, reference identity or shot instructions.
export function lookElements(project,brief,index) {
  const elements={...project.elements};
  const look=briefLooks(brief)[index];
  if(look) elements.style=look[1];
  else delete elements.style;
  return Object.keys(elements).length ? elements : undefined;
}

export function finishRatios(brief,ratio) {
  const supported=['9:16','1:1','4:5','2:3','16:9','4:3','3:4'];
  return [...new Set([brief.key==='pins-ad'?'2:3':ratio,ratio,...supported])];
}

export function finishLayout(project,ratio,stock,turnSeconds=0,brief,notes=false) {
  // Only adapt untouched example scripts for the stock reel. Never mix example
  // copy into an edited script or apply it to a customer's photos or renders.
  const captions=stock && sampleCaptions.get(brief?.key);
  const original=captions && project.scenes.every(s=>{
    const index=brief.steps.indexOf(s.step);
    return index>=0 && s.line===brief.lines[index];
  });
  // Recompose captions on the destination canvas instead of cropping the output.
  const vertical=ratio==='9:16';
  return {
    ...project, ratio, footage:stock,
    ...(stock ? {seconds:project.scenes.length===4 ? 2 : 3, brand:'Veyrnox.ai · Sample'} : {}),
    ...(turnSeconds ? {seconds:turnSeconds,transition:'cut'} : {}),
    scenes:project.scenes.map(scene=>({
      ...scene,
      ...(original ? {line:captions[brief.steps.indexOf(scene.step)]} : {}),
      ...(stock && notes && brief?.guide ? {title:brief.name.slice(0,60),line:scene.step.length<=100?scene.step:scene.step.slice(0,99)+'…'} : {}),
      ...(vertical && !scene.position ? {position:'middle'} : {}),
      ...(turnSeconds ? {camera:{move:'still'}} : {}),
    })),
  };
}

export function finishSources(brief,files,count) {
  if(!files.length || !count)return null;
  if(compareProducts(brief) || usesPresenter(brief)){
    if(files.length!==2 || count!==4 || files[0]===files[1])return null;
    const [a,b]=files;
    return usesPresenter(brief) ? [a,b,b,a] : [a,b,a,b];
  }
  if(files.length===count)return files;
  // A finished fitting and a product turn require actual views.
  if(brief.key==='fitting'||brief.key==='product-orbit')return null;
  return files.length===1 ? Array(count).fill(files[0]) : null;
}
const byKey = new Map([...commercialBriefs,...placementBriefs,...productRoutes].map(b => [b.key, b]));
export const findBrief = key => byKey.get(key);
export const shelfNames = ['featured', 'marketing', 'shop'];
export const compareProducts = brief => ['creator-compare', 'compare-ad'].includes(brief?.key);

export const usesPresenter = brief => ['creator-use','creator-ad','customer-story','story-ad'].includes(brief?.key);
export const requiresPhoto = brief => usesPresenter(brief) || compareProducts(brief) || brief?.key==='photo-ad' || brief?.requiresPhoto===true;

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
