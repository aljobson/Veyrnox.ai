'use client';

import { projects, openProject } from '../_lib/motionProjects.mjs';
import { storySkills, skillProject } from '../_lib/storySkills.mjs';
import { findBrief, commercialProject, shelfNames } from '../_lib/commercialProjects.mjs';
import { findKit, kitDraft, findSeries } from '../_lib/projectKits.mjs';
import { TemplateDirectory } from './TemplateDirectory.js';
import { StudioShelf } from './StudioShelf.js';
import MotionProjects from './MotionProjects.js';
import { Icon } from './Icon.js';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { motionText } from '../_lib/motionText.js';
import { collections, findMotion, motionTemplates, readMotion, startMotion } from '../_lib/motionTemplates.mjs';
import { goals, starts, filterState } from '../_lib/motionDiscovery.mjs';
import { drawMotion } from '../_lib/motionRenderer.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { studioShortcut } from '../_lib/studioShortcuts.mjs';
import { TemplatePreview } from './TemplatePreview.js';
import { useCatalog } from '../_lib/useCatalog.js';
import { motionQuote } from '../_lib/motionDraft.js';
import { planSequence, savedSequence } from '../_lib/motionSequence.js';
import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';

const StudioCards = dynamic(() => import('./StudioCards'), { ssr: false });
const DesignWorkshop = dynamic(() => import('./DesignWorkshop'), { ssr: false });
const MotionStudio = dynamic(() => import('./MotionStudio'), { ssr: false });
const MotionWorkflows = dynamic(() => import('./MotionWorkflows'), { ssr: false });
const picks = ['first-light', 'lookbook', 'push', 'pour'].map(id => motionTemplates.find(item => item.id === id));
const goalKeys = ['all', ...Object.keys(goals)];
const button = 'vx-press min-h-11 rounded-full border border-vx-border bg-vx-panel px-4 text-sm font-bold hover:border-vx-accent';

function Graphic({ item, active }) {
  const canvas = useRef(null);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element.getContext('2d');
    if (!ctx) return;
    const project = startMotion(item);
    const start = performance.now();
    let frame;
    function paint(now) {
      drawMotion(ctx, item, project, (now - start) / 1000, [], true);
      if (active) frame = requestAnimationFrame(paint);
    }
    paint(start);
    return () => cancelAnimationFrame(frame);
  }, [active, item]);
  return <canvas ref={canvas} width={560} height={340} className="absolute inset-0 h-full w-full object-cover" aria-hidden="true" />;
}

function MotionCard({ item, active, onPreview, onOpen, pinned, onPin, label, catalog, say }) {
  const project = useMemo(()=>startMotion(item),[item]);
  const { live, loading, models, reload } = catalog;
  const quote = useMemo(()=>live && !loading ? motionQuote(models,project) : null,[project,live,loading,models]);
  const base = motionMedia(item.id);
  return (
    <li className="relative flex flex-col overflow-hidden rounded-2xl border border-vx-border bg-vx-panel hover:border-vx-accent focus-within:border-vx-accent"
        onPointerEnter={event => {
          if (event.pointerType === 'mouse' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) onPreview(item.id);
        }}
        onPointerLeave={() => onPreview(null)}>
      <div className={`relative overflow-hidden bg-vx-base ${item.ratio === '16:9' ? 'aspect-video' : item.ratio === '1:1' ? 'aspect-square' : 'aspect-[4/5]'}`}>
        {base ? <TemplatePreview src={base + '.mp4'} poster={base + '.jpg'} name={item.name} />
          : <Graphic item={item} active={active} />}
        <span className="pointer-events-none absolute start-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white">Veyrnox.ai</span>
        <button className="absolute end-2 top-2 z-10 grid size-11 place-items-center rounded-full bg-black/60 text-white aria-pressed:text-vx-accent"
          type="button" aria-label={label} aria-pressed={pinned} onClick={onPin}>
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M6 3h12v18l-6-4-6 4z" />
          </svg>
        </button>
      </div>
      <button type="button" onClick={onOpen} className="grow text-start after:absolute after:inset-0">
        <span className="block px-3 py-3 sm:px-4">
          <span className="block text-xs font-medium text-vx-fg-muted">{item.collection} · {item.ratio} · {say('previewLength',{seconds:8})}</span>
          <span className="mt-1 flex items-center justify-between gap-2 text-base font-bold">{item.name}<Icon name="arrowUpRight" className="text-vx-accent rtl:-scale-x-100" /></span>
        </span>
      </button>
      <div className="relative z-10 mx-2 mb-3 sm:mx-4">
        <button className="vx-press flex min-h-11 w-full flex-wrap items-center justify-center gap-x-2 rounded-xl bg-vx-accent px-2 py-2 text-sm font-bold text-vx-accent-ink disabled:opacity-60"
          type="button" disabled={loading} aria-label={quote?.total ? say('generateLabel',{name:item.name,total:quote.total}) : undefined}
          onClick={()=>live ? onOpen() : reload()}>
          {quote?.total ? <><span>{say('generateButton')}</span><span className="tabular-nums">{say('estimate',{count:quote.total})}</span></> :
            loading ? say('generateButton') : live ? say('priceSettings') : say('priceRetry')}
        </button>
      </div>
    </li>
  );
}

