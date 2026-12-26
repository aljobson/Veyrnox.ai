'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { deskCopy } from '../../../lib/i18n/messages/motion/createDesk.mjs';
import { JOBS_CHANGED_EVENT, readJobHistory } from '../_lib/jobHistory';
import { readGenerationReplay } from '../_lib/generationReplay.mjs';
import { replayHref } from '../_lib/libraryRetry.mjs';
import { button, field } from './motionControls';

const chip = button + ' aria-pressed:border-vx-accent aria-pressed:text-vx-accent';
const views = ['current','recent'];
const styles = ['grid','list'];

export default function CreateDesk({ state, onExample }) {
  const { t, typed:prompt, model, models, promptLimit } = state;
  const say = key => tOr(t, 'app.workflow.desk.' + key, deskCopy[key]);
  const [view, setView] = useState('current');
  const [layout, setLayout] = useState('grid');
  const [kind, setKind] = useState('all');
  const [query, setQuery] = useState('');
  const [ideas, setIdeas] = useState([]);
  const [history, setHistory] = useState([]);
  const [limit, setLimit] = useState(6);
  useEffect(() => {
    if (view !== 'recent') return;
    const reload = () => setHistory(readJobHistory().map(entry => {
      const offer = models.find(item => item.id === entry.model_id);
      let href = null;
      try {
        if (offer && !offer.gated) href = replayHref(entry.job_id, readGenerationReplay(entry.job_id));
      } catch { /* Display the cached label even when replay is unavailable. */ }
      const submitted = new Date(entry.submitted_at);
      const date = Number.isFinite(entry.submitted_at) && Number.isFinite(submitted.getTime())
        ? submitted.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}) : '';
      const title = [entry.name,entry.prompt].find(value => typeof value === 'string' && value.trim());
      return { id:entry.job_id, kind:offer?.kind, name:offer?.name?.trim(), href, text:title || date };
    }).filter(row => row.text || row.name || row.href));
    reload();
    window.addEventListener('storage',reload);
    window.addEventListener(JOBS_CHANGED_EVENT,reload);
    return () => {
      window.removeEventListener('storage',reload);
      window.removeEventListener(JOBS_CHANGED_EVENT,reload);
    };
  }, [view, models]);
  const current = view === 'current';
  const rows = current ? ideas : history;
  const kinds = ['all', ...['image','video','audio'].filter(id=>rows.some(row=>row.kind===id))];
  const selectedKind = kinds.includes(kind) ? kind : 'all';
  const matches = rows.filter(row => (selectedKind === 'all' || selectedKind === row.kind) &&
    [row.name,row.text].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  function reset() { setLimit(6); setKind('all'); setQuery(''); }
  const value = prompt?.trim() || '';
  const duplicate = ideas.some(row => row.text === value && row.kind === model?.kind);
  const starters = model?.kind === 'audio' ? ['sound'] : ['light','scene','product',...(model?.kind === 'video' ? ['camera'] : [])];
  function promptButton(line) {
    const next = value ? prompt.trimEnd() + '\n' + line : line;
    return <button type="button" className={button} disabled={!model?.takesPrompt || next.length > promptLimit || value === line}
      onClick={() => onExample(next)}>{say(value ? 'append' : 'apply')}</button>;
  }
  return <details className="space-y-3 text-sm" data-testid="create-desk">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold">{say('title')}</summary>
    <div className="flex flex-wrap gap-2">
      {views.map(id => <button type="button" className={chip} key={id} aria-pressed={view === id}
        onClick={() => { reset(); setView(id); }}>{say(id)}</button>)}
    </div>
    {current && model?.takesPrompt && <>
      <p className="text-xs text-vx-fg-muted">{say('note')}</p>
      <button type="button" className={button} disabled={!value || duplicate || ideas.length >= 20}
        onClick={() => {
          setIdeas([{ id:crypto.randomUUID(), kind:model.kind, name:model.name, text:value }, ...ideas]);
          reset();
        }}>{say(duplicate ? 'saved' : 'save')}</button>
      {ideas.length >= 20 && <p role="status">{say('full')}</p>}
    </>}
    {rows.length > 0 && <div className="flex flex-wrap items-end gap-2">
      <input type="search" className={field+' min-w-0 flex-1 basis-36'} aria-label={say('search')} placeholder={say('search')}
        value={query} onChange={event=>setQuery(event.target.value)} />
      {kinds.length > 1 && <select className={field+' min-w-0 flex-1 basis-32'} aria-label={say('filter')} value={selectedKind} onChange={event=>setKind(event.target.value)}>
        {kinds.map(id=><option key={id} value={id}>{say(id)}</option>)}
      </select>}
      {styles.map(id=><button type="button" key={id} className={chip} aria-pressed={layout === id} onClick={()=>setLayout(id)}>{say(id)}</button>)}
    </div>}
    {!matches.length ? <div role="status">
      <p>{say(rows.length ? 'emptyFilter' : !current ? 'emptyHistory' : model?.takesPrompt ? 'empty' : 'noPrompt')}</p>
      {rows.length > 0 && <button type="button" className={button} onClick={reset}>{say('clear')}</button>}
    </div> : <ul className={'grid gap-2 '+(layout === 'grid' ? 'sm:grid-cols-2' : '')}>
      {matches.slice(0,limit).map(row=><li key={row.id} className="min-w-0 space-y-2 rounded-xl border border-vx-field p-3">
        <p className="text-xs font-semibold">{row.name || say('fallback')}</p>
        {row.text && <p className="line-clamp-4 wrap-anywhere">{row.text}</p>}
        {(current || row.href) && <div className="flex flex-wrap gap-2">
          {current && <>{promptButton(row.text)}<button className={button} type="button"
            onClick={()=>setIdeas(ideas.filter(item=>item.id !== row.id))}>{say('remove')}</button></>}
          {row.href && <Link prefetch={false} href={row.href} className="inline-flex min-h-11 items-center text-vx-accent underline"
            target="_blank" rel="noopener noreferrer">{say('reopen')}</Link>}
        </div>}
      </li>)}
    </ul>}
    {matches.length > limit && <button type="button" className={button} onClick={()=>setLimit(limit+6)}>{say('more')}</button>}
    {current && model?.takesPrompt && <div className="space-y-2">
      <p className="text-xs font-semibold">{say('starter')}</p>
      <div className="grid gap-2 sm:grid-cols-2">{starters.map(id=>{
        const line = say(id+'Text');
        const next = (value ? prompt.trimEnd()+'\n' : '') + line;
        return <button type="button" key={id}
          className="rounded-xl border border-vx-field p-3 text-start hover:border-vx-accent disabled:opacity-45"
          disabled={next.length>promptLimit || value===line} onClick={()=>onExample(next)}>
          <strong className="block">{say(id)}</strong>
          <span className="text-xs text-vx-fg-body">{line}</span>
        </button>;
      })}</div>
    </div>}
    <div className="flex flex-wrap gap-x-4">
      {[['template','/app/templates'],['browse','/app/templates?tools=motion#motion-templates'],['library','/app/library']].map(([id,href]) =>
        <Link key={id} href={href} prefetch={false} className="inline-flex min-h-11 items-center text-vx-accent underline">{say(id)}</Link>)}
    </div>
  </details>;
}
