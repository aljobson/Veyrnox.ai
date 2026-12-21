'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_NODE, canvasV2Bounds } from '../../_lib/canvasV2Graph.mjs';

/** A real preview of a starter: its own cards and connections drawn to scale, with the first picture when it has one. */
function GraphPreview({ workspace }) {
  const box = canvasV2Bounds(workspace.nodes);
  const pad = 60;
  const at = new Map(workspace.nodes.map(node => [node.id, node]));
  return <svg aria-hidden="true" viewBox={`${box.minX - pad} ${box.minY - pad} ${box.maxX - box.minX + pad * 2} ${box.maxY - box.minY + pad * 2}`} className="h-24 w-full rounded-xl bg-[#202227]">
    {workspace.edges.map(edge => {
      const from = at.get(edge.from), to = at.get(edge.to);
      return from && to ? <line key={edge.id} x1={from.x + CANVAS_V2_NODE.width} y1={from.y + 40} x2={to.x} y2={to.y + 40} stroke="#6B7080" strokeWidth="8" /> : null;
    })}
    {workspace.nodes.map(node => node.media?.staticSrc || node.media?.poster
      ? <image key={node.id} href={node.media.poster || node.media.staticSrc} x={node.x} y={node.y} width={CANVAS_V2_NODE.width} height={CANVAS_V2_NODE.height} preserveAspectRatio="xMidYMid slice" />
      : <g key={node.id}>
        <rect x={node.x} y={node.y} width={CANVAS_V2_NODE.width} height={CANVAS_V2_NODE.height} rx="24" fill="#191B20" stroke="#34373F" strokeWidth="6" />
        <text x={node.x + 20} y={node.y + 60} fill="#F7F8FA" fontSize="34" fontWeight="700">{node.title.slice(0, 14)}</text>
      </g>)}
  </svg>;
}

/** The project menu: each way to start shows its real board before it replaces anything. */
export function CanvasV2Starters({ starters, confirming, onChoose, onClose }) {
  const { t } = useI18n();
  return <div role="dialog" aria-label={t('app.canvasV2.menu')} className="absolute start-3 top-16 z-30 w-[min(92vw,34rem)] rounded-2xl border border-[#34373F] bg-[#111216] p-3 shadow-[0_12px_32px_rgba(0,0,0,.5)]"
    onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    <ul className="grid grid-cols-2 gap-2">
      {starters.map(starter => <li key={starter.id}>
        <button type="button" onClick={() => onChoose(starter.id)} className="w-full rounded-2xl border border-[#34373F] bg-[#191B20] p-2 text-start hover:border-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent">
          {starter.workspace.nodes.length ? <GraphPreview workspace={starter.workspace} />
            : <div aria-hidden="true" className="h-24 w-full rounded-xl" style={{ backgroundColor: '#202227', backgroundImage: 'radial-gradient(circle, #383B42 1px, transparent 1px)', backgroundSize: '8px 8px' }} />}
          <span className="mt-2 block min-h-6 text-sm font-bold text-[#F7F8FA]">{confirming === starter.id ? t('app.canvasV2.replaceConfirm') : starter.label}</span>
        </button>
      </li>)}
    </ul>
    <p className="mt-2 text-xs text-[#B6BBC5]">{t('app.canvasV2.replaceNotice')}</p>
  </div>;
}
