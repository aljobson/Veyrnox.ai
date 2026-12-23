'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { getStoredUserId, onSessionChange } from '../../../lib/authClient';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';
import { useCatalog } from '../../_lib/useCatalog';
import { canvasStorageKey, canvasWorkspaceFromStarter, serializeCanvasWorkspace } from '../../_lib/canvasWorkspace';
import {
  addCanvasV2Node, autoLayoutCanvasV2, openCanvasV2Spot, canvasV2FreeArea, canvasV2Inputs, canvasV2PromptFor, canvasV2StorageKey, connectCanvasV2, emptyCanvasV2,
  fitCanvasV2, parseWorkspaceAny, removeCanvasV2Node, revealCanvasV2Node, serializeCanvasV2, updateCanvasV2Node, upgradeV1Canvas, zoomCanvasV2,
} from '../../_lib/canvasV2Graph.mjs';
import { CANVAS_V2_EXAMPLE_ASSETS, FOREST_RELAY_KEYS, forestRelayExample } from '../../_lib/canvasV2Examples.mjs';
import { canvasV2AttemptKey, submitCanvasV2Run } from '../../_lib/canvasV2Run.js';
import { CanvasV2Board } from './CanvasV2Board';
import { CanvasV2Dock } from './CanvasV2Dock';
import { CanvasV2ActionBar } from './CanvasV2ActionBar';
import { CanvasV2Composer } from './CanvasV2Composer';
import { CanvasV2Starters } from './CanvasV2Starters';
import { CanvasV2Expanded, CanvasV2CommentDialog } from './CanvasV2Dialogs';
import { useCanvasV2Jobs } from './useCanvasV2Jobs';
import { pushJobHistory } from '../../_lib/jobHistory';

const NO_NODES = [];

const storage = () => { try { return window.localStorage; } catch { return null; } };
const actor = () => getStoredUserId() || 'guest';
const NOTICES = { price_changed: 'app.canvasV2.priceChanged', sign_in: 'app.canvasV2.signIn', insufficient_credits: 'app.canvasV2.insufficient', send_failed: 'app.canvasV2.sendFailed', empty_prompt: 'app.canvasV2.emptyPrompt', not_ready: 'app.canvasV2.catalogStale', no_job: 'app.canvasV2.sendFailed' };

