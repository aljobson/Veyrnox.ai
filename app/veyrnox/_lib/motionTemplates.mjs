import { motionConcepts, packs } from '../../../lib/i18n/messages/motion/en.mjs';
import { productLink } from './motionProducts.mjs';
import { validateSubtitleCues } from './subtitleTranscript.js';
export const collections = packs.map(([id, name]) => ({ id, name }));
export const motionTemplates = packs.flatMap(([group, collection, layout, ratio, steps, entries]) =>
  entries.map(([id, name, headline, direction], index) => ({
    id, name, headline, direction, group, collection, layout, ratio, steps: steps.split('|'), index,
  })));

export const palette = ['#55f2d6', '#b99aff', '#f1c75b', '#ff9678', '#91e8ff', '#f99dc8'];
export const formats = { '9:16': [720, 1280], '1:1': [1080, 1080], '16:9': [1280, 720] };
export const sceneLengths = [2, 3, 4, 5, 6, 8, 10];

export function startMotion(template) {
  return {
    version: 1, template: template.id, ratio: template.ratio,
    accent: palette[template.index % palette.length], brand: 'Veyrnox.ai',
    subject: '', direction: template.direction, seconds: 3, footage: true,
    scenes: template.steps.map((step, index) => ({
      title: [template.headline, template.name, 'Veyrnox.ai'][index], line: '', step,
    })),
  };
}

// Project files are data only. Never hydrate a file URL, HTML, model ID or price.
export function readMotion(value) {
  const template = motionTemplates.find(item => item.id === value?.template);
  const valid = (text, limit) => typeof text === 'string' && text.length <= limit;
  if (!template || value.version !== 1 || typeof value.ratio !== 'string' || !Object.hasOwn(formats, value.ratio)
    || typeof value.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.accent) || !sceneLengths.includes(value.seconds)
    || !valid(value.brand, 32) || !valid(value.subject, 160) || !valid(value.direction, 600)
    || !Array.isArray(value.scenes) || !value.scenes.length || value.scenes.length > 8
    || !value.scenes.every(scene => valid(scene?.title, 60) && valid(scene.line, 100) && valid(scene.step, 200))) return null;
  const { ratio, accent, brand, subject, direction, seconds } = value;
  const elements = {};
  for (const elementType of ['person','place','prop','style']) {
    const detail = value.elements?.[elementType];
    if (detail !== undefined && !valid(detail,100)) return null;
    if (detail) elements[elementType] = detail;
  }
  const cues = value.cues;
  const words = value.words;
  if (words !== undefined && (!cues?.length || !Array.isArray(words) || words.length > 3000 ||
    !words.every((word,i) => valid(word?.text,100) && Number.isFinite(word.start) && Number.isFinite(word.end)
      && word.start >= (words[i-1]?.end ?? 0) && word.end > word.start && word.end <= seconds*value.scenes.length))) return null;
  if (cues !== undefined && (!Array.isArray(cues) || cues.length > 80 || !cues.every(cue =>
    valid(cue?.text,500) && ['number','string'].includes(typeof cue.start) && ['number','string'].includes(typeof cue.end))
    || (cues.length && !validateSubtitleCues(cues,seconds*value.scenes.length).ok))) return null;
  return { version: 1, template: template.id, ratio, accent, brand, subject, direction, seconds, footage: value.footage === true,
    ...(words?.length ? { words:words.map(({start,end,text})=>({start,end,text})), wordMode:value.wordMode===true } : {}),
    ...(cues ? { cues:cues.map(({start,end,text})=>({start:Number(start),end:Number(end),text})) } : {}),
    ...(Number.isInteger(value.captionTop) && value.captionTop>=0 && value.captionTop<=81 ? {captionTop:value.captionTop} : {}),
    ...(value.coverBand === true ? {coverBand:true} : {}),
    ...(value.burn !== undefined ? {burn:value.burn !== false} : {}),
    ...(valid(value.product?.sku,80) ? { product:{sku:value.product.sku,url:productLink(value.product.url)} } : {}),
    ...(Object.keys(elements).length ? {elements} : {}),
    ...(['fade','cut','wipe'].includes(value.transition) ? {transition:value.transition} : {}),
    scenes: value.scenes.map(({ title, line, step, zoom, horizontal, vertical, position }) => ({
      title, line, step,
      ...(Number.isInteger(zoom) && zoom>=100 && zoom<=250 ? {zoom} : {}),
      ...(Number.isInteger(horizontal) && horizontal>=0 && horizontal<=100 ? {horizontal} : {}),
      ...(Number.isInteger(vertical) && vertical>=0 && vertical<=100 ? {vertical} : {}),
      ...(['upper','middle','lower'].includes(position) ? {position} : {}),
    })) };
}

export function shotPrompt(project, index, kind = 'video', garment = false) {
  const scene = project.scenes[index];
  const details = Object.entries(project.elements || {}).filter(([,text])=>text.trim())
    .map(([elementType,text])=>elementType + ': ' + text.trim()).join('. ');
  if (garment) return [
    'Image 1 is the adult wearer. Image 2 is the garment reference. Photograph the same adult wearing that garment over appropriate base clothing.',
    'Keep the face, hair, proportions and skin tone consistent. Preserve the material, construction, colour and pattern of the garment. Natural folds, full coverage, no added text.',
    project.subject.trim(), project.direction.trim(), details, scene.step.trim(),
  ].filter(Boolean).join(' ');
  return [project.subject.trim() || motionConcepts[project.template], project.direction.trim(), details,
    scene.step.trim() && 'This scene only — ' + scene.step.trim(),
    kind === 'image' ? 'Photoreal still photograph. One composition, no captions or logos. Leave room for titles.'
      : 'Photoreal live action. Film one continuous shot. Leave room for titles. No captions, added logos or music.']
    .filter(Boolean).map(text => /[.!?]$/.test(text) ? text : text + '.').join(' ');
}

export function findMotion(group, query) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return motionTemplates.filter(item => {
    if (group && group !== item.group) return false;
    const text = [item.name, item.headline, item.collection, item.direction, motionConcepts[item.id], ...item.steps].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  });
}
