'use client';
import { useState } from 'react';
import { projects, openProject } from '../_lib/motionProjects.mjs';
import { collections, motionTemplates, startMotion } from '../_lib/motionTemplates.mjs';
import { motionQuote } from '../_lib/motionDraft.js';
import { storySkills, skillProject } from '../_lib/storySkills.mjs';
import { storyBooks, illustrated } from '../_lib/storyBooks.mjs';
import { Icon } from './Icon.js';
import { motionMedia, projectFilmSeconds } from '../_lib/motionMedia.mjs';
import { TemplatePreview } from './TemplatePreview.js';
import { StoryPoster } from './StoryPreview.js';
import { button, field, primary } from './motionControls.js';

const catalogItems=projects.map(record=>({
  record,item:motionTemplates.find(t=>t.id===record.template),
}));
const books = new Map(illustrated.map(book=>[book.slug,book]));
const groups=collections.filter(group=>catalogItems.some(row=>row.item.group===group.id));

export default function MotionProjects({say,catalog,open,stories}) {
  const [skillId,setSkillId]=useState(storySkills[0].id);
  const skill=storySkills.find(entry=>entry.id===skillId);
  const [query,setQuery]=useState('');
  const [group,setGroup]=useState('');
  const [limit,setLimit]=useState(8);
  const {live,models,loading,reload}=catalog;
  const rows=stories?catalogItems.filter(({record})=>storyBooks.includes(books.get(record.slug))):catalogItems;
  const matches=rows.map(({item,record})=>({item,record:{...record,subject:say('project.'+record.slug)}})).filter(({record,item})=>(!group || item.group===group)
    && [record.subject,item.name,item.collection,books.get(record.slug)?.title].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="my-4 rounded-2xl border border-vx-border p-4" aria-label={say('draftLibrary')}>
    {stories ? <div className="flex flex-wrap items-center gap-3 rounded-xl bg-vx-base p-3">
      <strong>{say('guidePlan')}</strong>
      <select aria-label={say('style')} className={field+' flex-1 basis-44'} value={skillId} onChange={e=>setSkillId(e.target.value)}>
        {storySkills.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <button type="button" className={primary} onClick={()=>open(skillProject(skill),skill.id,true)}>{say('guide')}</button>
    </div> : <p className="text-sm text-vx-fg-muted">{say('libraryHint')}</p>}
    <div className="my-3 flex flex-wrap items-end gap-3">
      <input type="search" className={field+' flex-1 basis-52'} maxLength={100} aria-label={say('projectFind')} placeholder={say('projectFind')}
        value={query} onChange={e=>{setLimit(8);setQuery(e.target.value);}}/>
      {!stories && <select className={field+' flex-1 basis-44'} aria-label={say('projectCategory')} value={group} onChange={e=>{setLimit(8);setGroup(e.target.value);}}>
        <option value="">{say('allProjects')}</option>
        {groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
      </select>}
      <span className="p-2 tabular-nums" role="status">{matches.length} / {rows.length}</span>
    </div>
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {matches.slice(0,limit).map(({record,item})=>{
        const book=books.get(record.slug);
        const draft=openProject(record,startMotion(item));
        const media=motionMedia(projectFilmSeconds(record.slug)?record.slug:item.id);
        const quote=live && !loading?motionQuote(models,draft):null;
        return <li className="flex flex-col gap-3 rounded-xl border border-vx-border bg-vx-base p-4 text-sm" key={record.slug}>
          {!book && <div className="relative aspect-video overflow-hidden rounded-lg">
            <TemplatePreview src={media+'.mp4'} poster={media+'.jpg'} name={record.subject}/>
          </div>}
          {book && <button type="button" className="group relative overflow-hidden rounded-lg text-start" onClick={()=>open(draft,record.slug,true)}>
            <StoryPoster book={book} />
            <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/95 to-transparent px-3 pb-3 pt-8 font-bold text-white"><Icon name="play" />{book.title}</span>
          </button>}
          <span className="text-xs text-vx-fg-muted">{item.collection} · {draft.ratio}</span>
          <strong className="flex-1">{record.subject}</strong>
          <span className="text-xs text-vx-fg-muted">{quote?.total?say('shotCost',{count:draft.scenes.length,price:quote.selected.credits}):say(loading?'checking':'priceMissing')}</span>
          <button type="button" className={button} onClick={()=>open(draft,record.slug)}>{say('editProject')}</button>
          <button type="button" className={primary} disabled={loading}
            aria-label={quote?.total?say('generateLabel',{name:record.subject,total:quote.total}):undefined}
            onClick={()=>live?open(draft,record.slug,quote?.total?quote.selected:null):reload()}>
            {quote?.total?say('projectGenerate',{total:quote.total}):say(live?'priceSettings':'priceRetry')}
          </button>
        </li>;
      })}
    </ul>
    {!matches.length && <button className={button} type="button" onClick={()=>{setQuery('');setGroup('');setLimit(8);}}>{say('reset')}</button>}
    {matches.length>limit && <button type="button" className={button+' mt-4'} onClick={()=>setLimit(limit+12)}>{say('nextProjects')}</button>}
  </section>;
}
