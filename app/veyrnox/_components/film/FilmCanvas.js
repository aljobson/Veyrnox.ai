'use client';
import { publicModelId, internalModelId } from '../../../../lib/publicModelIds.js';
import { useI18n } from '../../../../components/I18nProvider';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '../Button';
import { FilmField } from './FilmFields';
import { FilmPromptOutput } from './FilmPromptOutput';
import {
  FILM_CANVAS_GENERATION_TYPES,
  FILM_CANVAS_NODE_TYPES,
  FILM_CANVAS_WORLD,
  FILM_CANVAS_ZOOM,
  addFilmCanvasNode,
  connectFilmCanvasNodes,
  duplicateFilmCanvasBranch,
  filmCanvas,
  filmCanvasGenerationPrompt,
  fitFilmCanvas,
  removeFilmCanvasEdge,
  removeFilmCanvasNode,
  setFilmCanvasZoom,
  starterFilmCanvas,
  updateFilmCanvasNode,
} from '../../_lib/filmCanvas';

const NODE_WIDTH = 280;
const NODE_PORT_Y = 66;
const LABEL_KEYS = { prompt: 'prompt', reference: 'reference', image: 'image', video: 'video', audio: 'audio' };
const BODY_LABEL_KEYS = { prompt: 'prompt', reference: 'reference', image: 'image', video: 'video', audio: 'audio' };

function nodePosition(node, transient) {
  return transient?.id === node.id ? transient : node;
}