export function CanvasV2Workspace({ requestedStarter = 'blank' }) {
  const { t } = useI18n();
  const { models, live } = useCatalog();
  const [owner, setOwner] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  const [viewport, setViewport] = useState({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState({ width: 0, height: 0 }); // the first fit waits for the measured board
  const [selectedId, setSelectedId] = useState(null);
  const [connecting, setConnecting] = useState(null);
  const [showEdges, setShowEdges] = useState(true);
  const [showMinimap, setShowMinimap] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState('');
  const [notice, setNotice] = useState('');
  const [composerNotice, setComposerNotice] = useState({ id: null, text: '' });
  const [expanded, setExpanded] = useState(null);
  const [commenting, setCommenting] = useState(null);
  const stageRef = useRef(null);
  const inFlight = useRef(new Set());
  const fitPending = useRef(true);

  const titles = useMemo(() => Object.fromEntries(Object.entries(FOREST_RELAY_KEYS).map(([name, key]) => [name, t(key)])), [t]);
  const v1Titles = useCallback(kind => kind === 'music-video' ? {
    direction: t('app.film.canvas.musicStarter.direction'), directionBody: t('app.film.canvas.musicStarter.directionBody'),
    song: t('app.film.canvas.musicStarter.song'), songBody: t('app.film.canvas.musicStarter.songBody'),
    performer: t('app.film.canvas.musicStarter.performer'), performerBody: t('app.film.canvas.musicStarter.performerBody'),
    image: t('app.film.canvas.musicStarter.image'), video: t('app.film.canvas.musicStarter.video'),
  } : {
    prompt: t('app.film.canvas.starterTitle.prompt'), reference: t('app.film.canvas.starterTitle.reference'),
    image: t('app.film.canvas.starterTitle.image'), video: t('app.film.canvas.starterTitle.video'),
  }, [t]);
  const starterBoard = useCallback(kind => {
    if (kind === 'example') return forestRelayExample(titles);
    if (kind === 'blank') return emptyCanvasV2('blank');
    return upgradeV1Canvas(serializeCanvasWorkspace(canvasWorkspaceFromStarter(kind, v1Titles(kind))));
  }, [titles, v1Titles]);

  const persist = useCallback((next, account) => {
    try { storage()?.setItem(canvasV2StorageKey(account), serializeCanvasV2(next)); return true; }
    catch { setNotice(t('app.canvasV2.saveFailed')); return false; }
  }, [t]);

  // V2 first, then a one-time read of the V1 canvas (its key stays), then the requested starter or the example.
  useEffect(() => {
    const load = () => {
      const account = actor();
      let v2 = null, v1 = null;
      try { v2 = storage()?.getItem(canvasV2StorageKey(account)); v1 = storage()?.getItem(canvasStorageKey(account)); } catch { /* start fresh below */ }
      const saved = parseWorkspaceAny(v2, v1, { allowList: CANVAS_V2_EXAMPLE_ASSETS });
      const next = saved || starterBoard(requestedStarter === 'film' || requestedStarter === 'music-video' ? requestedStarter : 'example');
      if (!saved) persist(next, account);
      setOwner(account);
      setWorkspace(next);
      setSelectedId(null);
      setConnecting(null);
      fitPending.current = true;
    };
    load();
    return onSessionChange(load);
  }, [requestedStarter, starterBoard, persist]);

  const ready = workspace !== null;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(stage);
    return () => observer.disconnect();
  }, [ready]);

  useEffect(() => {
    if (!workspace || !fitPending.current || size.width < 50) return;
    fitPending.current = false;
    setViewport(fitCanvasV2(workspace.nodes, size.width, size.height));
  }, [workspace, size]);

  const commit = useCallback(change => {
    setWorkspace(current => {
      if (!current) return current;
      const next = change(current);
      if (next !== current && owner) persist(next, owner);
      return next;
    });
  }, [owner, persist]);

  const patchNode = useCallback((id, patch) => commit(current => {
    const node = current.nodes.find(item => item.id === id);
    if (!node) return current;
    const value = typeof patch === 'function' ? patch(node) : patch;
    return value ? updateCanvasV2Node(current, id, value) : current;
  }), [commit]);

  useCanvasV2Jobs(workspace?.nodes || NO_NODES, patchNode);

  const create = async (node, choice) => {
    if (!choice || inFlight.current.has(node.id)) return;
    inFlight.current.add(node.id);
    const key = canvasV2AttemptKey(node.run, makeIdempotencyKey);
    setComposerNotice({ id: node.id, text: '' });
    patchNode(node.id, { model: choice.model.id, run: { state: 'submitting', idempotencyKey: key } });
    const prompt = canvasV2PromptFor(workspace, node.id);
    const run = await submitCanvasV2Run({ fetcher: gatewayFetch, model: choice.model, prompt, settings: node.settings, price: choice.price, idempotencyKey: key });
    inFlight.current.delete(node.id);
    const { error, expectedCredits, ...saved } = run;
    patchNode(node.id, { run: error && run.state !== 'failed' ? { state: 'idle' } : { ...saved, ...(error ? { error } : {}) } });
    if (run.state === 'queued') {
      notifyBalanceChanged();
      pushJobHistory({ job_id: run.jobId, model_id: choice.model.id, name: choice.model.name, credits: run.confirmedCredits, prompt });
    }
    if (error) setComposerNotice({ id: node.id, text: t(NOTICES[error] || 'app.canvasV2.sendFailed', { credits: expectedCredits ?? '' }) });
  };

  const choose = id => {
    if (confirming !== id && workspace.nodes.length) { setConfirming(id); return; }
    const next = starterBoard(id);
    commit(() => next);
    setMenu(false); setConfirming(''); setSelectedId(null);
    fitPending.current = true;
  };

  const select = id => {
    setSelectedId(id);
    setConnecting(null);
    const node = workspace.nodes.find(item => item.id === id);
    if (node) setViewport(current => revealCanvasV2Node(current, node, size));
  };
  const selected = workspace?.nodes.find(item => item.id === selectedId) || null;
  const free = canvasV2FreeArea(size);

  const zoomBy = factor => setViewport(current => zoomCanvasV2(current, current.zoom * factor, { x: size.width / 2, y: size.height / 2 }));
  const center = (x, y) => setViewport(current => ({ ...current, x: Math.round(size.width / 2 - x * current.zoom), y: Math.round(size.height / 2 - y * current.zoom) }));
  const add = type => {
    const centre = { x: Math.round((size.width / 2 - viewport.x) / viewport.zoom - 144), y: Math.round((size.height / 2 - viewport.y) / viewport.zoom - 124) };
    const at = openCanvasV2Spot(workspace, centre);
    setViewport(current => revealCanvasV2Node(current, at, size));
    commit(current => {
      const next = addCanvasV2Node(current, type, { ...at, title: t(`app.canvasV2.node.${type}`) });
      if (next !== current) setSelectedId(next.nodes[next.nodes.length - 1].id);
      return next;
    });
  };

  if (!workspace) return <p role="status" className="px-4 py-12 text-sm text-vx-fg-muted">{t('app.canvasV2.loading')}</p>;

  const starters = [
    { id: 'example', label: titles.board },
    { id: 'blank', label: t('app.canvasV2.startBlank') },
    { id: 'film', label: t('app.film.canvas.starter.film') },
    { id: 'music-video', label: t('app.film.canvas.starter.music-video') },
  ].map(item => ({ ...item, workspace: starterBoard(item.id) }));

  return <div data-assistant-target="canvas.workspace" className="relative h-[calc(100dvh-4rem)] min-h-[32rem] w-full overflow-hidden bg-[#202227] text-[#F7F8FA]">
    <CanvasV2Board workspace={workspace} viewport={viewport} setViewport={setViewport} size={size} stageRef={stageRef}
      selectedId={selectedId} onSelect={select} connecting={connecting}
      onPort={node => setConnecting(current => current === node.id ? null : node.id)}
      onReceive={node => { commit(current => connectCanvasV2(current, connecting, node.id)); setConnecting(null); }}
      onMove={(id, x, y) => patchNode(id, { x, y })} showEdges={showEdges}
      overlay={rect => <div className="pointer-events-none absolute flex -translate-y-full" style={{ left: free.left, width: Math.max(0, free.right - free.left), top: Math.max(64, rect.top - 8) }}>
        <span aria-hidden="true" style={{ flex: `0 1 ${Math.max(0, rect.left - free.left)}px` }} />
        <div className="pointer-events-auto min-w-0 max-w-full flex-none" onWheel={event => event.stopPropagation()}>
          <CanvasV2ActionBar node={selected} onExpand={() => setExpanded(selected.id)} onComment={() => setCommenting(selected.id)} onNotice={setNotice}
            onRemove={() => { commit(current => removeCanvasV2Node(current, selected.id)); setSelectedId(null); }} />
        </div>
      </div>} />

    {selected && <div onWheel={event => event.stopPropagation()}
      className="absolute inset-x-3 bottom-[5.5rem] z-10 max-h-[36%] overflow-y-auto rounded-2xl md:inset-x-auto md:end-3 md:top-[4.75rem] md:max-h-none md:w-[26rem]">
      <CanvasV2Composer node={selected} inputs={canvasV2Inputs(workspace, selected.id)} models={models || []} live={live}
        onChange={patch => patchNode(selected.id, patch)} onCreate={choice => create(selected, choice)}
        notice={composerNotice.id === selected.id ? composerNotice.text : ''} />
    </div>}

    <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
      <div className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-2xl border border-[#34373F] bg-[#111216]/95 p-1 ps-3">
        <h1 className="max-w-[40vw] truncate text-sm font-black">{workspace.title || t('app.canvasV2.untitled')}</h1>
        {workspace.kind === 'example' && <span className="rounded-full bg-vx-accent/15 px-2 py-0.5 text-[11px] font-bold text-vx-accent">{t(FOREST_RELAY_KEYS.badge)}</span>}
        <button type="button" aria-expanded={menu} onClick={() => { setMenu(!menu); setConfirming(''); }}
          className="min-h-11 rounded-xl px-3 text-xs font-bold hover:bg-[#202227]">{t('app.canvasV2.menu')}</button>
      </div>
      <p role="status" className="pointer-events-auto max-w-md rounded-2xl bg-[#111216]/90 px-3 py-2 text-xs text-[#B6BBC5]">
        {notice || (connecting ? t('app.canvasV2.connectHint') : t(owner === 'guest' ? 'app.canvasV2.guestSave' : 'app.canvasV2.accountSave'))}
      </p>
    </div>
    {menu && <CanvasV2Starters starters={starters} confirming={confirming} onChoose={choose} onClose={() => setMenu(false)} />}

    <CanvasV2Dock nodes={workspace.nodes} viewport={viewport} size={size} showMinimap={showMinimap} setShowMinimap={setShowMinimap}
      showEdges={showEdges} setShowEdges={setShowEdges} onAutoLayout={() => { commit(autoLayoutCanvasV2); fitPending.current = true; }}
      onFit={() => setViewport(fitCanvasV2(workspace.nodes, size.width, size.height))} onZoom={zoomBy} onCenter={center} onAdd={add} />

    {expanded && workspace.nodes.find(node => node.id === expanded) && <CanvasV2Expanded node={workspace.nodes.find(node => node.id === expanded)} onClose={() => setExpanded(null)} />}
    {commenting && workspace.nodes.find(node => node.id === commenting) && <CanvasV2CommentDialog node={workspace.nodes.find(node => node.id === commenting)} onClose={() => setCommenting(null)}
      onSave={comment => { patchNode(commenting, { comment }); setCommenting(null); }} />}
  </div>;
}
