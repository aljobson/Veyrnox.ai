'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { jobsPagePath } from '../../../../lib/jobListCursor';
import { gatewayFetch } from '../../_lib/gateway';
import { kindOfRow } from '../../_lib/libraryFilter';
import { Icon } from '../Icon';
import { CanvasV2Thumb } from './CanvasV2Media';
import { ICON_BUTTON } from './CanvasV2Popover';

const TABS = ['canvas', 'creations'];
const PAGE = 24; // each preview is one link request, and an account may make 120 a minute

const isUsable = job => job.state === 'succeeded' && job.has_asset && !job.held && !job.music_song?.trashed;

/** The person's finished creations, a page at a time. Reads only; `on` keeps it quiet until its tab is open. */
function useCreations(on, models) {
  const [state, setState] = useState({ items: [], next: null, status: 'idle' });
  const load = useCallback(async cursor => {
    setState(current => ({ ...current, status: 'loading' }));
    try {
      const page = await gatewayFetch(cursor ? jobsPagePath(cursor, PAGE) : `/jobs?limit=${PAGE}`);
      const found = (page.jobs || []).filter(isUsable).map(job => ({ id: job.job_id, type: kindOfRow(job, models), title: job.label || '' })).filter(item => item.type);
      setState(current => ({ items: cursor ? [...current.items, ...found] : found, next: page.next || null, status: 'ready' }));
    } catch {
      setState(current => ({ ...current, status: 'failed' }));
    }
  }, [models]);
  const started = useRef(false);
  useEffect(() => { if (on && !started.current) { started.current = true; load(null); } }, [on, load]);
  return { ...state, load };
}

/**
 * The files drawer. Canvas lists the cards on the board; Creations lists finished work from the Library.
 * With `target`, picking anything connects it to that card as an input.
 */
export function CanvasV2Assets({ nodes, models, tab, setTab, signedIn, target, canConnect, onPickNode, onPickCreation, onClose }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const closeRef = useRef(null);
  const creations = useCreations(tab === 'creations' && signedIn, models);
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);
  const name = node => node.title || t(`app.canvasV2.node.${node.type}`);
  const matches = item => name(item).toLowerCase().includes(query.trim().toLowerCase());
  const cards = nodes.filter(node => (!target || canConnect(node)) && matches(node));
  const files = creations.items.filter(matches);
  const row = 'flex min-h-14 w-full items-center gap-3 rounded-xl p-2 text-start hover:bg-[#202227] focus-visible:outline-2 focus-visible:outline-vx-accent';
  const note = 'px-2 py-6 text-sm leading-6 text-[#B6BBC5]';
  const pill = 'min-h-11 rounded-full border border-[#34373F] px-4 text-sm font-semibold hover:bg-[#202227] focus-visible:outline-2 focus-visible:outline-vx-accent';

  return <aside aria-label={t('app.canvasV2.assets')} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}
    className="absolute inset-y-0 end-0 z-30 flex w-full max-w-[23.5rem] flex-col bg-[#111216] p-4 text-[#F7F8FA] shadow-[0_12px_32px_rgba(0,0,0,.5)]">
    <div className="flex items-center justify-between gap-2">
      <h2 className="truncate text-base font-semibold">{target ? t('app.canvasV2.addInputTo', { title: name(target) }) : t('app.canvasV2.assets')}</h2>
      <button ref={closeRef} type="button" onClick={onClose} aria-label={t('app.canvasV2.close')} className={ICON_BUTTON}><Icon name="close" size={18} /></button>
    </div>
    <div role="tablist" className="mt-2 grid grid-cols-2">
      {TABS.map(id => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
        className={`min-h-11 rounded-xl text-sm font-medium focus-visible:outline-2 focus-visible:outline-vx-accent ${tab === id ? 'text-[#F7F8FA]' : 'text-[#B6BBC5] hover:text-[#F7F8FA]'}`}>{t(`app.canvasV2.tab.${id}`)}</button>)}
    </div>
    <label className="mt-2 flex min-h-11 items-center gap-2 rounded-xl bg-[#191B20] px-3 focus-within:outline-2 focus-within:outline-vx-accent">
      <Icon name="search" size={16} className="text-[#B6BBC5]" />
      <input value={query} onChange={event => setQuery(event.target.value)} aria-label={t('app.canvasV2.search')} placeholder={t('app.canvasV2.search')} className="min-h-11 min-w-0 flex-1 bg-transparent text-sm placeholder:text-[#8A8F9B] focus:outline-none" />
    </label>
    <div role="tabpanel" className="mt-3 min-h-0 flex-1 overflow-y-auto">
      {tab === 'canvas' && (cards.length ? <ul>{cards.map(node => <li key={node.id}><button type="button" className={row} onClick={() => onPickNode(node)}>
        <CanvasV2Thumb node={node} className="h-10 w-10" />
        <span className="min-w-0"><span dir="auto" className="block truncate text-sm font-medium">{name(node)}</span><span className="block text-xs text-[#B6BBC5]">{t(`app.canvasV2.node.${node.type}`)}</span></span>
      </button></li>)}</ul> : <p className={note}>{query ? t('app.canvasV2.noMatches', { query }) : t(target ? 'app.canvasV2.noneToConnect' : 'app.canvasV2.noCards')}</p>)}
      {tab === 'creations' && !signedIn && <div className={note}><p>{t('app.canvasV2.creationsSignIn')}</p>
        <button type="button" className={`${pill} mt-3`} onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required', { detail: { mode: 'sign_in' } }))}>{t('oauth.signIn')}</button></div>}
      {tab === 'creations' && signedIn && <>
        <ul className="grid grid-cols-3 gap-2">{files.map(item => <li key={item.id}><button type="button" onClick={() => onPickCreation(item)} aria-label={t('app.canvasV2.addCreation', { title: name(item) })} title={name(item)}
          className="block aspect-square w-full overflow-hidden rounded-xl border-2 border-transparent hover:border-white focus-visible:outline-2 focus-visible:outline-vx-accent">
          <CanvasV2Thumb node={{ type: item.type, body: '', media: { kind: item.type, jobId: item.id } }} className="h-full w-full" /></button></li>)}</ul>
        {creations.status === 'loading' && <p role="status" className={note}>{t('app.canvasV2.mediaLoading')}</p>}
        {creations.status === 'failed' && <div role="alert" className={note}><p>{t('app.canvasV2.creationsFailed')}</p><button type="button" className={`${pill} mt-3`} onClick={() => creations.load(creations.next)}>{t('app.canvasV2.retry')}</button></div>}
        {creations.status === 'ready' && !files.length && <p className={note}>{query ? t('app.canvasV2.noMatches', { query }) : t('app.canvasV2.noCreations')}</p>}
        {creations.status === 'ready' && creations.next && <button type="button" className={`${pill} my-3 w-full`} onClick={() => creations.load(creations.next)}>{t('app.canvasV2.loadMore')}</button>}
      </>}
    </div>
  </aside>;
}
