import { caseText, imageTools, videoTools, storyMedia } from '../../../lib/i18n/messages/motion/useCases.mjs';
import { storySkills, skillProject } from './storySkills.mjs';
import { looks, storyLink } from './studioShortcuts.mjs';
import { directoryEntries, seriesList } from './projectKits.mjs';
import { projectPrice } from './commercialProjects.mjs';
import { motionMedia, remixMedia } from './motionMedia.mjs';
import { designs } from './designFormats.mjs';
import { mockups } from './motionMockups.mjs';
import { artDirections } from './motionArt.mjs';
import { studioCards, studioPhotoPoster } from './studioCards.mjs';

const effects = new Set(['recast','effects','trending-effects','transitions','camera','mimic','persona','art']);
const primary = ['placements','commercial','product-showcase','social','illustrated-shorts','close-detail','everyday','playful','short-stories','lessons','keepsakes'];
const editor = params => '/app/templates?' + new URLSearchParams(params) + '#motion-templates';
const media = id => ({poster:motionMedia(id)+'.jpg',video:motionMedia(id)+'.mp4', sample:true});

export function buildUseCases(section, presets, models, say, labels = caseText) {
  const groups = new Map();
  const add = (id, title, card) => {
    if (!groups.has(id)) groups.set(id,{id,title,items:[]});
    groups.get(id).items.push(card);
  };
  const photos = section === 'image-use-cases';
  const video = section === 'use-cases';
  const clips = section === 'video-effects';
  if (video || photos) {
    const tools = video ? videoTools : imageTools;
    for (const [name, preview, route] of tools) {
      const href = route.startsWith('/') ? route : '/app/create?workflow=video&finish=1&filmTool='+route;
      const id = video ? 'videoTools' : 'imageTools';
      add(id,labels[id],{name, href, ...media(preview), video:video ? media(preview).video : null});
    }
  }
  if (video) {
    for (const skill of storySkills) {
      const project=skillProject(skill);
      add('skills',labels.skills,{name:skill.name,href:storyLink(skill.id),keywords:labels.skill,
        ...media(storyMedia[skill.id] || project.template),price:projectPrice(models,project,null).total});
    }
  }
  if (photos || section === 'photo-effects') {
    artDirections.forEach(({group},index)=>{
      const tool = ['Product','Retouch','Design'].includes(group);
      if (tool !== photos) return;
      const motion=looks[index];
      const id = photos ? 'imageTools' : 'art-'+group;
      add(id,photos ? labels.imageTools : say('artGroup'+group),{
        name:say('artName'+index),poster:motionMedia(motion)+'.jpg',sample:true,
        href:editor({motion,desk:'art',look:index}),
      });
    });
  }
  if (photos) {
    for (const design of designs) {
      add('artboards',labels.artboards,{name:design.label,design:design.id,poster:motionMedia('poster')+'.jpg',href:editor({artboard:design.id})});
    }
    for (const product of mockups) {
      add('mockups',labels.mockups,{name:say('mock'+product),product,poster:motionMedia('mockup')+'.jpg',href:editor({motion:'mockup',desk:'mock',surface:product})});
    }
  }
  if (clips || photos) {
    for (const card of studioCards) {
      if (!(clips ? card.group==='remixes' : ['marks','panels'].includes(card.group))) continue;
      const preview=remixMedia(card.id);
      add(card.group,labels[card.group],{name:card.name,poster:preview?.poster || studioPhotoPoster(card),
        video:preview?.src || null, artwork:photos ? card.id : null, sample:!photos && !preview, href:editor({studioCard:card.id})});
    }
  }
  if (clips || section==='photo-effects') {
    for (const p of presets) {
      if (Boolean(p.photo)===clips) continue;
      const title=p.category || labels.other;
      add('preset-'+title.toLowerCase().replace(/[^a-z0-9]+/g,'-'),title,{
        name:p.name,video:p.video,poster:p.poster,href:'/presets/'+p.id,
      });
    }
  }
  if (section!=='photo-effects') {
    const list=directoryEntries('');
    const order=primary.map(id=>seriesList.find(s=>s.id===id)).filter(Boolean);
    const memberships = new Map();
    for (const s of [...order,...seriesList]) for(const token of s.items) {
      if(!memberships.has(token)) memberships.set(token,new Set());
      memberships.get(token).add(s);
    }
    for (const {token,project,brief,name,slug,poster} of list) {
      const image=brief?.kind==='image';
      if (photos !== image) continue;
      const shelves=[...memberships.get(token)];
      const fx=shelves.find(s=>effects.has(s.id));
      if (!image && Boolean(fx)!==clips) continue;
      const group=fx || shelves[0];
      const id=group.id;
      const href=editor({series:id,[brief?.route || (brief?'brief':'motion')]:slug || project.template});
      const preview=media(brief?.preview || project.template);
      const price=projectPrice(models,project,brief).total;
      add(id,labels[id] || group.name || say(group.title),{name,href,price,
        keywords:shelves.map(s=>s.name || say(s.title)).join(' '),
        poster:poster || preview.poster,video:image ? null : preview.video,sample:!brief?.filmSeconds});
    }
  }
  if (video) {
    const top=['videoTools','placements','commercial','product-showcase','social','skills','illustrated-shorts','close-detail'];
    return [...top.map(id=>groups.get(id)).filter(Boolean), ...[...groups.values()].filter(group=>!top.includes(group.id))];
  }
  return [...groups.values()];
}