function edgePath(source, target, transient) {
  const start = nodePosition(source, transient);
  const end = nodePosition(target, transient);
  const x1 = start.x + NODE_WIDTH;
  const y1 = start.y + NODE_PORT_Y;
  const x2 = end.x;
  const y2 = end.y + NODE_PORT_Y;
  const bend = Math.max(80, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}

export function FilmCanvas({ film, update, models = [], live, showHeader = true }) {
  const { t } = useI18n();
  const nodeLabel = type => t(`app.film.canvas.nodeType.${LABEL_KEYS[type]}`);
  const bodyLabel = type => t(`app.film.canvas.bodyLabel.${BODY_LABEL_KEYS[type]}`);
  const canvas = filmCanvas(film.canvas);
  const [selected, setSelected] = useState(canvas.nodes[0]?.id || '');
  const [connecting, setConnecting] = useState('');
  const [notice, setNotice] = useState('');
  const [transient, setTransient] = useState(null);
  const [panMode, setPanMode] = useState(false);
  const [wideZoom, setWideZoom] = useState(FILM_CANVAS_ZOOM.min);
  const [deleteArmed, setDeleteArmed] = useState('');
  // Below the smallest saved zoom the wider look lives in this page only.
  const zoom = canvas.zoom === FILM_CANVAS_ZOOM.min ? wideZoom : canvas.zoom;
  const viewport = useRef(null);
  const drag = useRef(null);
  const pan = useRef(null);
  const selectedNode = canvas.nodes.find(node => node.id === selected) || null;
  const handoffPrompt = selectedNode ? filmCanvasGenerationPrompt(canvas, selectedNode.id) : '';
  const sourceNode = canvas.nodes.find(node => node.id === connecting) || null;
  const nodesById = new Map(canvas.nodes.map(node => [node.id, node]));

  const commit = next => update({ ...film, canvas: next });
  const add = type => {
    try {
      const nodeModel = type === 'image' ? film.stack.image : type === 'video' ? film.stack.video : '';
      const next = addFilmCanvasNode(canvas, type, { model: nodeModel });
      commit(next); setSelected(next.nodes.at(-1).id); setDeleteArmed(''); setNotice(t('app.film.canvas.notice.added', { type: nodeLabel(type) }));
    } catch (error) { setNotice(error.message); }
  };
  const edit = patch => selectedNode && commit(updateFilmCanvasNode(canvas, selectedNode.id, patch));
  const connect = target => {
    if (!connecting) return;
    try {
      commit(connectFilmCanvasNodes(canvas, connecting, target));
      setNotice(t('app.film.canvas.notice.connected', { source: sourceNode?.title || t('app.film.canvas.sourceFallback'), target: nodesById.get(target)?.title || t('app.film.canvas.targetFallback') }));
      setConnecting('');
    } catch (error) { setNotice(error.message); }
  };
  const duplicate = () => {
    if (!selectedNode) return;
    try { const next = duplicateFilmCanvasBranch(canvas, selectedNode.id, t('app.film.canvas.branchSuffix')); commit(next); setSelected(next.nodes.at(-1).id); setNotice(t('app.film.canvas.notice.duplicated')); }
    catch (error) { setNotice(error.message); }
  };
  const remove = () => {
    if (!selectedNode) return;
    if (deleteArmed !== selectedNode.id) { setDeleteArmed(selectedNode.id); setNotice(t('app.film.canvas.notice.confirmDelete')); return; }
    const next = removeFilmCanvasNode(canvas, selectedNode.id); commit(next); setSelected(next.nodes[0]?.id || ''); setDeleteArmed(''); setConnecting(''); setNotice(t('app.film.canvas.notice.removed'));
  };
  const setZoom = wanted => {
    const next = setFilmCanvasZoom(canvas, wanted);
    setWideZoom(Math.max(FILM_CANVAS_ZOOM.widest, Math.min(FILM_CANVAS_ZOOM.min, wanted)));
    commit(next);
  };
  const fit = () => {
    const view = viewport.current && fitFilmCanvas(canvas, viewport.current.clientWidth, viewport.current.clientHeight);
    if (!view) return;
    setZoom(view.zoom);
    requestAnimationFrame(() => { if (viewport.current) { viewport.current.scrollLeft = Math.max(0, view.left * view.zoom - view.margin); viewport.current.scrollTop = Math.max(0, view.top * view.zoom - view.margin); } });
  };
  const startDrag = (event, node) => {
    if (panMode || event.button !== 0) return;
    event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: node.id, startX: event.clientX, startY: event.clientY, x: node.x, y: node.y };
    setSelected(node.id); setDeleteArmed('');
  };
  const moveDrag = event => {
    if (!drag.current) return;
    setTransient({ id: drag.current.id, x: drag.current.x + (event.clientX - drag.current.startX) / zoom, y: drag.current.y + (event.clientY - drag.current.startY) / zoom });
  };
  const endDrag = event => {
    if (!drag.current) return;
    const position = { x: drag.current.x + (event.clientX - drag.current.startX) / zoom, y: drag.current.y + (event.clientY - drag.current.startY) / zoom };
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    commit(updateFilmCanvasNode(canvas, drag.current.id, { x: position.x, y: position.y }));
    drag.current = null; setTransient(null);
  };
  const startPan = event => {
    if (!panMode || event.button !== 0 || !viewport.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pan.current = { startX: event.clientX, startY: event.clientY, left: viewport.current.scrollLeft, top: viewport.current.scrollTop };
  };
  const movePan = event => {
    if (!pan.current || !viewport.current) return;
    viewport.current.scrollLeft = pan.current.left - (event.clientX - pan.current.startX);
    viewport.current.scrollTop = pan.current.top - (event.clientY - pan.current.startY);
  };
  const endPan = event => { if (pan.current) event.currentTarget.releasePointerCapture?.(event.pointerId); pan.current = null; };

  return <section {...(showHeader ? { 'aria-labelledby': 'film-canvas-title' } : { 'aria-label': t('app.film.canvas.workspace') })} className="space-y-4">
    {showHeader && <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="font-vx-mono text-[10px] uppercase tracking-[0.16em] text-vx-fg-faint">{t('app.film.canvas.eyebrow')}</p><h2 id="film-canvas-title" className="mt-1 text-xl font-black">{t('app.film.canvas.title')}</h2><p className="mt-1 max-w-2xl text-sm text-vx-fg-muted">{t('app.film.canvas.intro')}</p></div>
      {!canvas.nodes.length && <Button size="sm" onClick={() => { const next = starterFilmCanvas(film, { prompt: t('app.film.canvas.starterTitle.prompt'), reference: t('app.film.canvas.starterTitle.reference'), image: t('app.film.canvas.starterTitle.image'), video: t('app.film.canvas.starterTitle.video') }); commit(next); setSelected(next.nodes[0].id); setNotice(t('app.film.canvas.notice.starter')); }}>{t('app.film.canvas.starter')}</Button>}
    </div>}
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-vx-border bg-vx-panel p-2" aria-label={t('app.film.canvas.toolbar')}>
      {FILM_CANVAS_NODE_TYPES.map(type => <Button key={type} variant="ghost" size="sm" className="min-h-11" onClick={() => add(type)}>+ {nodeLabel(type)}</Button>)}
      <span className="mx-1 hidden h-7 w-px bg-vx-border sm:block" aria-hidden="true"/>
      <Button variant={panMode ? 'primary' : 'ghost'} size="sm" className="min-h-11" aria-pressed={panMode} onClick={() => setPanMode(value => !value)}>{panMode ? t('app.film.canvas.panOn') : t('app.film.canvas.pan')}</Button>
      <Button variant="ghost" size="sm" className="min-h-11 min-w-11 justify-center" onClick={() => setZoom(zoom - 0.1)} disabled={zoom <= FILM_CANVAS_ZOOM.widest} aria-label={t('app.film.canvas.zoomOut')}>−</Button>
      <span className="min-w-12 text-center font-vx-mono text-xs text-vx-fg-muted">{Math.round(zoom * 100)}%</span>
      <Button variant="ghost" size="sm" className="min-h-11 min-w-11 justify-center" onClick={() => setZoom(zoom + 0.1)} disabled={zoom >= FILM_CANVAS_ZOOM.max} aria-label={t('app.film.canvas.zoomIn')}>+</Button>
      <Button variant="ghost" size="sm" className="min-h-11" onClick={fit} disabled={!canvas.nodes.length}>{t('app.film.canvas.fit')}</Button>
    </div>
    {connecting && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-vx-accent bg-vx-panel px-4 py-3 text-sm"><span>{t('app.film.canvas.connecting', { source: sourceNode?.title })}</span><button type="button" className="min-h-11 px-2 font-semibold text-vx-accent" onClick={() => setConnecting('')}>{t('app.film.canvas.cancelConnection')}</button></div>}
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      {/* Card places count from the left in every language, so the board does too. Each text keeps its own direction. */}
      {/* On a touch screen a swipe belongs to the page until Pan is on, so the canvas never traps the finger. */}
      <div ref={viewport} dir="ltr" tabIndex={0} className={`h-[68dvh] min-h-[560px] ${panMode ? 'overflow-auto' : 'overflow-auto pointer-coarse:overflow-hidden'} rounded-2xl border border-vx-border bg-vx-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent`} aria-label={t('app.film.canvas.workspace')}>
        <div style={{ width: FILM_CANVAS_WORLD.width * zoom, height: FILM_CANVAS_WORLD.height * zoom }}>
          <div onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}
            className={`relative ${panMode ? 'touch-none cursor-grab active:cursor-grabbing' : ''}`}
            style={{ width: FILM_CANVAS_WORLD.width, height: FILM_CANVAS_WORLD.height, transform: `scale(${zoom})`, transformOrigin: 'top left', backgroundImage: 'radial-gradient(rgb(var(--vx-border) / 0.55) 1px, transparent 1px)', backgroundSize: '24px 24px' }}>
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible" width={FILM_CANVAS_WORLD.width} height={FILM_CANVAS_WORLD.height}>
              {canvas.edges.map(edge => {
                const source = nodesById.get(edge.source), target = nodesById.get(edge.target);
                return source && target ? <path key={edge.id} d={edgePath(source, target, transient)} fill="none" stroke="rgb(var(--vx-accent) / 0.72)" strokeWidth="2" vectorEffect="non-scaling-stroke"/> : null;
              })}
            </svg>
            {!canvas.nodes.length && <div className="absolute left-16 top-16 max-w-sm rounded-2xl border border-dashed border-vx-border bg-vx-panel p-6"><p dir="auto" className="font-bold">{t('app.film.canvas.emptyTitle')}</p><p dir="auto" className="mt-2 text-sm text-vx-fg-muted">{t('app.film.canvas.emptyBody')}</p></div>}
            {canvas.nodes.map(node => {
              const position = nodePosition(node, transient);
              const incoming = canvas.edges.filter(edge => edge.target === node.id).length;
              const generation = FILM_CANVAS_GENERATION_TYPES.includes(node.type);
              return <article key={node.id} aria-label={t('app.film.canvas.nodeAria', { type: nodeLabel(node.type), title: node.title })} className={`absolute rounded-2xl border bg-vx-panel-raised shadow-lg shadow-black/10 ${selected === node.id ? 'border-vx-accent ring-2 ring-vx-accent/15' : 'border-vx-border'}`}
                style={{ width: NODE_WIDTH, left: position.x, top: position.y }}>
                {generation && <button type="button" onPointerDown={event => event.stopPropagation()} onClick={() => connecting ? connect(node.id) : setSelected(node.id)} aria-label={connecting ? t('app.film.canvas.connectAria', { source: sourceNode?.title || t('app.film.canvas.sourceFallback'), title: node.title }) : t('app.film.canvas.selectAria', { title: node.title })}
                  className={`absolute -left-3 top-[54px] h-6 w-6 rounded-full border-2 bg-vx-base focus-visible:outline-2 focus-visible:outline-vx-accent ${connecting ? 'border-vx-accent' : 'border-vx-border'}`}/>}
                <button type="button" onPointerDown={event => startDrag(event, node)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onClick={() => { setSelected(node.id); setDeleteArmed(''); }}
                  className="flex w-full cursor-grab touch-none items-center justify-between gap-3 rounded-t-2xl border-b border-vx-border px-4 py-3 text-left active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-vx-accent">
                  <span className="min-w-0"><span dir="auto" className="block font-vx-mono text-[9px] uppercase tracking-[0.14em] text-vx-fg-faint">{nodeLabel(node.type)}</span><span dir="auto" className="mt-1 block truncate text-sm font-black">{node.title || t('app.film.canvas.untitled')}</span></span>
                  <span aria-hidden="true" className="font-vx-mono text-xs text-vx-fg-faint">⠿</span>
                </button>
                <button type="button" onClick={() => { setSelected(node.id); setDeleteArmed(''); }} className="block min-h-24 w-full rounded-b-2xl px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-vx-accent">
                  <span dir="auto" className="line-clamp-3 text-start text-xs leading-5 text-vx-fg-muted">{node.body || (node.type === 'reference' ? t('app.film.canvas.referencePlaceholder') : t('app.film.canvas.directionPlaceholder'))}</span>
                  <span className="mt-3 flex items-center justify-between gap-2 font-vx-mono text-[9px] uppercase tracking-[0.1em] text-vx-fg-faint"><span dir="auto">{incoming} {incoming === 1 ? t('app.film.canvas.input') : t('app.film.canvas.inputs')}</span>{node.model && <span className="max-w-32 truncate">{publicModelId(node.model)}</span>}</span>
                </button>
                <button type="button" onPointerDown={event => event.stopPropagation()} onClick={() => { setConnecting(connecting === node.id ? '' : node.id); setNotice(''); }} aria-label={t('app.film.canvas.startConnectionAria', { title: node.title })}
                  className={`absolute -right-3 top-[54px] h-6 w-6 rounded-full border-2 bg-vx-base focus-visible:outline-2 focus-visible:outline-vx-accent ${connecting === node.id ? 'border-vx-accent' : 'border-vx-border'}`}/>
              </article>;
            })}
          </div>
        </div>
      </div>
      <aside aria-label={t('app.film.canvas.inspector')} className="min-w-0 rounded-2xl border border-vx-border bg-vx-panel p-4 xl:max-h-[68dvh] xl:min-h-[560px] xl:overflow-auto">
        {!selectedNode ? <div><h3 className="font-bold">{t('app.film.canvas.inspectorTitle')}</h3></div> : <div className="space-y-4">
          <div><p className="font-vx-mono text-[9px] uppercase tracking-[0.14em] text-vx-fg-faint">{nodeLabel(selectedNode.type)} {t('app.film.canvas.node')}</p><h3 className="mt-1 text-lg font-black">{t('app.film.canvas.editNode')}</h3></div>
          <FilmField label={t('app.film.canvas.nodeTitle')} value={selectedNode.title} onChange={title => edit({ title })}/>
          <FilmField label={bodyLabel(selectedNode.type)} multiline rows={6} value={selectedNode.body} onChange={body => edit({ body })} hint={selectedNode.type === 'reference' ? t('app.film.canvas.referenceHint') : t('app.film.canvas.promptHint')}/>
          {FILM_CANVAS_GENERATION_TYPES.includes(selectedNode.type) && <>
            <FilmField label={t('app.film.canvas.model')} value={publicModelId(selectedNode.model)} onChange={model => edit({ model: internalModelId(model) })} hint={t('app.film.canvas.modelHint')}/>
            <FilmField label={t('app.film.canvas.result')} value={selectedNode.result} onChange={result => edit({ result })} hint={t('app.film.canvas.resultHint')}/>
          </>}
          {canvas.edges.filter(edge => edge.target === selectedNode.id).length > 0 && <section className="rounded-xl border border-vx-border p-3"><h4 className="text-xs font-bold">{t('app.film.canvas.references')}</h4><ul className="mt-2 space-y-2">{canvas.edges.filter(edge => edge.target === selectedNode.id).map(edge => <li key={edge.id} className="flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate">{nodesById.get(edge.source)?.title}</span><button type="button" className="min-h-11 min-w-11 px-2 font-semibold text-vx-danger" onClick={() => { commit(removeFilmCanvasEdge(canvas, edge.id)); setNotice(t('app.film.canvas.notice.connectionRemoved')); }}>{t('app.film.canvas.remove')}</button></li>)}</ul></section>}
          {(selectedNode.type === 'image' || selectedNode.type === 'video') && handoffPrompt && <FilmPromptOutput title={t('app.film.canvas.handoff')} prompt={handoffPrompt} modelId={selectedNode.model} access={models.some(model => model.id === selectedNode.model) ? 'Studio' : selectedNode.type === 'image' ? film.stack.imageAccess : film.stack.videoAccess} models={models} live={live} aspect={film.stack.aspect} duration={selectedNode.type === 'video' ? film.stack.seconds : undefined} onCanvas={!showHeader}/>}
          {selectedNode.type === 'audio' && <div className="rounded-xl border border-vx-border p-3 text-xs text-vx-fg-muted"><p>{t('app.film.canvas.audioNote')}</p><Link href="/app/audio" className="mt-3 inline-flex min-h-11 items-center font-bold text-vx-accent">{t('app.film.canvas.openAudio')}</Link></div>}
          <div className="flex flex-wrap gap-2 border-t border-vx-border pt-4"><Button variant="ghost" size="sm" className="min-h-11" onClick={duplicate}>{t('app.film.canvas.duplicate')}</Button><Button variant="danger" size="sm" className="min-h-11" onClick={remove}>{deleteArmed === selectedNode.id ? t('app.film.canvas.deleteConfirm') : t('app.film.canvas.delete')}</Button></div>
        </div>}
      </aside>
    </div>
    {notice && <p role="status" className="text-sm text-vx-fg-muted">{notice}</p>}
  </section>;
}
