import { marks, panels, scenes, merchandise, remixes, single, remixShots, originalRemixes, originalShots, exampleName } from '../../../lib/i18n/messages/motion/cardDirections.mjs';
import { motionTemplates, startMotion } from './motionTemplates.mjs';

const base = (id, name, group, template, subject, steps=single, ratio='4:5') =>
  ({ id, name, group, template, subject, steps, ratio, kind:group==='remixes'?'video':'image' });

export const studioCards = [
  ...marks.map(([id,name,accent,subject])=>({
    ...base(id,name,'marks','mark',subject,single,'1:1'),accent,title:exampleName,
  })),
  ...panels.map(([id,name,title,detail,subject])=>({
    ...base(id,name,'panels','overlay',subject,single,'16:9'),title,detail,
  })),
  ...scenes.map(([id,name,template,subject])=>base(id,name,'editorial',template,subject)),
  ...[false,true].flatMap(set=>merchandise.map(([id,name,template,subject,detail,place])=>
    base((set?'set-':'shot-')+id,name,set?'sets':'products',template,subject,
      set ? ['Front view on a neutral seamless sweep.', 'Macro view of the '+detail+'.', 'Natural lifestyle composition '+place+'.']
        : ['Three-quarter hero view with clear detail on the '+detail+'.'],'1:1'))),
  ...remixes.map(([id,name,template,subject])=>({
    ...base(id,name,'remixes',template,subject,remixShots[id],'9:16'),
    alternative:{ subject:originalRemixes.find(item=>item[0]===id)[3], steps:originalShots[id] },
  })),
];

export function studioProject(card, subject=card.subject) {
  const template=motionTemplates.find(entry=>entry.id===card.template);
  const start=startMotion(template);
  const mark=card.group==='marks';
  return {
    ...start, subject:subject.trim().slice(0,160) || card.subject, ratio:card.ratio, footage:false,
    direction:mark ? 'Design an original minimal symbol with clear negative space on a plain field. No lettering.'
      : card.group==='panels' ? 'Create a background plate. Leave space for a foreground display and a presenter.'
      : 'Preserve the same subject, proportions and materials. Use natural detail and soft directional light.',
    treatment:mark?'singleArtwork':'realFrame',
    scenes:card.steps.map((step,i)=>({...start.scenes[i],title:card.name,line:'',step})),
  };
}
