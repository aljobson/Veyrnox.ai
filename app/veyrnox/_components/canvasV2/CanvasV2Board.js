'use client';
import { useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_GENERATION_TYPES, CANVAS_V2_NODE, CANVAS_V2_PORT_Y, visibleCanvasV2Nodes, wouldCycle, zoomCanvasV2 } from '../../_lib/canvasV2Graph.mjs';
import { CanvasV2Node } from './CanvasV2Node';

function edgePath(from, to) {
  const x1 = from.x + CANVAS_V2_NODE.width, y1 = from.y + CANVAS_V2_PORT_Y;
  const x2 = to.x, y2 = to.y + CANVAS_V2_PORT_Y;
  const bend = Math.max(60, Math.abs(x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}

/**
 * The full-bleed stage: dot grid, pan by dragging the background, wheel to pan (Ctrl or ⌘ + wheel to zoom), drag a
 * card from anywhere on it. With the hand tool (`hand`) cards let the press through, so any drag pans. Only cards near
 * the view are rendered. `overlay` draws unscaled UI next to the selected card.
 */
export function CanvasV2Board({ workspace, viewport, setViewport, size, stageRef, selectedId, onSelect, connecting, onReceive, onMove, onDragging, hand, showEdges, overlay }) {
  const { t } = useI18n();
  const [drag, setDrag] = useState(null);
  const pan = useRef(null);
  const nodes = useMemo(() => workspace.nodes.map(node => drag?.id === node.id ? { ...node, x: drag.x, y: drag.y } : node), [workspace.nodes, drag]);
  const visible = useMemo(() => visibleCanvasV2Nodes(nodes, viewport, size.width, size.height), [nodes, viewport, size]);
  const byId = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
  const canReceive = node => connecting && connecting !== node.id && CANVAS_V2_GENERATION_TYPES.includes(node.type)
    && !workspace.edges.some(edge => edge.from === connecting && edge.to === node.id) && !wouldCycle(workspace.edges, connecting, node.id);

  const startPan = event => {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pan.current = { x: event.clientX, y: event.clientY, start: viewport, moved: false };
  };
  const movePan = event => {
    if (drag) {
      if (!drag.moved && Math.hypot(event.clientX - drag.pointerX, event.clientY - drag.pointerY) < 4) return;
      if (!drag.moved) onDragging(true);
      const dx = (event.clientX - drag.pointerX) / viewport.zoom, dy = (event.clientY - drag.pointerY) / viewport.zoom;
      setDrag(current => current && { ...current, moved: true, x: Math.round(current.originX + dx), y: Math.round(current.originY + dy) });
      return;
    }
    if (!pan.current) return;
    const dx = event.clientX - pan.current.x, dy = event.clientY - pan.current.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) pan.current.moved = true;
    setViewport({ ...pan.current.start, x: pan.current.start.x + dx, y: pan.current.start.y + dy });
  };
  const stopDrag = () => { setDrag(null); onDragging(false); };
  const endPan = () => {
    if (drag) {
      const node = byId.get(drag.id);
      if (drag.moved) onMove(drag.id, drag.x, drag.y); // a press that never moved is a click
      else if (node && drag.target) onReceive(node);
      else onSelect(drag.id);
      stopDrag();
      return;
    }
    if (pan.current && !pan.current.moved) onSelect(null);
    pan.current = null;
  };
  const startDrag = (event, node, target) => {
    if (event.button !== 0 || event.target.closest('button, input, [data-no-drag]')) return;
    stageRef.current?.setPointerCapture?.(event.pointerId);
    setDrag({ id: node.id, target: Boolean(target), moved: false, x: node.x, y: node.y, originX: node.x, originY: node.y, pointerX: event.clientX, pointerY: event.clientY });
  };
  const wheel = event => {
    const box = event.currentTarget.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) setViewport(zoomCanvasV2(viewport, viewport.zoom * Math.exp(-event.deltaY / 300), { x: event.clientX - box.left, y: event.clientY - box.top }));
    else setViewport({ ...viewport, x: viewport.x - event.deltaX, y: viewport.y - event.deltaY });
  };

  const selected = byId.get(selectedId);
  const grid = 24 * viewport.zoom;
  return <div ref={stageRef} data-canvas-v2-board="" role="application" aria-label={t('app.canvasV2.board')}
    onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={() => { stopDrag(); pan.current = null; }} onWheel={wheel}
    className={`relative h-full w-full touch-none select-none overflow-hidden bg-[#202227] ${hand ? 'cursor-grab active:cursor-grabbing' : ''}`}
    style={{ backgroundImage: 'radial-gradient(circle, #34373F 1px, transparent 1px)', backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${viewport.x}px ${viewport.y}px` }}>
    <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}>
      {showEdges && <svg className="absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden="true">
        {workspace.edges.map(edge => {
          const from = byId.get(edge.from), to = byId.get(edge.to);
          if (!from || !to) return null;
          const lit = selectedId && (edge.from === selectedId || edge.to === selectedId);
          return <path key={edge.id} d={edgePath(from, to)} fill="none" strokeWidth={1.5 / Math.max(viewport.zoom, 0.25)} className={lit ? 'stroke-vx-accent' : 'stroke-[#6B7080]'} />;
        })}
      </svg>}
      <div className={hand ? 'pointer-events-none' : 'pointer-events-auto'}>
        {visible.map(node => <CanvasV2Node key={node.id} node={node} selected={node.id === selectedId} connecting={connecting} canReceive={canReceive(node)}
          onSelect={onSelect} onDragStart={startDrag} onReceive={onReceive} />)}
      </div>
    </div>
    {selected && !drag?.moved && overlay?.({
      left: viewport.x + selected.x * viewport.zoom,
      top: viewport.y + selected.y * viewport.zoom,
      width: CANVAS_V2_NODE.width * viewport.zoom,
      bottom: viewport.y + (selected.y + CANVAS_V2_NODE.height) * viewport.zoom,
    }, selected)}
  </div>;
}
