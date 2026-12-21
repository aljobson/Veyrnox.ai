'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_GENERATION_TYPES, CANVAS_V2_NODE } from '../../_lib/canvasV2Graph.mjs';
import { CanvasV2Media } from './CanvasV2Media';

export const CANVAS_V2_PORT_Y = 28;

function RunStatus({ run }) {
  const { t } = useI18n();
  if (!run || run.state === 'idle' || run.state === 'done') return null;
  const key = run.state === 'failed' ? 'app.canvasV2.run.failed' : run.state === 'cancelled' ? 'app.canvasV2.run.cancelled' : run.state === 'running' ? 'app.canvasV2.run.running' : 'app.canvasV2.run.queued';
  return <p role="status" className={`mt-2 rounded-lg px-2 py-1 text-xs font-bold ${run.state === 'failed' ? 'bg-red-500/15 text-red-200' : 'bg-[#111216] text-[#B6BBC5]'}`}>{t(key)}</p>;
}

/** Text, or the direction written so far, as the card's preview when it has no media yet. Never a bare icon. */
function TextPreview({ node }) {
  const { t } = useI18n();
  const text = node.body.trim();
  return <div className="flex aspect-video w-full flex-col justify-between rounded-xl bg-[#111216] p-3">
    <p className={`line-clamp-5 whitespace-pre-line text-xs leading-5 ${text ? 'text-[#F7F8FA]' : 'text-[#B6BBC5]'}`}>{text || t(CANVAS_V2_GENERATION_TYPES.includes(node.type) ? `app.canvasV2.empty.${node.type}` : 'app.canvasV2.empty.text')}</p>
  </div>;
}

export function CanvasV2Node({ node, selected, connecting, canReceive, onSelect, onDragStart, onPort, onReceive }) {
  const { t } = useI18n();
  const typeLabel = t(`app.canvasV2.node.${node.type}`);
  const title = node.title || typeLabel;
  const target = connecting && canReceive;
  return <article data-canvas-v2-node={node.id} aria-label={t('app.canvasV2.nodeLabel', { title, type: typeLabel })}
    style={{ transform: `translate(${node.x}px, ${node.y}px)`, width: CANVAS_V2_NODE.width }}
    className={`absolute start-0 top-0 rounded-2xl border bg-[#191B20] p-2 shadow-[0_8px_24px_rgba(0,0,0,.35)] ${selected ? 'border-vx-accent ring-2 ring-vx-accent/40' : target ? 'border-vx-accent/70 border-dashed' : 'border-[#34373F]'}`}>
    <header onPointerDown={event => onDragStart(event, node)} className="flex min-h-11 cursor-grab touch-none items-center gap-2 px-1 active:cursor-grabbing">
      <span className="rounded-full bg-[#111216] px-2 py-0.5 text-xs font-semibold text-[#B6BBC5]">{typeLabel}</span>
      <button type="button" onClick={() => (target ? onReceive(node) : onSelect(node.id))} aria-pressed={selected}
        className="min-h-11 min-w-0 flex-1 truncate text-start text-sm font-bold text-[#F7F8FA] focus-visible:outline-2 focus-visible:outline-vx-accent">
        {target ? t('app.canvasV2.connectHere', { title }) : title}
      </button>
    </header>
    <div onClick={() => (target ? onReceive(node) : onSelect(node.id))} className="mt-1">
      {node.media ? <CanvasV2Media media={node.media} title={title} /> : <TextPreview node={node} />}
    </div>
    {node.comment && <p className="mt-2 line-clamp-2 rounded-lg bg-[#111216] px-2 py-1 text-xs text-[#B6BBC5]">{node.comment}</p>}
    <RunStatus run={node.run} />
    <button type="button" onClick={() => onPort(node)} aria-label={t('app.canvasV2.connectFrom', { title })} aria-pressed={connecting === node.id}
      style={{ top: CANVAS_V2_PORT_Y - 22 }}
      className="absolute -end-[22px] flex h-11 w-11 items-center justify-center focus-visible:outline-2 focus-visible:outline-vx-accent">
      <span className={`h-3.5 w-3.5 rounded-full border-2 ${connecting === node.id ? 'border-vx-accent bg-vx-accent' : 'border-[#B6BBC5] bg-[#202227]'}`} />
    </button>
  </article>;
}
