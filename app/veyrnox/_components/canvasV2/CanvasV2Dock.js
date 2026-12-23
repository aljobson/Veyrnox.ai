'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_NODE, canvasV2Bounds } from '../../_lib/canvasV2Graph.mjs';
import { Icon } from '../Icon';
import { CanvasV2AddMenu } from './CanvasV2AddMenu';
import { CanvasV2MenuItem, CanvasV2Popover, ICON_BUTTON } from './CanvasV2Popover';

const HELP_TIPS = ['pan', 'zoom', 'link', 'spend'];
const BAR = 'pointer-events-auto flex items-center rounded-2xl bg-[#111216] px-1 py-1 shadow-[0_12px_32px_rgba(0,0,0,.5)]';

function Tool({ icon, label, ...props }) {
  return <button type="button" aria-label={label} title={label} className={ICON_BUTTON} {...props}><Icon name={icon} size={18} /></button>;
}

/** A small map of every card with the current view outlined. Pressing a spot centres the view there. */
function Minimap({ nodes, viewport, size, onCenter }) {
  const { t } = useI18n();
  const box = canvasV2Bounds(nodes);
  const pad = 200;
  const world = { x: box.minX - pad, y: box.minY - pad, w: box.maxX - box.minX + pad * 2, h: box.maxY - box.minY + pad * 2 };
  const view = { x: -viewport.x / viewport.zoom, y: -viewport.y / viewport.zoom, w: size.width / viewport.zoom, h: size.height / viewport.zoom };
  const press = event => {
    const spot = new DOMPoint(event.clientX, event.clientY).matrixTransform(event.currentTarget.getScreenCTM().inverse());
    onCenter(spot.x, spot.y);
  };
  return <svg role="img" aria-label={t('app.canvasV2.minimap')} onClick={press} viewBox={`${world.x} ${world.y} ${world.w} ${world.h}`}
    preserveAspectRatio="xMidYMid meet" className="pointer-events-auto absolute bottom-16 start-0 h-36 w-64 cursor-pointer rounded-2xl bg-[#111216] p-2">
    {nodes.map(node => <rect key={node.id} x={node.x} y={node.y} width={CANVAS_V2_NODE.width} height={CANVAS_V2_NODE.height} rx="16" fill="#34373F" />)}
    <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="none" strokeWidth={world.w / 120} className="stroke-vx-accent" />
  </svg>;
}

/** How the board is seen: Auto layout, Minimap, connections, Fit and zoom. On a narrow board it is a short column. */
export function CanvasV2ViewBar({ compact, nodes, viewport, size, showMinimap, setShowMinimap, showEdges, setShowEdges, onAutoLayout, onFit, onZoom, onCenter }) {
  const { t } = useI18n();
  return <div className={`pointer-events-none absolute z-10 ${compact ? 'bottom-20 end-3' : 'bottom-4 start-3'}`}>
    {showMinimap && !compact && <Minimap nodes={nodes} viewport={viewport} size={size} onCenter={onCenter} />}
    <div role="toolbar" aria-label={t('app.canvasV2.viewTools')} className={`${BAR} ${compact ? 'flex-col' : ''}`}>
      <Tool icon="layout" label={t('app.canvasV2.autoLayout')} onClick={onAutoLayout} />
      {!compact && <Tool icon="map" label={t('app.canvasV2.minimap')} aria-pressed={showMinimap} onClick={() => setShowMinimap(!showMinimap)} />}
      <Tool icon={showEdges ? 'eye' : 'eyeOff'} label={t('app.canvasV2.hideConnections')} aria-pressed={!showEdges} onClick={() => setShowEdges(!showEdges)} />
      <Tool icon="frameCorners" label={t('app.canvasV2.fit')} onClick={onFit} />
      {!compact && <>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-[#34373F]" />
        <Tool icon="minus" label={t('app.canvasV2.zoomOut')} onClick={() => onZoom(1 / 1.2)} />
        <span className="min-w-10 text-center text-xs font-medium tabular-nums text-[#B6BBC5]" aria-live="polite">{t('app.canvasV2.zoomLevel', { percent: Math.round(viewport.zoom * 100) })}</span>
        <Tool icon="plus" label={t('app.canvasV2.zoomIn')} onClick={() => onZoom(1.2)} />
      </>}
    </div>
  </div>;
}

/** What a person does to the board: add a card, move or pan, open the files on it, open past creations, get help. */
export function CanvasV2Dock({ onAdd, hand, setHand, onAssets, onHistory }) {
  const { t } = useI18n();
  return <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center">
    <div role="toolbar" aria-label={t('app.canvasV2.dock')} className={BAR}>
      <CanvasV2Popover label={t('app.canvasV2.addNode')} panelClassName="bottom-14 start-0" trigger={open => <Icon name={open ? 'close' : 'plus'} size={18} />}
        triggerClassName="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0B0C0E] hover:bg-[#E9EAEE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
        {close => <CanvasV2AddMenu onAdd={type => { close(); onAdd(type); }}>
          <CanvasV2MenuItem icon="books" label={t('app.canvasV2.fromLibrary')} onClick={() => { close(); onHistory(); }} />
        </CanvasV2AddMenu>}
      </CanvasV2Popover>
      <CanvasV2Popover label={t(hand ? 'app.canvasV2.handTool' : 'app.canvasV2.moveTool')} chevron panelClassName="bottom-14 start-0 w-52 p-2" trigger={<Icon name={hand ? 'hand' : 'cursor'} size={18} />} triggerClassName={`${ICON_BUTTON} ms-1 w-14 gap-1`}>
        {close => <>
          <CanvasV2MenuItem icon="cursor" label={t('app.canvasV2.moveTool')} hint="V" checked={!hand} onClick={() => { setHand(false); close(); }} />
          <CanvasV2MenuItem icon="hand" label={t('app.canvasV2.handTool')} hint="H" checked={hand} onClick={() => { setHand(true); close(); }} />
        </>}
      </CanvasV2Popover>
      <Tool icon="folder" label={t('app.canvasV2.assets')} onClick={onAssets} />
      <Tool icon="history" label={t('app.canvasV2.history')} onClick={onHistory} />
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-[#34373F]" />
      <CanvasV2Popover label={t('app.canvasV2.help')} panelClassName="bottom-14 end-0 w-72 p-4" trigger={<Icon name="question" size={18} />}>
        {() => <ul className="space-y-2 text-sm leading-6 text-[#F7F8FA]">{HELP_TIPS.map(key => <li key={key}>{t(`app.canvasV2.help.${key}`)}</li>)}</ul>}
      </CanvasV2Popover>
    </div>
  </div>;
}
