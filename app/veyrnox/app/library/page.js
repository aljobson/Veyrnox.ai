'use client';
import { mixedShapes, shapeMismatch } from '../../../../lib/videoShape.mjs';
import { useLibraryShapes } from '../../_lib/useLibraryShapes';
import { useI18n } from '../../../../components/I18nProvider';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppNav } from '../../_components/NavBar';
import { PreviewToggle } from '../../_components/PreviewToggle';
import { ShelfIcon } from '../../_components/ShelfIcon';
import { Main } from '../../_components/Main';
import { LibraryAccessState, LibrarySkeleton } from '../../_components/LibraryAccessState';
import { LibraryEmpty } from './LibraryEmpty';
import { gatewayFetch, GatewayError, notifyBalanceChanged } from '../../_lib/gateway';
import { readJobHistory, pushJobHistory, removeFromJobHistory } from '../../_lib/jobHistory';
import { EditSheet } from '../../_components/EditSheet';
import { SmartCutEntry } from '../../_components/SmartCutEntry';
import { useCatalog } from '../../_lib/useCatalog';
import { readOwnerProof } from '../../../../lib/ownerProofOverlay.mjs';
import { useOwnerProofCatalogState } from '../../_lib/useOwnerProofModels.js';
import { mergeHydrated, shouldPoll, withAccountList } from '../../_lib/jobWindow';
import { STATE_TABS, KIND_TABS, SHAPE_TABS, VIEWS, VIEW_KEY, filterRows, libraryItems, readView } from '../../_lib/libraryFilter';
import { readFavourites, toggleFavourite, reconcileFavourites } from '../../_lib/favourites';
import { fetchLibraryFavourites, pushFavourite } from '../../_lib/librarySync';
import { hydrateFromHistory, hydrateRows, hydrationLog, markHydrated, serverRow } from '../../_lib/libraryRows';
import { useLibraryRefresh } from '../../_lib/useLibraryRefresh';
import { FilmLibraryMasters } from '../../_components/film/FilmLibraryMasters';
import { DeviceLibrary, DeviceUploadButton } from '../../_components/DeviceLibrary';
import { EditorLibraryRenders } from '../../_components/editor/EditorLibraryRenders';
import { getAccessToken, getSession, getStoredUserId, onSessionChange } from '../../../lib/authClient.js';
import { useOlderLibraryJobs } from '../../_lib/useOlderLibraryJobs';
import { markSmartCutIntent, useSmartCutIntent } from '../../_lib/useSmartCutIntent';
import { Icon } from '../../_components/Icon';
const LibraryJobCard = dynamic(() => import('../../_components/LibraryJobCard').then((module) => module.LibraryJobCard), { ssr: false });
const POLL_MS = 3000;
// ~1 minute of consecutive failure before we stop and say so.
const POLL_GIVE_UP_AFTER = 20;
// History holds up to 50 jobs and each one costs two authenticated gateway
// calls to hydrate (/jobs/:id then /jobs/:id/asset). Hydrating the whole ring
// buffer on mount was up to 100 requests in one burst. Hydrate a page at a
// time instead; rows outside the window still render from localStorage.
const PAGE = 12;
const EDITOR_FLAG = 'veyrnox_editor'; const editorFlag = () => { try { return window.localStorage.getItem(EDITOR_FLAG) === '1'; } catch { return false; } };
// Browser-only values read once: off / 'grid' on the server and first paint.
const never = () => () => {};
const savedView = () => readView(window.localStorage);
const off = () => false;
const PricingReview = dynamic(() => import('../admin/_components/ModelReview').then(mod => mod.ModelReview), { ssr: false });
const reviewCosts = () => new URLSearchParams(window.location?.search).get('review') === 'receipts';
const on = () => true;
const gridView = () => 'grid';
const isVideo = (r) => !!r.asset_url && !!r.mime_type?.startsWith('video/');
const PILL = 'vx-press inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-vx-border px-4 text-sm font-semibold text-vx-fg-body hover:border-vx-fg-muted pointer-coarse:min-h-11 aria-pressed:border-vx-fg aria-pressed:bg-vx-fg aria-pressed:text-vx-base';
const isAudio = (r) => !!r.asset_url && !!r.mime_type?.startsWith('audio/');

