'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { motionText } from '../_lib/motionText.js';
import { openProject, projects } from '../_lib/motionProjects.mjs';
import { motionTemplates, startMotion } from '../_lib/motionTemplates.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { premieres } from '../_lib/storyBooks.mjs';
import { commercialBriefs, commercialProject, projectPrice, shelfNames } from '../_lib/commercialProjects.mjs';
import { StoryPoster } from './StoryPreview.js';
import { TemplatePreview } from './TemplatePreview.js';
import { button, field } from './motionControls.js';

const library = [
  ...premieres.map(book=>({book, record:projects.find(p=>p.slug===book.slug), name:book.title, shelf:'featured', key:book.slug})),
  ...commercialBriefs.map(brief=>({brief, name:brief.name, shelf:brief.shelf, key:brief.key})),
];

function ShelfCard({entry, say, catalog, open}) {
  const {name,book,record,brief,key,shelf}=entry;
  const {live,loading,models}=catalog;
  const project=record ? openProject({...record,subject:say('project.'+key)},
    startMotion(motionTemplates.find(t=>t.id===record.template))) : commercialProject(brief);
  const base=motionMedia(project.template);
  const quote=live && !loading ? projectPrice(models,project,brief) : null;
  const label=quote?.total ? say('generateTotal',{total:quote.total}) : say(loading?'checking':'priceSettings');
  const href={pathname:'/app/templates', query:{showcase:shelf,[record?'motionProject':'brief']:key}, hash:'motion-templates'};
  const style='flex min-h-11 w-full items-center justify-center rounded-xl bg-vx-accent/10 px-2 text-sm font-bold text-vx-accent hover:bg-vx-accent/20';
  const action=()=>open(project,key);
  const poster=book && <StoryPoster book={book} index={book.key==='globe'?1:2}/>;
  return <li className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-vx-border bg-vx-panel">
    <div className="relative aspect-[8/7] overflow-hidden bg-vx-base">
      {book ? (open ? <button type="button" className="block size-full" aria-label={name} onClick={action}>{poster}</button>
        : <Link href={href} prefetch={false} aria-label={name} className="block size-full">{poster}</Link>)
        : <TemplatePreview src={base+'.mp4'} poster={base+'.jpg'} name={name}/>}
      <span className="pointer-events-none absolute start-2 top-2 rounded-full bg-black/65 px-2 py-1 text-xs font-medium text-white">
        {project.ratio} · {say(brief?.kind || 'video')}
      </span>
    </div>
    <div className="flex flex-1 flex-col gap-2 p-3">
      <strong className="flex-1 text-balance text-sm">{name}</strong>
      <span className="text-xs text-vx-fg-muted">{quote?.total ?
        say('shotCost',{count:project.scenes.length,price:quote.selected.credits}) : say(loading?'checking':'priceMissing')}</span>
      {open ? <button className={style} type="button" onClick={action} aria-label={name+' · '+label}>{label}</button> :
        <Link className={style} href={href} prefetch={false} aria-label={name+' · '+label}>{label}</Link>}
    </div>
  </li>;
}

export function StudioShelf({shelf, catalog, open}) {
  const {t}=useI18n();
  const say=motionText(t);
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(open ? 8 : 6);
  const entries=library.filter(row=>row.shelf===shelf);
  const matches=entries.filter(({name,record,brief})=>
    [name,record?.subject,brief?.subject].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const title=say('goal'+shelf);
  return <section aria-label={title} className="my-5 min-w-0">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-lg font-bold">{title}</h3>
      <label className="flex min-w-0 items-center gap-3 text-xs tabular-nums text-vx-fg-muted">
        <input type="search" aria-label={say('projectFind')} placeholder={say('projectFind')} maxLength={90}
          className={field+' max-w-56'} value={query} onChange={e=>{setQuery(e.target.value);setLimit(8);}}/>
        <span role="status" className="whitespace-nowrap">{matches.length} / {entries.length}</span>
      </label>
    </div>
    <ul className={'grid grid-cols-2 gap-3 sm:grid-cols-3 '+(open?'xl:grid-cols-4':'xl:grid-cols-6')}>
      {matches.slice(0,limit).map(entry=><ShelfCard key={entry.key} entry={entry} catalog={catalog} say={say} open={open}/>)}
    </ul>
    {!matches.length && <button type="button" className={button} onClick={()=>setQuery('')}>{say('reset')}</button>}
    {limit<matches.length && <button type="button" className={button+' mt-3'} onClick={()=>setLimit(n=>n+12)}>{say('more')}</button>}
  </section>;
}

export default function HomeShowcase({models,live}) {
  const {t}=useI18n();
  const say=motionText(t);
  const [shelf,setShelf]=useState('featured');
  return <div className="mt-6 min-w-0">
    <div role="group" aria-label={say('studioQuick')} className="flex flex-wrap gap-2">
      {shelfNames.map(id=><button type="button" key={id} className={button+' aria-pressed:border-vx-accent aria-pressed:text-vx-accent'}
        aria-pressed={id===shelf} onClick={()=>setShelf(id)}>{say('goal'+id)}</button>)}
    </div>
    <StudioShelf key={shelf} shelf={shelf} catalog={{models,live}}/>
  </div>;
}
