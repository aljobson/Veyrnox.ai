'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { getStoredSession, getStoredUserId, onSessionChange } from '../../../lib/authClient';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';
import { accountLabel } from '../../_lib/account';
import { useCatalog } from '../../_lib/useCatalog';
import { canvasStorageKey, canvasWorkspaceFromStarter, serializeCanvasWorkspace } from '../../_lib/canvasWorkspace';
import {
  CANVAS_V2_NODE, CANVAS_V2_PORT_Y, addCanvasV2Node, addLinkedCanvasV2Node, autoLayoutCanvasV2, openCanvasV2Spot, canvasV2ComposerPlace, canvasV2ImageReferences, canvasV2Inputs,
  canvasV2PromptFor, canvasV2StorageKey, connectCanvasV2, disconnectCanvasV2, emptyCanvasV2, fitCanvasV2, parseWorkspaceAny, removeCanvasV2Node, revealCanvasV2Node,
  serializeCanvasV2, updateCanvasV2Node, upgradeV1Canvas, wouldCycle, zoomCanvasV2,
} from '../../_lib/canvasV2Graph.mjs';
import { CANVAS_V2_EXAMPLE_ASSETS, FOREST_RELAY_KEYS, forestRelayExample } from '../../_lib/canvasV2Examples.mjs';
import { canvasV2AttemptKey, canvasV2Fingerprint, submitCanvasV2Run } from '../../_lib/canvasV2Run.js';
import { CanvasV2Board } from './CanvasV2Board';
import { CanvasV2Dock, CanvasV2ViewBar } from './CanvasV2Dock';
import { CanvasV2ActionBar } from './CanvasV2ActionBar';
import { CanvasV2Composer } from './CanvasV2Composer';
import { CanvasV2AddMenu } from './CanvasV2AddMenu';
import { CanvasV2Assets } from './CanvasV2Assets';
import { CanvasV2Header } from './CanvasV2Header';
import { CanvasV2Panel } from './CanvasV2Panel';
import { CanvasV2MenuItem, CanvasV2Popover } from './CanvasV2Popover';
import { Icon } from '../Icon';
import { CanvasV2Expanded, CanvasV2CommentDialog } from './CanvasV2Dialogs';
import { useCanvasV2Jobs } from './useCanvasV2Jobs';
import { pushJobHistory } from '../../_lib/jobHistory';

const NO_NODES = [];
const COMPACT = 820; // below this board width the two bottom toolbars would touch
const ACTIONS_WIDTH = 408;
const NOTICE_MS = 6000;
const WIDE_SCREEN = '(min-width: 1024px)';
const isTyping = target => target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable]'));

