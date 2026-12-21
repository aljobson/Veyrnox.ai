'use client';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_NODE, canvasV2Bounds } from '../../_lib/canvasV2Graph.mjs';

const ADDABLE = ['prompt', 'image', 'video', 'audio'];
const tool = 'inline-flex min-h-11 min-w-11 shrink-0 items-center whitespace-nowrap justify-center rounded-xl px-3 text-xs font-bold text-[#F7F8FA] hover:bg-[#202227] focus-visible:outline-2 focus-visible:outline-vx-accent aria-pressed:bg-[#202227] aria-pressed:text-vx-accent';

/** A small map of every card with the current view outlined. Pressing a spot centres the view there. */
function Minimap({ nodes, viewport, size, onCenter }) {
  const { t } = useI18n();
  const box = canvasV2Bounds(nodes);
  const pad = 200;
  const world = { x: box.minX - pad, y: box.minY - pad, w: box.maxX - box.minX + pad * 2, h: box.maxY - box.minY + pad * 2 };
  const view = { x: -viewport.x / viewport.zoom, y: -viewport.y / viewport.zoom, w: size.width / viewport.zoom, h: size.height / viewport.zoom };
  const press = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    onCenter(world.x + ((event.clientX - rect.left) / rect.width) * world.w, world.y + ((event.clientY - rect.top) / rect.height) * world.h);
  };
  return <svg role="img" aria-label={t('app.canvasV2.minimap')} onClick={press} viewBox={`${world.x} ${world.y} ${world.w} ${world.h}`}
    preserveAspectRatio="xMidYMid meet" className="absolute bottom-16 end-0 h-32 w-48 cursor-pointer rounded-xl border border-[#34373F] bg-[#111216]/95">
    {nodes.map(node => <rect key={node.id} x={node.x} y={node.y} width={CANVAS_V2_NODE.width} height={CANVAS_V2_NODE.height} rx="24" fill="#34373F" />)}
    <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="none" strokeWidth={world.w / 120} className="stroke-vx-accent" />
  </svg>;
}

/** The floating bottom dock: Auto layout, Minimap, connections, Fit, zoom and Add node. */
export function CanvasV2Dock({ nodes, viewport, size, showMinimap, setShowMinimap, showEdges, setShowEdges, onAutoLayout, onFit, onZoom, onCenter, onAdd }) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  return <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3">
    <div className="pointer-events-auto relative">
      {showMinimap && <Minimap nodes={nodes} viewport={viewport} size={size} onCenter={onCenter} />}
      {adding && <ul role="menu" aria-label={t('app.canvasV2.addNode')} className="absolute bottom-16 end-0 w-44 rounded-2xl border border-[#34373F] bg-[#111216] p-1 shadow-[0_12px_32px_rgba(0,0,0,.5)]">
        {ADDABLE.map(type => <li key={type} role="none"><button type="button" role="menuitem" onClick={() => { setAdding(false); onAdd(type); }}
          className="min-h-11 w-full rounded-xl px-3 text-start text-sm font-bold text-[#F7F8FA] hover:bg-[#202227]">{t(`app.canvasV2.node.${type}`)}</button></li>)}
      </ul>}
      <div role="toolbar" aria-label={t('app.canvasV2.dock')} className="flex max-w-[96vw] items-center gap-0.5 overflow-x-auto rounded-2xl border border-[#34373F] bg-[#111216]/95 p-1 shadow-[0_12px_32px_rgba(0,0,0,.5)] backdrop-blur">
        <button type="button" className={tool} onClick={onAutoLayout}>{t('app.canvasV2.autoLayout')}</button>
        <button type="button" className={tool} aria-pressed={showMinimap} onClick={() => setShowMinimap(!showMinimap)}>{t('app.canvasV2.minimap')}</button>
        <button type="button" className={tool} aria-pressed={!showEdges} onClick={() => setShowEdges(!showEdges)}>{t('app.canvasV2.hideConnections')}</button>
        <button type="button" className={tool} onClick={onFit}>{t('app.canvasV2.fit')}</button>
        <button type="button" className={tool} onClick={() => onZoom(1 / 1.2)} aria-label={t('app.canvasV2.zoomOut')}>−</button>
        <span className="min-w-12 text-center text-xs font-bold tabular-nums text-[#B6BBC5]" aria-live="polite">{t('app.canvasV2.zoomLevel', { percent: Math.round(viewport.zoom * 100) })}</span>
        <button type="button" className={tool} onClick={() => onZoom(1.2)} aria-label={t('app.canvasV2.zoomIn')}>+</button>
        <button type="button" aria-expanded={adding} aria-haspopup="menu" onClick={() => setAdding(!adding)}
          className="ms-1 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full bg-white px-4 text-xs font-black text-[#0B0C0E] hover:bg-[#E9EAEE]">{t('app.canvasV2.addNodeButton')}</button>
      </div>
    </div>
  </div>;
}
