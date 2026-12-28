import { projectShots } from '../../../lib/i18n/messages/motion/projectShots.mjs';
import { specialistPlans, specialistTreatment, storyCollections } from '../../../lib/i18n/messages/motion/specialistPlans.mjs';
import { productRoutes } from '../../../lib/i18n/messages/motion/productRoutes.mjs';
import { placementBriefs } from '../../../lib/i18n/messages/motion/placementBriefs.mjs';
import { collectionGuide, guideTitleKeys } from '../../../lib/i18n/messages/motion/collectionGuide.mjs';
import { projectFilmSeconds } from './motionMedia.mjs';
import { projects, openProject } from './motionProjects.mjs';
import { motionTemplates, startMotion } from './motionTemplates.mjs';
import { studioCards, studioPhotoPoster, studioProject } from './studioCards.mjs';
import { findBrief, commercialProject } from './commercialProjects.mjs';

const templates=new Map(motionTemplates.map(t=>[t.id,t]));
const projectsById=new Map(projects.map(p=>[p.slug,p]));
const photos=studioCards.filter(c=>['editorial','sets','products'].includes(c.group));
const kits=new Map();
for(const [key,[name,group,steps]] of projectShots){
  const record=projectsById.get(key);
  const filmSeconds=projectFilmSeconds(key);
  kits.set(key,{key,name,group,steps,subject:record.subject,template:record.template,
    ...(filmSeconds?{preview:key,filmSeconds}:{}),
    creative:true,guide:true,route:'motionProject',kind:'video'});
}
for(const plan of specialistPlans){
  const filmSeconds=projectFilmSeconds(plan.slug);
  kits.set(plan.slug,{...plan,...(filmSeconds?{preview:plan.slug,filmSeconds}:{}),key:plan.slug,creative:true,guide:true,route:'kit',kind:'video'});
}
for(const card of photos){
  const preview=studioPhotoPoster(card)?.match(/^\/motion-previews\/([a-z0-9-]+)\.jpg$/)?.[1];
  const name=card.group==='sets'?card.name+' × '+card.steps.length:card.name;
  kits.set(card.id,{...card,name,key:card.id,guide:true,route:'kit',preview});
}
export const findKit=key=>kits.get(key);

export function kitDraft(kit){
  if(kit.route==='motionProject'){
    return openProject(projectsById.get(kit.key),startMotion(templates.get(kit.template)));
  }
  if(kit.kind==='image')return studioProject(studioCards.find(c=>c.id===kit.key));
  const base=startMotion(templates.get(kit.template));
  return {...base,subject:kit.subject,ratio:kit.ratio,direction:kit.direction,footage:false,
    treatment:specialistTreatment(kit.key),
    scenes:kit.steps.map((step,i)=>({step,title:'',line:kit.lines[i],camera:{move:['push','still','pull'][i]}})),
  };
}

const editorial=ids=>photos.filter(p=>p.group==='editorial' && ids.includes(p.id));
const extra={
  photography:photos.filter(p=>p.group==='products'),
  'image-sets':photos.filter(p=>p.group==='sets'),
  accessories:editorial(['car-detail','dog-shades','black-bag','watch-detail','shadow-study','boots','sage','lake','crossing']),
  garments:editorial(['green-shirt','canvas-cap','smoked-lens','full-look','rose-cap']),
  'ugc-style':editorial(['behind-bottle','tilted-can','blue-pouch']),
};
const code=card=>'kit:'+card.id;
const distinct=values=>[...new Set(values)];
export const seriesList=[
  {id:'placements',title:guideTitleKeys.placements,items:placementBriefs.map(b=>'brief:'+b.key)},
  {id:'plans',title:guideTitleKeys.plans,items:specialistPlans.map(b=>'kit:'+b.slug)},
  ...storyCollections,
  ...collectionGuide.map(s=>({...s,items:distinct([...(extra[s.id] || []).map(code),...(s.id==='photography'?productRoutes.map(b=>'brief:'+b.key):[]),...s.items])})),
];
const seriesById=new Map(seriesList.map(s=>[s.id,s]));
export const findSeries=id=>seriesById.get(id);

function entry(token){
  const [kind,key]=token.split(':');
  const brief=kind==='brief'?findBrief(key):kind==='motion'?null:findKit(key);
  const template=templates.get(brief?.template || key);
  if(!template || (kind!=='motion' && !brief))return null;
  const project=kind==='brief'?commercialProject(brief):brief?kitDraft(brief):startMotion(template);
  return {token,project,brief,template,name:brief?.name || template.name,slug:brief?.key || '',
    poster:brief?.id && brief.guide?studioPhotoPoster(brief):null};
}

// The directory only carries reviewed IDs. Quotes stay in the live editor.
export function directoryEntries(id,query=''){
  const series=findSeries(id);
  const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const keys=series?series.items:distinct(seriesList.flatMap(s=>s.items));
  return keys.map(entry).filter(item=>item && (!terms.length || terms.every(term=>
    [item.name,item.brief?.group,item.project.subject,item.template.name,item.template.collection]
      .join(' ').toLowerCase().includes(term))));
}