export default function Library() {
  const { t, locale } = useI18n();
  const number = value => locale === 'en' ? String(value) : value.toLocaleString(localeTag(locale));
  const { models: publicModels } = useCatalog();
  const { models, canReview } = useOwnerProofCatalogState(publicModels);
  const review = useSyncExternalStore(never, reviewCosts, off);
  const [tab, setTab] = useState('all');
  const [shape, setShape] = useState('all');
  const [kind, setKind] = useState('all');
  // Starred job ids: this browser's copy shows first (_lib/favourites.js); with library sync on (ADR-0340) the account's
  // list replaces it, so a star made on the phone is here too. Sync off or unreachable: the local copy stands.
  const [favourites, setFavourites] = useState([]);
  const [favOnly, setFavOnly] = useState(false);
  const syncFavourites = useCallback(async () => {
    const userId = getSession()?.user?.id;
    const synced = await fetchLibraryFavourites();
    if (synced.kind !== 'ok' || getSession()?.user?.id !== userId) return;
    const { ids, upload } = reconcileFavourites(window.localStorage, userId, synced.favourites);
    setFavourites(ids);
    for (const id of upload) await pushFavourite(id, true);
  }, []);
  useEffect(() => { setFavourites(readFavourites(window.localStorage, getSession()?.user?.id)); void syncFavourites(); }, [syncFavourites]);
  const star = (id) => {
    const userId = getSession()?.user?.id;
    const next = toggleFavourite(window.localStorage, userId, id);
    setFavourites(next);
    void pushFavourite(id, next.includes(id));
  };
  // Grid on the server and first paint; the saved layout is applied after mount.
  const stored = useSyncExternalStore(never, savedView, gridView);
  const [chosen, setChosen] = useState(null);
  const view = chosen ?? stored;
  const chooseView = (v) => { setChosen(v); try { window.localStorage.setItem(VIEW_KEY, v); } catch { /* not remembered */ } };
  const [balance, setBalance] = useState(null);
  // Hydrate cached history after mount to match the server.
  const [rows, setRows] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [visible, setVisible] = useState(PAGE);
  const pollRef = useRef(null);
  const [unreachable, setUnreachable] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [listLive, setListLive] = useState(null);
  const rowsRef = useRef(rows);
  // When each job was last hydrated, for this account (UAT INFO-8).
  const hydratedRef = useRef(hydrationLog(null));
  rowsRef.current = rows;
  const [selected, setSelected] = useState([]);
  const [editing, setEditing] = useState(false);
  const openSmartCut = useCallback(() => setKind('video'), []);
  const { editorOn = false, smartCutIntent = false, enableEditorPreview = () => {} } = useSmartCutIntent(openSmartCut, { editorKey: EDITOR_FLAG, getEditorFlag: editorFlag }) || {};

  const actor=useSyncExternalStore(onSessionChange,getStoredUserId,()=>null);
  const sessionLoaded = useSyncExternalStore(never, on, off);

    const loadBalance = useCallback(async () => {
    if(!getStoredUserId())return;
    try {
      const b = await gatewayFetch('/balance');
      setBalance(b.balance);
    } catch { setBalance(null); }
  }, []);
  useEffect(() => {
    loadBalance();
    const onBalance = () => loadBalance();
    window.addEventListener('veyrnox:balance-changed', onBalance);
    return () => window.removeEventListener('veyrnox:balance-changed', onBalance);
  }, [loadBalance,actor]);

  // Cached names paint first; the authoritative account list follows.
  useEffect(() => {
    setRows(actor?readJobHistory().map(hydrateFromHistory):[]);
    setHistoryLoaded(true);
  }, [actor]);

  // Read the account list on each identity change, including a cleared cache.
  useEffect(() => {
    if(!actor){setListLive(null);setNextCursor(null);return;}
    setNextCursor(null); setVisible(PAGE); setListLive(null);
    let cancelled = false;
    (async () => {
      try {
        const page = await gatewayFetch(`/jobs?limit=${PAGE * 2}`);
        if (cancelled) return;
        // An answer without a list is not a live list: say so, or the skeleton below never ends.
        if (!Array.isArray(page.jobs)) { setListLive(false); return; }
        const labels = new Map(readJobHistory().map((h) => [h.job_id, h]));
        setRows((prev) => {
          const local = new Map(prev.map((r) => [r.job_id, r]));
          const server = page.jobs.map((j) => {
            const h = labels.get(j.job_id) || local.get(j.job_id) || {};
            return serverRow(j, h);
          });
          return withAccountList(prev, server);
        });
        setNextCursor(page.next || null);
        setListLive(true);
      } catch {
        // Offline, or an older Worker without the endpoint: the cache stands,
        // and the banner below says the list may be incomplete.
        if (!cancelled) setListLive(false);
      }
    })();
    return () => { cancelled = true; };
  }, [actor]);

  // A creation finished on the phone shows here when this tab is looked at again (ADR-0340).
  useLibraryRefresh({ actor, pageSize: PAGE * 2, setRows, setListLive, syncFavourites });

  // fetch: hydrate the visible window's real state; then poll the in-flight ones.
  // Growing the window hydrates only rows that are new to it or were hydrated over 10 minutes ago (UAT INFO-8).
  useEffect(() => {
    if(!actor)return;
    if (hydratedRef.current.actor !== actor) hydratedRef.current = hydrationLog(actor);
    const log = hydratedRef.current;
    let cancelled = false;
    (async () => {
      const window_ = libraryItems(rowsRef.current).slice(0, visible);
      const now = Date.now();
      const { results, done } = await hydrateRows(window_, log, {
        fetchJson: gatewayFetch,
        isNotFound: (e) => e instanceof GatewayError && e.status === 404,
        now,
      });
      if (!cancelled && results.length) {
        setRows((prev) => mergeHydrated(prev, results));
        markHydrated(log, done, now);
      }
    })();
    return () => { cancelled = true; };
  }, [visible, listLive,actor]);

  // poll any in-flight rows
  useEffect(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if(!actor)return;
    // The shots of a music video are not shown here, so they are not polled here either.
    const polled = new Set(libraryItems(rows).filter((r, i) => shouldPoll(r, i, visible)).map((r) => r.job_id));
    if (!polled.size) return;
    // Give up rather than hammer a server that is not answering. Every tick
    // costs one authenticated RPC per in-flight row plus an asset call for any
    // that just finished, so an unattended tab against a 5xx was the single
    // heaviest client in the system.
    let failures = 0;
    pollRef.current = setInterval(async () => {
      let tickFailed = false;
      const updates = await Promise.all(rows.map(async (r) => {
        if (!polled.has(r.job_id)) return r;
        try {
          const j = await gatewayFetch(`/jobs/${r.job_id}`);
          if (j.state === 'succeeded') {
            try {
              const a = await gatewayFetch(`/jobs/${r.job_id}/asset`);
              notifyBalanceChanged();
              return { ...r, ...j, asset_url: a.url, mime_type: a.mime_type, has_asset: true, held: false, asset_expires_at: a.asset_expires_at };
            } catch (e) { notifyBalanceChanged(); return { ...r, ...j, ...(e.code === 'held' ? { held: true, has_asset: false, asset_url: undefined } : {}) }; }
          }
          if (j.state === 'failed') { notifyBalanceChanged(); return { ...r, ...j }; }
          // Same state as last tick: return the identical object so `rows` keeps
          // its reference, the grid does not re-render, and this effect does not
          // tear down and rebuild the interval every 3s.
          if (j.state === r.state) return r;
          return { ...r, ...j };
        } catch { tickFailed = true; return r; }
      }));
      // One tick where every in-flight row failed counts as one failure; a
      // tick with any success resets. 20 consecutive at 3s is ~1 minute.
      if (tickFailed) {
        failures += 1;
        if (failures >= POLL_GIVE_UP_AFTER) {
          if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
          setUnreachable(true);
          return;
        }
      } else {
        failures = 0;
        setUnreachable(false);
      }
      if (updates.some((u, i) => u !== rows[i])) setRows(updates);
    }, POLL_MS);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [rows, visible,actor]);

  const { loadOlder, loadingOlder, olderError } = useOlderLibraryJobs({ actor, nextCursor, setNextCursor, setRows, setVisible, pageSize: PAGE });

  const items = libraryItems(rows);
  // Kept apart from `rows`: a read already on its way back must not bring a deleted card back.
  const [deleted, setDeleted] = useState([]);
  const onDeleted = (id) => {
    removeFromJobHistory(id);
    setDeleted((ids) => [...ids, id]);
    setSelected((ids) => ids.filter((x) => x !== id));
    document.querySelector(`[data-testid="library-kind-${kind}"]`)?.focus();
  };
  const shapedRows = useLibraryShapes(items, visible, actor, models, { state: tab, kind, shape, favourites: favOnly ? favourites : null })
    .filter((r) => !deleted.includes(r.job_id));
  const shown = shapedRows.slice(0, visible);
  const list = filterRows(shown, { state: tab, kind, shape, favourites: favOnly ? favourites : null }, models, selected);
  const hasMore = items.length > visible;
  const filtered = tab !== 'all' || kind !== 'all' || favOnly;
  // The button that was pressed leaves with the empty state: focus goes to the filter now in force, not to the page.
  const clearFilters = () => { setTab('all'); setKind('all'); setShape('all'); setFavOnly(false); document.querySelector('[data-testid="library-state-all"]')?.focus(); };
  const canSelect = (r) => editorOn && r.state === 'succeeded' && (isVideo(r) || isAudio(r));
  const toggle = (id) => setSelected((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const picked = selected.map((id) => shapedRows.find((r) => r.job_id === id)).filter(Boolean);
  const pickedClips = picked.filter(isVideo);
  const mixed = mixedShapes(pickedClips);
  // Audio the user ticked comes first in the picker, then the rest of the Library's.
  const audios = [...picked.filter(isAudio), ...items.filter((r) => r.state === 'succeeded' && isAudio(r) && !selected.includes(r.job_id))];
  const editCredits = models.find((m) => m.id === 'clip-edit')?.credits ?? null;

  function onEditSubmitted(job) {
    const entry = { job_id: job.job_id, idempotent: job.idempotent, model_id: 'clip-edit', credits: job.credits, name: job.name, submitted_at: Date.now() };
    pushJobHistory(entry);
    setRows((prev) => [hydrateFromHistory(entry), ...prev.filter((r) => r.job_id !== entry.job_id)]);
    if (job.balance_after != null) setBalance(job.balance_after);
    notifyBalanceChanged();
    setSelected([]);
    setEditing(false);
  }

  if (!sessionLoaded) return <LibraryAccessState loading />;
  if (!actor) return <LibraryAccessState />;

  return (
    <div className="min-h-dvh">
      <AppNav balance={balance} active="library" readAccount={!!actor} />
      <Main>
      {review && canReview &&
        <div key={actor}>
          <ValidationReceipts t={t} />
          <div className="mx-auto max-w-[1500px] px-4 sm:px-8"><PricingReview /></div>
        </div>}
      {listLive === false && (
        <div className="max-w-[1500px] mx-auto px-4 sm:px-8 pt-4">
          <div role="status" className="rounded-lg border border-vx-border bg-vx-panel px-4 py-3 text-sm text-vx-fg-body flex items-start gap-2">
            <Icon name="warning" size={14} />
            <span>{t("app.library.cached")}</span>
          </div>
        </div>
      )}

      {unreachable && (
        <div className="max-w-[1500px] mx-auto px-4 sm:px-8 pt-4">
          <div role="alert" className="rounded-lg border border-vx-danger/40 bg-vx-danger/[0.07] px-4 py-3 text-sm text-vx-danger grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
            <Icon name="warning" size={14} />
            <span>{t("app.library.unreachable")}</span>
            {/* A new array restarts the polling effect, which stopped itself when it gave up.
                The banner and this button stay until the first tick that answers clears them. */}
            <button type="button" onClick={() => setRows((prev) => [...prev])} className="vx-press col-start-2 justify-self-start rounded-full border border-vx-danger/40 px-3 py-1.5 text-xs font-bold pointer-coarse:min-h-11">{t("recovery.retry")}</button>
          </div>
        </div>
      )}

      {smartCutIntent && <SmartCutEntry enabled={editorOn} selectedCount={pickedClips.length} onEnable={enableEditorPreview} />}

      <section className="max-w-[1400px] mx-auto px-4 sm:px-8 pt-8 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            {/* Smart Cut leads the page when it was asked for, so it holds the one h1. */}
            {smartCutIntent
              ? <h2 data-testid="library-title" className="vx-display text-[32px] sm:text-[40px]">{t("app.library.title")}</h2>
              : <h1 data-testid="library-title" className="vx-display text-[32px] sm:text-[40px]">{t("app.library.title")}</h1>}
            <p className="mt-2 text-sm text-vx-fg-muted">{t("app.library.refundHelp")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DeviceUploadButton onUploaded={() => { clearFilters(); document.getElementById('device-library')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />
            <PreviewToggle />
            <div className="flex rounded-full border border-vx-border p-1" role="group" data-testid="library-layout" aria-label={t("app.library.layout")}>
              {VIEWS.map((v) => (
                <button data-testid={`library-view-${v}`} key={v} onClick={() => chooseView(v)} aria-pressed={view === v} type="button"
                  className="min-h-8 rounded-full px-3 text-sm font-semibold capitalize text-vx-fg-muted hover:text-vx-fg pointer-coarse:min-h-11 aria-pressed:bg-vx-fg aria-pressed:text-vx-base">
                  {t(`app.library.view.${v}`)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Type first, as pills; state under it, as tabs: two ranks, so neither row reads as more of the other. */}
        <div className="mt-6 flex flex-wrap gap-2 py-1" role="group" data-testid="library-types" aria-label={t("app.library.typeFilter")}>
          {KIND_TABS.map((k) => (
            <button data-testid={`library-kind-${k}`} key={k} onClick={() => setKind(k)} aria-pressed={kind === k} type="button" className={PILL}>
              <ShelfIcon name={k} size={24} />{t(`app.library.kind.${k}`)}
            </button>
          ))}
          <button data-testid="library-favourites" onClick={() => setFavOnly((v) => !v)} aria-pressed={favOnly} type="button" className={PILL}>
            <Icon name="star" size={16} />{t("app.library.favourites")}</button>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 border-b border-vx-border">
          {STATE_TABS.map((state) => (
            <button key={state} data-testid={`library-state-${state}`} onClick={() => setTab(state)} aria-pressed={tab === state} type="button"
              className="min-h-11 shrink-0 border-b-2 border-transparent text-sm font-semibold capitalize text-vx-fg-muted -outline-offset-2 hover:text-vx-fg aria-pressed:border-vx-accent aria-pressed:text-vx-fg">
              {t(`app.library.tab.${state}`)}
            </button>
          ))}
        </div>
        {kind === 'video' && <div className="mt-4 flex flex-wrap gap-2">
          {SHAPE_TABS.map((s) => (
            <button key={s} type="button" aria-pressed={shape === s} onClick={() => setShape(s)} className={PILL}>{t(`app.library.shape.${s}`)}</button>
          ))}
        </div>}
      </section>

      {mixed && <p role="alert" className="max-w-[1400px] mx-auto px-4 sm:px-8 pb-4 text-sm text-vx-danger">{t('app.editor.sheet.error.mixed_aspect')}</p>}
      <section id="library-assets" className="max-w-[1400px] mx-auto scroll-mt-24 px-4 sm:px-8 pb-12">
        {/* Nothing cached and the account list not answered yet is still loading, not an empty Library. */}
        {!historyLoaded || (listLive === null && rows.length === 0) ? <LibrarySkeleton view={view} /> : list.length === 0 ? <LibraryEmpty models={models} fresh={rows.length === 0 || (shapedRows.length === 0 && deleted.length > 0)} filtered={filtered} onClear={clearFilters} /> : (
          <div className={view === 'list' ? 'grid max-w-3xl grid-cols-1 gap-3' : 'grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 xl:gap-4'}>
            {list.map((r) => (
              <LibraryJobCard key={r.job_id} onDeleted={r.music_video ? undefined : onDeleted} list={view === 'list'} row={r} models={models} starred={favourites.includes(r.job_id) || !!r.member_ids?.some((id) => favourites.includes(id))} onStar={() => { const on = (r.member_ids ?? []).filter((id) => favourites.includes(id)); for (const id of on.length ? on : [r.job_id]) star(id); }}
                shapeMismatch={shapeMismatch(r, pickedClips[0])} selectable={canSelect(r)} selected={selected.includes(r.job_id)} onToggle={() => toggle(r.job_id)} onSmartCut={() => { setSelected([r.job_id]); markSmartCutIntent(); setEditing(true); }} />
            ))}
          </div>
        )}
        {olderError && <p role="alert" className="mt-4 text-center text-sm text-vx-danger">{olderError}</p>}
        {(hasMore || nextCursor) && (
          <div className="mt-6 flex justify-center">
            <button
              onClick={() => (hasMore ? setVisible((v) => v + PAGE) : loadOlder())}
              type="button"
              disabled={loadingOlder}
              aria-busy={loadingOlder}
              className="vx-press rounded-full px-5 py-2.5 border border-vx-border text-[14px] font-bold text-vx-fg hover:border-vx-fg-muted disabled:opacity-50"
            >
              {loadingOlder ? t("app.library.loadingOlder") : hasMore ? t('app.library.showOlder', { count: number(Math.min(PAGE, items.length - visible)) }) : t("app.library.loadOlder")}
            </button>
          </div>
        )}
      </section>

      {/* What you made comes first; saved edits and this browser's own files follow it. */}
      <EditorLibraryRenders visible={(kind !== 'video' || shape === 'all') && ['all','succeeded'].includes(tab) && ['all','video'].includes(kind) && !favOnly}/>
      <FilmLibraryMasters visible={(kind !== 'video' || shape === 'all') && ['all','succeeded'].includes(tab) && ['all','video'].includes(kind) && !favOnly}/>
      <DeviceLibrary visible={(kind !== 'video' || shape === 'all') && ['all','succeeded'].includes(tab) && !favOnly} kind={kind === 'music' || kind === 'sound' ? 'audio' : kind} />

      {editorOn && selected.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-40 border-t border-vx-border bg-vx-panel sm:bottom-0">
          <div className="max-w-[1400px] mx-auto px-4 sm:px-8 py-3 flex items-center justify-between gap-3">
            <span className="text-sm text-vx-fg-body">
              {t(pluralKey(t, locale, 'app.library.selected', pickedClips.length), {
                count: number(pickedClips.length),
                audio: picked.length > pickedClips.length ? t('app.library.audioSelected', { count: number(picked.length - pickedClips.length) }) : '',
              })}
            </span>
            <span className="flex gap-2">
              <button onClick={() => setSelected([])} className="rounded-full px-4 py-2 text-sm border border-vx-border text-vx-fg-muted hover:text-vx-fg">{t("app.library.clear")}</button>
              <button onClick={() => setEditing(true)} disabled={!pickedClips.length || mixed}
                className="rounded-full px-5 py-2 text-sm font-bold bg-vx-accent text-vx-accent-ink disabled:opacity-40">
                {smartCutIntent
                  ? `${t('app.library.openSmartCut')} (${number(pickedClips.length)})`
                  : t('app.library.edit', { count: number(pickedClips.length) })}
              </button>
            </span>
          </div>
        </div>
      )}

      {editing && <EditSheet balance={balance} clips={pickedClips} audios={audios} credits5s={editCredits} smartCut={smartCutIntent} onClose={() => setEditing(false)} onSubmitted={onEditSubmitted} />}
      </Main>
    </div>
  );
}

// Private opt-in review, never loaded automatically during ordinary Library visits.
function ValidationReceipts({ t }) {
  const [trials, setTrials] = useState([]);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setBusy(true);
    setRows(null);
    try {
      const token = getAccessToken();
      if (!token) throw new Error();
      const result = await readOwnerProof('/api/v1/owner-proof?review=receipts', token);
      setTrials(result.trials || []);
      setRows(result.receipts);
    } catch { setRows(false); }
    finally { setBusy(false); }
  }
  return <section className="mx-auto max-w-[1500px] px-4 pt-4 sm:px-8">
    <div className="rounded-2xl border border-vx-border bg-vx-panel p-4 text-sm text-vx-fg-body">
      <button type="button" onClick={refresh} disabled={busy}
        className="min-h-11 rounded-full border border-vx-border px-4 text-vx-accent">
        {busy ? t('app.seedance25.receipt.checking') : t('app.seedance25.receipt.check')}
      </button>
      {Array.isArray(rows) && trials.map(({ name, size, order }) => (
        <PrivateSample key={order.model_id} t={t} modelName={name} size={size} order={order} />
      ))}
      <div role="status">
        {rows === false && <p>{t('app.seedance25.receipt.error')}</p>}
        {rows?.length === 0 && <p>{t('app.seedance25.receipt.empty')}</p>}
        {Array.isArray(rows) && rows.map(row => <p key={row.job} className="mt-3">
          {row.job} · {t('app.seedance25.receipt.retail', { credits: row.credits })} · {row.charge
            ? <>{t('app.seedance25.receipt.cost', { paid: row.charge.billed, floor: row.charge.minimum })} · {row.charge.covered ? t('app.seedance25.receipt.pass') : t('app.seedance25.receipt.low')}</>
            : t('app.seedance25.receipt.unknown')}
        </p>)}
      </div>
    </div>
  </section>;
}

function PrivateSample({ t, modelName, size, order }) {
  const [status, setStatus] = useState('');
  const sent = useRef(false);
  // The private offer label follows the exact request and stays out of public help.
  const seconds = order.inputs.duration_seconds;
  const label = [t('app.seedance25.confirm'), modelName, size, seconds && seconds + 's',
    t('app.seedance25.receipt.retail', { credits: order.confirmed_credits })].filter(Boolean).join(' · ');
  async function runOnce() {
    if (sent.current) return;
    sent.current = true;
    setStatus(t('app.seedance25.wait'));
    try {
      const result = await gatewayFetch('/generations', {
        method: 'POST', body: JSON.stringify(order),
      });
      notifyBalanceChanged();
      setStatus(result.job_id || t('app.seedance25.receipt.unknown'));
    } catch (error) {
      setStatus(error.body?.job_id || error.code || t('app.seedance25.receipt.unknown'));
    }
  }
  return <div className="mt-3">
    <button type="button" disabled={!!status} onClick={runOnce}
      className="min-h-11 rounded-full border border-vx-border px-4 text-vx-accent disabled:opacity-50">
      {label}
    </button>
    <p role="status" className="mt-1 break-all">{status}</p>
  </div>;
}
