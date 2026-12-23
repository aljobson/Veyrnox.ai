'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_GENERATION_TYPES, CANVAS_V2_LABEL, CANVAS_V2_NODE } from '../../_lib/canvasV2Graph.mjs';
import { Icon } from '../Icon';
import { CanvasV2Media } from './CanvasV2Media';
import { CANVAS_V2_TYPE_ICONS } from './CanvasV2AddMenu';

function RunStatus({ run }) {
  const { t } = useI18n();
  if (!run || run.state === 'idle' || run.state === 'done') return null;
  const key = run.state === 'failed' ? 'app.canvasV2.run.failed' : run.state === 'cancelled' ? 'app.canvasV2.run.cancelled' : run.state === 'running' ? 'app.canvasV2.run.running' : 'app.canvasV2.run.queued';
  return <p role="status" className={`absolute inset-x-2 bottom-2 rounded-lg px-2 py-1 text-xs font-bold ${run.state === 'failed' ? 'bg-[#3A1518] text-red-200' : 'bg-[#111216]/95 text-[#F7F8FA]'}`}>{t(key)}</p>;
}

/** Text, or the direction written so far, as the card's preview when it has no media yet. Never a bare icon. */
function TextPreview({ node }) {
  const { t } = useI18n();
  const text = node.body.trim();
  return <div className="h-full w-full bg-[#191B20] p-4">
    <p className={`line-clamp-6 whitespace-pre-line text-sm leading-6 ${text ? 'text-[#F7F8FA]' : 'text-[#B6BBC5]'}`}>{text || t(CANVAS_V2_GENERATION_TYPES.includes(node.type) ? `app.canvasV2.empty.${node.type}` : 'app.canvasV2.empty.text')}</p>
  </div>;
}

export function CanvasV2Node({ node, selected, connecting, canReceive, onSelect, onDragStart, onReceive }) {
  const { t } = useI18n();
  const typeLabel = t(`app.canvasV2.node.${node.type}`);
  const title = node.title || typeLabel;
  const target = connecting && canReceive;
  const edge = connecting === node.id ? 'border-vx-accent' : selected ? 'border-white' : target ? 'border-dashed border-vx-accent' : 'border-transparent group-hover:border-[#6B7080]';
  return <article data-canvas-v2-node={node.id} aria-label={t('app.canvasV2.nodeLabel', { title, type: typeLabel })}
    onPointerDown={event => onDragStart(event, node, target)}
    style={{ transform: `translate(${node.x}px, ${node.y}px)`, width: CANVAS_V2_NODE.width, height: CANVAS_V2_NODE.height }}
    className={`group absolute left-0 top-0 cursor-grab touch-none active:cursor-grabbing ${selected ? 'z-10' : ''}`}>
    <button type="button" onClick={() => (target ? onReceive(node) : onSelect(node.id))} aria-pressed={selected} style={{ height: CANVAS_V2_LABEL }}
      className={`flex w-full items-center gap-1.5 text-start text-[13px] focus-visible:outline-2 focus-visible:outline-vx-accent ${selected ? 'text-[#F7F8FA]' : 'text-[#B6BBC5]'}`}>
      <Icon name={CANVAS_V2_TYPE_ICONS[node.type]} size={14} />
      <span dir="auto" className="truncate">{target ? t('app.canvasV2.connectHere', { title }) : title}</span>
    </button>
    <div className={`relative overflow-hidden rounded-2xl border-2 bg-[#111216] ${edge}`} style={{ height: CANVAS_V2_NODE.height - CANVAS_V2_LABEL }}>
      {node.media ? <CanvasV2Media media={node.media} title={title} active={selected} /> : <TextPreview node={node} />}
      {node.comment && <p className="pointer-events-none absolute start-2 top-2 flex max-w-[80%] items-center gap-1 rounded-lg bg-[#111216]/90 px-2 py-1 text-xs text-[#F7F8FA]"><Icon name="chat" size={12} /><span className="truncate">{node.comment}</span></p>}
      <RunStatus run={node.run} />
    </div>
  </article>;
}
