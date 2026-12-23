'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_NODE, CANVAS_V2_PORT_Y, canvasV2Bounds } from '../../_lib/canvasV2Graph.mjs';

/** A real preview of a starter: its picture when it has one, else its own cards and connections drawn to scale. */
function GraphPreview({ workspace }) {
  const cover = workspace.nodes.map(node => node.media?.poster || node.media?.staticSrc).find(Boolean);
  if (cover) return <img src={cover} alt="" className="h-14 w-24 shrink-0 rounded-xl object-cover" />;
  const box = canvasV2Bounds(workspace.nodes);
  const pad = 80;
  const at = new Map(workspace.nodes.map(node => [node.id, node]));
  return <svg aria-hidden="true" viewBox={`${box.minX - pad} ${box.minY - pad} ${box.maxX - box.minX + pad * 2} ${box.maxY - box.minY + pad * 2}`} className="h-14 w-24 shrink-0 rounded-xl bg-[#202227]">
    {workspace.edges.map(edge => {
      const from = at.get(edge.from), to = at.get(edge.to);
      return from && to ? <line key={edge.id} x1={from.x + CANVAS_V2_NODE.width} y1={from.y + CANVAS_V2_PORT_Y} x2={to.x} y2={to.y + CANVAS_V2_PORT_Y} stroke="#6B7080" strokeWidth="12" /> : null;
    })}
    {workspace.nodes.map(node => <rect key={node.id} x={node.x} y={node.y} width={CANVAS_V2_NODE.width} height={CANVAS_V2_NODE.height} rx="24" fill="#34373F" />)}
  </svg>;
}

/** Each way to start a board. A choice that would replace cards already there has to be pressed twice. */
export function CanvasV2Starters({ starters, confirming, onChoose }) {
  const { t } = useI18n();
  return <ul className="flex flex-col gap-2">
    {starters.map(starter => <li key={starter.id}>
      <button type="button" onClick={() => onChoose(starter.id)}
        className={`flex w-full items-center gap-3 rounded-2xl border p-2 text-start hover:bg-[#191B20] focus-visible:outline-2 focus-visible:outline-vx-accent ${confirming === starter.id ? 'border-vx-accent' : 'border-[#2A2D34]'}`}>
        {starter.workspace.nodes.length ? <GraphPreview workspace={starter.workspace} />
          : <span aria-hidden="true" className="h-14 w-24 shrink-0 rounded-xl bg-[#202227]" style={{ backgroundImage: 'radial-gradient(circle, #4A4E58 1px, transparent 1px)', backgroundSize: '8px 8px' }} />}
        <span className="min-w-0 text-[15px] font-medium text-[#F7F8FA]">{confirming === starter.id ? t('app.canvasV2.replaceConfirm') : starter.label}</span>
      </button>
    </li>)}
  </ul>;
}