const storage = () => { try { return window.localStorage; } catch { return null; } };
const actor = () => getStoredUserId() || 'guest';
const NOTICES = { price_changed: 'app.canvasV2.priceChanged', sign_in: 'app.canvasV2.signIn', insufficient_credits: 'app.canvasV2.insufficient', send_failed: 'app.canvasV2.sendFailed', empty_prompt: 'app.canvasV2.emptyPrompt', not_ready: 'app.canvasV2.catalogStale', no_job: 'app.canvasV2.sendFailed', refused: 'app.canvasV2.refused', too_many: 'app.canvasV2.tooMany' };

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
  const [panel, setPanel] = useState(false);
  const [name, setName] = useState('');
  const [hand, setHand] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [grown, setGrown] = useState(false); // the composer at its taller size
  const [files, setFiles] = useState(null); // the files drawer: { tab, targetId }
  const [confirming, setConfirming] = useState('');
  const [notice, setNotice] = useState('');
  const [composerNotice, setComposerNotice] = useState({ id: null, text: '' });
  const [expanded, setExpanded] = useState(null);
  const [commenting, setCommenting] = useState(null);
  const stageRef = useRef(null);
  const inFlight = useRef(new Set());
  const ownerRef = useRef(null);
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
      ownerRef.current = account;
      setOwner(account);
      setFiles(null); setExpanded(null); setCommenting(null); // nothing of the last account stays open
      setName((accountLabel(getStoredSession())?.name || '').split(' ')[0]);
      setWorkspace(next);
      setSelectedId(null);
      setConnecting(null);
      fitPending.current = true;
    };
    load();
    return onSessionChange(load);
  }, [requestedStarter, starterBoard, persist]);

  useEffect(() => { setPanel(window.matchMedia(WIDE_SCREEN).matches); }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const key = event => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      if (event.key === 'v' || event.key === 'V') setHand(false);
      if (event.key === 'h' || event.key === 'H') setHand(true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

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

  // A change started under one account never lands on another account's board.
  const commit = useCallback(change => {
    if (ownerRef.current !== owner) return;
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

  const patchSaved = (account, id, patch) => {
    let board = null;
    try { board = parseWorkspaceAny(storage()?.getItem(canvasV2StorageKey(account)), null, { allowList: CANVAS_V2_EXAMPLE_ASSETS }); } catch { /* storage is blocked; there is no board to update */ }
    if (board?.nodes.some(item => item.id === id)) persist(updateCanvasV2Node(board, id, patch), account);
  };

  useCanvasV2Jobs(workspace?.nodes || NO_NODES, patchNode);

  const create = async (node, choice) => {
    const flight = `${owner}:${node.id}`; // two accounts can hold cards with the same id
    if (!choice || inFlight.current.has(flight)) return;
    inFlight.current.add(flight);
    const prompt = canvasV2PromptFor(workspace, node.id);
    const references = node.settings?.refs === false ? [] : canvasV2ImageReferences(workspace, node.id);
    const request = { model: choice.model, prompt, settings: node.settings, references, price: choice.price };
    const sent = canvasV2Fingerprint(request);
    const key = canvasV2AttemptKey(node.run, makeIdempotencyKey, sent);
    setComposerNotice({ id: node.id, text: '' });
    patchNode(node.id, { model: choice.model.id, run: { state: 'submitting', idempotencyKey: key, sent } });
    const run = await submitCanvasV2Run({ fetcher: gatewayFetch, ...request, idempotencyKey: key });
    inFlight.current.delete(flight);
    const { error, expectedCredits, ...saved } = run;
    const patch = { run: error && run.state !== 'failed' ? { state: 'idle' } : { ...saved, ...(error ? { error, sent } : {}) } };
    // The account changed while this was sent: the result belongs on the board of the account that paid for it.
    if (ownerRef.current !== owner) { patchSaved(owner, node.id, patch); return; }
    patchNode(node.id, patch);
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
    setConfirming(''); setSelectedId(null); setFiles(null);
    if (!window.matchMedia(WIDE_SCREEN).matches) setPanel(false);
    fitPending.current = true;
  };

  const select = id => {
    setSelectedId(id);
    setConnecting(null);
    setGrown(false);
    const node = workspace.nodes.find(item => item.id === id);
    if (node) setViewport(current => revealCanvasV2Node(current, node, size));
  };
  const selected = workspace?.nodes.find(item => item.id === selectedId) || null;

  const zoomBy = factor => setViewport(current => zoomCanvasV2(current, current.zoom * factor, { x: size.width / 2, y: size.height / 2 }));
  const center = (x, y) => setViewport(current => ({ ...current, x: Math.round(size.width / 2 - x * current.zoom), y: Math.round(size.height / 2 - y * current.zoom) }));
  // Every way to add a card ends here: the change is worked out once, saved, and the new card opened and brought into view.
  const place = change => {
    const next = change(workspace);
    if (next === workspace) { setNotice(t('app.canvasV2.boardFull')); return false; }
    commit(change);
    const added = next.nodes[next.nodes.length - 1];
    setSelectedId(added.id);
    setConnecting(null);
    setViewport(current => revealCanvasV2Node(current, added, size));
    return true;
  };
  const add = (type, input = {}) => {
    const centre = { x: Math.round((size.width / 2 - viewport.x) / viewport.zoom - CANVAS_V2_NODE.width / 2), y: Math.round((size.height / 2 - viewport.y) / viewport.zoom - CANVAS_V2_NODE.height / 2) };
    return place(current => addCanvasV2Node(current, type, { title: t(`app.canvasV2.node.${type}`), ...input, ...openCanvasV2Spot(current, centre) }));
  };
  const addAfter = (anchor, type, input = {}) => place(current => addLinkedCanvasV2Node(current, anchor.id, type, 'after', { title: t(`app.canvasV2.node.${type}`), ...input }));
  const describe = (type, body) => {
    const added = selected && type !== 'prompt' ? addAfter(selected, type, { body }) : add(type, { body });
    if (added && !window.matchMedia(WIDE_SCREEN).matches) setPanel(false);
    return added;
  };

  if (!workspace) return <p role="status" className="px-4 py-12 text-sm text-vx-fg-muted">{t('app.canvasV2.loading')}</p>;

  const starters = [
    { id: 'example', label: titles.board },
    { id: 'blank', label: t('app.canvasV2.startBlank') },
    { id: 'film', label: t('app.film.canvas.starter.film') },
    { id: 'music-video', label: t('app.film.canvas.starter.music-video') },
  ].map(item => ({ ...item, workspace: starterBoard(item.id) }));
  const target = files?.targetId ? workspace.nodes.find(node => node.id === files.targetId) || null : null;
  const pickNode = node => {
    if (target) commit(current => connectCanvasV2(current, node.id, target.id)); else select(node.id);
    setFiles(null);
  };
  const pickCreation = item => {
    const input = { title: item.title || t(`app.canvasV2.node.${item.type}`), media: { kind: item.type, jobId: item.id } };
    if (target) commit(current => addLinkedCanvasV2Node(current, target.id, item.type, 'before', input)); else add(item.type, input);
    setFiles(null);
  };
  const compact = size.width < COMPACT;
  const onScreen = selected && {
    left: viewport.x + selected.x * viewport.zoom, top: viewport.y + selected.y * viewport.zoom,
    width: CANVAS_V2_NODE.width * viewport.zoom, bottom: viewport.y + (selected.y + CANVAS_V2_NODE.height) * viewport.zoom,
  };
  const composerAt = onScreen && canvasV2ComposerPlace(onScreen, size, grown);
  const actionsWidth = Math.min(ACTIONS_WIDTH, size.width - 24);
  const saved = t(owner === 'guest' ? 'app.canvasV2.guestSave' : 'app.canvasV2.accountSave');
  const said = notice || (connecting ? t('app.canvasV2.connectHint') : '');

  return <div data-assistant-target="canvas.workspace" className="relative flex h-[calc(100dvh-4rem)] min-h-[32rem] w-full overflow-hidden bg-[#111216] text-[#F7F8FA]">
    <h1 className="sr-only">{workspace.title || t('app.canvasV2.untitled')}</h1>
    <CanvasV2Header title={workspace.title} onTitle={title => commit(current => ({ ...current, title }))} panel={panel} setPanel={setPanel} saved={saved} />
    {panel && <CanvasV2Panel name={owner === 'guest' ? '' : name} starters={starters} confirming={confirming} onChoose={choose} source={selected} onDescribe={describe} onClose={() => setPanel(false)} />}

    <div className="relative min-w-0 flex-1 overflow-hidden lg:rounded-ss-2xl">
      <CanvasV2Board workspace={workspace} viewport={viewport} setViewport={setViewport} size={size} stageRef={stageRef}
        selectedId={selectedId} onSelect={select} connecting={connecting} hand={hand} onDragging={setDragging}
        onReceive={node => { commit(current => connectCanvasV2(current, connecting, node.id)); setConnecting(null); }}
        onMove={(id, x, y) => patchNode(id, { x, y })} showEdges={showEdges}
        overlay={rect => <>
          <div className="pointer-events-none absolute flex -translate-y-full justify-center" style={{ width: actionsWidth, left: Math.min(Math.max(12, rect.left + rect.width / 2 - actionsWidth / 2), size.width - 12 - actionsWidth), top: Math.max(60, rect.top - 4) }}>
            <div className="pointer-events-auto min-w-0" onWheel={event => event.stopPropagation()}>
              <CanvasV2ActionBar node={selected} onExpand={() => setExpanded(selected.id)} onComment={() => setCommenting(selected.id)} onNotice={setNotice}
                onRemove={() => { commit(current => removeCanvasV2Node(current, selected.id)); setSelectedId(null); }} />
            </div>
          </div>
          <CanvasV2Popover key={selected.id} label={t('app.canvasV2.addAfter', { title: selected.title || t(`app.canvasV2.node.${selected.type}`) })} wrapperClassName="absolute z-20"
            style={{ left: Math.min(rect.left + rect.width, size.width - 48), top: rect.top + CANVAS_V2_PORT_Y * viewport.zoom - 22 }} panelClassName={rect.left + rect.width + 240 > size.width ? 'right-0 top-11' : 'left-0 top-11'}
            triggerClassName="inline-flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-vx-accent"
            trigger={<span className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#8A8F9B] bg-[#202227] text-[#F7F8FA]"><Icon name="plus" size={14} /></span>}>
            {close => <CanvasV2AddMenu types={['image', 'video', 'audio']} onAdd={type => { close(); addAfter(selected, type); }}>
              <CanvasV2MenuItem icon="arrowRight" label={t('app.canvasV2.connectExisting')} onClick={() => { close(); setConnecting(selected.id); }} />
            </CanvasV2AddMenu>}
          </CanvasV2Popover>
        </>} />

      {composerAt && !dragging && !connecting && <div className="absolute z-10" style={composerAt}>
        <CanvasV2Composer node={selected} inputs={canvasV2Inputs(workspace, selected.id)} references={canvasV2ImageReferences(workspace, selected.id).length} models={models || []} live={live}
          onChange={patch => patchNode(selected.id, patch)} onCreate={choice => create(selected, choice)}
          onAddInput={() => setFiles({ tab: 'canvas', targetId: selected.id })}
          onRemoveInput={id => commit(current => disconnectCanvasV2(current, current.edges.find(edge => edge.from === id && edge.to === selected.id)?.id))}
          expanded={grown} onExpand={() => setGrown(!grown)} notice={composerNotice.id === selected.id ? composerNotice.text : ''} />
      </div>}

      <p role="status" className={`pointer-events-none absolute left-1/2 top-3 z-20 max-w-[90%] -translate-x-1/2 rounded-xl bg-[#111216] px-4 py-2 text-sm ${said ? '' : 'sr-only'}`}>{said}</p>

      {!(compact && selected) && <CanvasV2ViewBar compact={compact} nodes={workspace.nodes} viewport={viewport} size={size} showMinimap={showMinimap} setShowMinimap={setShowMinimap}
        showEdges={showEdges} setShowEdges={setShowEdges} onAutoLayout={() => { commit(autoLayoutCanvasV2); fitPending.current = true; }}
        onFit={() => setViewport(fitCanvasV2(workspace.nodes, size.width, size.height))} onZoom={zoomBy} onCenter={center} />}
      <CanvasV2Dock onAdd={add} hand={hand} setHand={setHand} onAssets={() => setFiles({ tab: 'canvas' })} onHistory={() => setFiles({ tab: 'creations' })} />
      {files && <CanvasV2Assets nodes={workspace.nodes} models={models} tab={files.tab} setTab={tab => setFiles({ ...files, tab })} signedIn={owner !== 'guest'} target={target}
        canConnect={node => target && node.id !== target.id && !workspace.edges.some(edge => edge.from === node.id && edge.to === target.id) && !wouldCycle(workspace.edges, node.id, target.id)}
        onPickNode={pickNode} onPickCreation={pickCreation} onClose={() => setFiles(null)} />}
    </div>

    {expanded && workspace.nodes.find(node => node.id === expanded) && <CanvasV2Expanded node={workspace.nodes.find(node => node.id === expanded)} onClose={() => setExpanded(null)} />}
    {commenting && workspace.nodes.find(node => node.id === commenting) && <CanvasV2CommentDialog node={workspace.nodes.find(node => node.id === commenting)} onClose={() => setCommenting(null)}
      onSave={comment => { patchNode(commenting, { comment }); setCommenting(null); }} />}
  </div>;
}