export function MotionCollection() {
  const { t } = useI18n();
  const catalog = useCatalog();
  const say = motionText(t);
  const [expanded, setExpanded] = useState(false);
  const initialCopy=useRef(say);
  const [library,setLibrary]=useState(false);
  const [series,setSeries]=useState('');
  const [slug,setSlug]=useState('');
  const [studioCard,setStudioCard] = useState(null);
  const [artboard,setArtboard] = useState(null);
  const [workflows, setWorkflows] = useState(false);
  const [aspect,setAspect] = useState('');
  const [intent,setIntent] = useState('');
  const [startTool,setStartTool] = useState('');
  const [shortcut,setShortcut] = useState(null);
  const [group, setGroup] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(12);
  const [active, setActive] = useState(null);
  const [project, setProject] = useState(null);
  const [simple, setSimple] = useState(false);
  const [cardOptions,setCardOptions] = useState(null);
  const [saved, setSaved] = useState(null);
  const [resume, setResume] = useState(null);
  const [pins, setPins] = useState([]);
  const [onlyPins, setOnlyPins] = useState(false);
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    function restorePins() {
      setTemporary(false);
      setOnlyPins(false);
      try {
        const ids = JSON.parse(localStorage.getItem('vx:motion:pins:' + (getStoredUserId() || 'local')));
        setPins(Array.isArray(ids) ? motionTemplates.filter(item => ids.includes(item.id)).map(item => item.id) : []);
      } catch { setPins([]); }
    }
    restorePins();
    let owner = getStoredUserId();
    return onSessionChange(() => {
      if (owner !== getStoredUserId()) { owner = getStoredUserId(); restorePins(); }
    });
  }, []);
  function togglePin(id) {
    const next = pins.includes(id) ? pins.filter(key => key !== id) : [...pins, id];
    setPins(next);
    try { localStorage.setItem('vx:motion:pins:' + (getStoredUserId() || 'local'), JSON.stringify(next)); }
    catch { setTemporary(true); }
  }
  useEffect(() => {
    const refresh = () => setSaved(savedSequence());
    refresh();
    return onSessionChange(refresh);
  }, [project]);
  const [error, setError] = useState(false);
  const source = useRef(null);
  const matches = findMotion(group, query).filter(item => (!intent || goals[intent].includes(item.group)) && (!aspect || item.ratio === aspect) && (!onlyPins || pins.includes(item.id)));
  const shown = expanded ? matches.slice(0, limit) : picks;
  const open = (value,tool='') => { setStartTool(tool); setActive(null); setError(false); setProject(value); };

  useEffect(() => {
    function restore() {
      const params = new URLSearchParams(location.search);
      const filters = filterState(params,collections);
      const shelf=findBrief(params.get('brief'))?.shelf || params.get('showcase');
      const requestedSeries=params.get('series');
      const selected=findSeries(requestedSeries);
      setSeries(selected?.id || '');
      setLibrary(selected || requestedSeries==='all' || findKit(params.get('kit')) ? 'directory' : shelfNames.includes(shelf) ? shelf :
        params.get('stories')==='1' || params.has('storySkill') ? 'stories' : false);
      setWorkflows(params.get('tools') === 'motion');
      setArtboard(params.get('artboard'));
      setStudioCard(params.get('studioCard'));
      setExpanded(filters.expanded);
      setGroup(filters.group);
      setIntent(filters.intent);
      setAspect(filters.aspect);
      setOnlyPins(false);
      setLimit(12);
      setQuery('');
      setActive(null);
    }
    restore();
    const id = new URLSearchParams(location.search).get('motion');
    const item = motionTemplates.find(template => template.id === id);
    const requested=new URLSearchParams(location.search).get('motionProject');
    const record=projects.find(entry=>entry.slug===requested);
    const skill=storySkills.find(entry=>entry.id===new URLSearchParams(location.search).get('storySkill'));
    const brief=findBrief(new URLSearchParams(location.search).get('brief'));
    const kit=findKit(new URLSearchParams(location.search).get('kit'));
    const frame = (kit || record || item || skill || brief) && requestAnimationFrame(() => {
      if(kit && !brief && !record && !item && !skill){
        setSimple(true);
        setSlug(kit.key);
        setProject(kitDraft(kit));
      } else if(brief && !record && !item) {
        setSimple(true);
        setSlug(brief.key);
        setProject(commercialProject(brief));
      } else if(skill && !record && !item) {
        setSimple(true);
        setSlug(skill.id);
        setProject(skillProject(skill));
      } else if(record){
        const base=motionTemplates.find(t=>t.id===record.template);
        setSlug(record.slug);
        setSimple(true);
        setProject(openProject({...record,subject:initialCopy.current('project.'+record.slug)},startMotion(base)));
      } else {
        const entry = studioShortcut(new URLSearchParams(location.search));
        setShortcut(entry);
        setSimple(!entry);
        setProject(startMotion(item));
      }
    });
    window.addEventListener('popstate', restore);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('popstate', restore);
    };
  }, []);

  function changeLibrary(next,category='') {
    const url=new URL(window.location.href);
    url.searchParams.delete('brief');
    url.searchParams.delete('kit');
    url.searchParams.delete('motionProject');
    url.searchParams.delete('motion');
    if(next==='directory') url.searchParams.set('series',category || 'all');
    else url.searchParams.delete('series');
    setSeries(category);
    if(shelfNames.includes(next)) url.searchParams.set('showcase',next);
    else url.searchParams.delete('showcase');
    if(next==='stories') url.searchParams.set('stories','1');
    else url.searchParams.delete('stories');
    url.searchParams.delete('storySkill');
    window.history.replaceState(window.history.state,'',url);
    setLibrary(next);
  }
  function toggleWorkshop(key,value) {
    const url=new URL(window.location.href);
    for (const name of ['artboard','studioCard','motion','motionProject']) url.searchParams.delete(name);
    if (value) url.searchParams.set(key,value);
    window.history.replaceState(window.history.state,'',url);
    setArtboard(url.searchParams.get('artboard'));
    setStudioCard(url.searchParams.get('studioCard'));
  }

  function changeAspect(value) {
    setAspect(value);
    setLimit(12);
    const url = new URL(window.location.href);
    if (value) url.searchParams.set('frame',value);
    else url.searchParams.delete('frame');
    url.searchParams.delete('motion');
    url.searchParams.delete('motionProject');
    window.history.replaceState(window.history.state,'',url);
  }
  function show(next,goal='') {
    if (shelfNames.includes(library)) changeLibrary(false);
    setIntent(goal);
    setWorkflows(false);
    setOnlyPins(false);
    setExpanded(next !== null);
    setAspect('');
    setGroup(next || '');
    setQuery('');
    setLimit(12);
    setActive(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('motion');
    url.searchParams.delete('motionProject');
    url.searchParams.delete('frame');
    if (goal) url.searchParams.set('goal',goal);
    else url.searchParams.delete('goal');
    if (next === null) url.searchParams.delete('collection');
    else url.searchParams.set('collection', next || 'motion-all');
    window.history.replaceState(window.history.state, '', url);
  }
  async function load(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const value = file.size <= 300000 && readMotion(JSON.parse(await file.text()));
      if (value) open(value);
      else setError(true);
    } catch { setError(true); }
  }

  return (
    <section id="motion-templates" className="my-8 rounded-2xl border border-vx-border bg-vx-panel/40 p-4 sm:p-6" aria-labelledby="motion-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="motion-heading" tabIndex={-1} className="vx-display text-2xl sm:text-3xl">{say('title')}</h2>
          <p className="mt-2 text-sm text-vx-fg-muted">{say('intro')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={button+' aria-expanded:border-vx-accent aria-expanded:text-vx-accent'} type="button"
            aria-expanded={library==='directory'} onClick={()=>changeLibrary(library==='directory'?false:'directory')}>{say('browseSeries')}</button>
          {shelfNames.map(id=><button key={id} type="button" aria-expanded={library===id}
            className={button+' aria-expanded:border-vx-accent aria-expanded:text-vx-accent'}
            onClick={()=>changeLibrary(library===id?false:id)}>{say('goal'+id)}</button>)}
          <button type="button" className={button+' text-vx-accent'} aria-expanded={library==='stories'}
            onClick={()=>changeLibrary(library==='stories'?false:'stories')}>{say('goalstory')}</button>
          <button className={button} type="button" aria-expanded={library===true} onClick={()=>changeLibrary(library!==true)}>
            {say('projectCount',{count:projects.length})}
          </button>
          <input type="file" ref={source} accept=".json,application/json" hidden onChange={load} />
          <button className={button} type="button" onClick={() => source.current.click()}>{say('load')}</button>
          <button type="button" className={button} aria-expanded={artboard!==null}
            onClick={()=>toggleWorkshop('artboard',artboard===null?'announcement':null)}>{say('designWorkshop')}</button>
          <button type="button" className={button} aria-expanded={studioCard!==null}
            onClick={()=>toggleWorkshop('studioCard',studioCard===null?'arch':null)}>{say('studioCards')}</button>
          {workflows && <>
            <Link href="/app/create?workflow=video" className={button + ' inline-flex items-center text-vx-accent'}>{say('createWorkflow')}</Link>
            <button className={button} type="button" onClick={() => {
              const url = new URL(window.location.href);
              url.searchParams.delete('tools');
              window.history.replaceState(window.history.state, '', url);
              setWorkflows(false);
              document.getElementById('motion-heading')?.focus({ preventScroll: true });
            }}>{say('hideTools')}</button>
          </>}
          {saved && <button className={button} type="button" onClick={() => {
            const latest = savedSequence();
            if (latest) { setResume(latest); open(latest.project); }
          }}>{say('resume')}</button>}
          <button className={button + ' text-vx-accent'} type="button" aria-expanded={expanded} onClick={() => show(expanded ? null : '')}>
            {expanded ? say('compact') : say('all', { count: motionTemplates.length })}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-vx-warn">{say('invalid')}</p>}
      {studioCard!==null && <StudioCards initial={studioCard} catalog={catalog} say={say} launch={(value,kind,offer,options)=>{
        const references=options?.reference?.id ? value.scenes.map(()=>options.reference.id) : null;
        setCardOptions(options);
        setResume(offer?planSequence(value,kind,offer,references,options?.reference?.file):null);
        open(value);
      }}/>}
      {artboard!==null && <DesignWorkshop initial={artboard} catalog={catalog} say={say} />}
      {shelfNames.includes(library) && <StudioShelf key={library} shelf={library} catalog={catalog} open={(value,key)=>{
        setSlug(key); setResume(null); setCardOptions(null); setSimple(true);
        open(value);
      }}/>}
      {library==='directory' && <TemplateDirectory say={say} catalog={catalog} series={series}
        choose={value=>changeLibrary('directory',value)}
        open={(value,key)=>{
          setSlug(key);setResume(null);setCardOptions(null);setSimple(true);open(value);
        }}/>}
      {library && library!=='directory' && !shelfNames.includes(library) && <MotionProjects key={String(library)} stories={library==='stories'} say={say} catalog={catalog} open={(value,key,offer)=>{
        setSlug(key);
        setResume(null);
        setCardOptions(null);
        setSimple(Boolean(offer));
        open(value);
      }}/>}
      {workflows && <MotionWorkflows say={say} />}
      {temporary && <p role="status">{say('temporary')}</p>}
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="group" aria-label={say('paths')}>
        {goalKeys.map(key=><button key={key} type="button"
          className={button+' shrink-0 aria-pressed:border-vx-accent aria-pressed:text-vx-accent'}
          aria-pressed={expanded && !group && (intent || 'all')===key} onClick={()=>show('',key==='all'?'':key)}>{say('goal'+key)}</button>)}
      </div>
      {expanded && <div className="mt-3 flex flex-wrap items-center gap-x-4" role="group" aria-label={say('goals')}>
        {starts.map(([label,id,tool])=><button key={label} type="button" className="min-h-11 text-sm font-bold text-vx-accent hover:underline"
          onClick={()=>open(startMotion(motionTemplates.find(item=>item.id===id)),tool)}>{say(label)}</button>)}
      </div>}
      {expanded && (
        <div className="mt-5 flex flex-wrap gap-3">
          <select className="min-h-11 rounded-xl border border-vx-border bg-vx-panel px-3" aria-label={say('collection')} value={group} onChange={event => show(event.target.value)}>
            <option value="">{say('groups')}</option>
            {collections.filter(entry=>!intent || goals[intent].includes(entry.id)).map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
          <select className="min-h-11 rounded-xl border border-vx-border bg-vx-base px-3" aria-label={say('ratio')} value={aspect} onChange={event=>changeAspect(event.target.value)}>
            <option value="">{say('allRatios')}</option>
            {Array.from(new Set(motionTemplates.map(item=>item.ratio))).map(value=><option key={value}>{value}</option>)}
          </select>
          <input type="search" value={query} onChange={event => { setQuery(event.target.value); setLimit(12); }} className="min-h-11 min-w-0 grow rounded-xl border border-vx-border bg-vx-panel px-4" aria-label={say('search')} placeholder={say('search')} />
          <button type="button" className={button + ' aria-pressed:border-vx-accent'} aria-pressed={onlyPins} onClick={() => {
            setOnlyPins(!onlyPins); setLimit(12);
          }}>{say('bookmarks', { count: pins.length })}</button>
          <span className="self-center text-sm text-vx-fg-muted" role="status">{shown.length} / {matches.length}</span>
        </div>
      )}
      {shown.length ? (
        <ul className="mt-5 grid grid-cols-2 items-start gap-3 lg:grid-cols-4">
          {shown.map(item => <MotionCard key={item.id} item={item} active={!project && active === item.id} onPreview={setActive}
            pinned={pins.includes(item.id)} onPin={() => togglePin(item.id)} label={say('bookmark', { name: item.name })}
            catalog={catalog} say={say} onOpen={() => {
              setSimple(true);
              open(startMotion(item));
            }} />)}
        </ul>
      ) : <button type="button" className={button + ' mt-4'} onClick={() => show('')}>{say('reset')}</button>}
      {expanded && matches.length > limit && <button type="button" className={button + ' mt-4'} onClick={() => setLimit(limit + 12)}>{say('more')}</button>}
      {project && <MotionStudio simple={simple} projectSlug={slug} startTool={shortcut?.tool || startTool} initialItem={shortcut?.treatment} catalog={catalog} initial={project} initialPricing={cardOptions} resume={resume} onClose={() => {
        if (shortcut || simple) {
          setSimple(false);
          setShortcut(null);
          const url = new URL(window.location.href);
          url.searchParams.delete('desk');
          url.searchParams.delete('motion');
          window.history.replaceState(window.history.state, '', url);
        }
        if(slug){
          const url=new URL(window.location.href);
          url.searchParams.delete('motionProject');
          url.searchParams.delete('storySkill');
          url.searchParams.delete('kit');
          url.searchParams.delete('brief');
          window.history.replaceState(window.history.state,'',url);
          setSlug('');
        }
        setProject(null); setResume(null); setCardOptions(null);
      }} />}
    </section>
  );
}
