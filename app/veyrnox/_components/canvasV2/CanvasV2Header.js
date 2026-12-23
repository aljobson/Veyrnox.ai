'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_LIMITS } from '../../_lib/canvasV2Graph.mjs';
import { APP_NAV_SLOT } from '../NavBar';
import { Icon } from '../Icon';
import { ICON_BUTTON } from './CanvasV2Popover';

/** The board's own controls, placed in the app bar so the board keeps the full height below it. */
export function CanvasV2Header({ title, onTitle, panel, setPanel, saved }) {
  const { t } = useI18n();
  const [slot, setSlot] = useState(null);
  useEffect(() => { setSlot(document.getElementById(APP_NAV_SLOT)); }, []);
  if (!slot) return null;
  return createPortal(<div className="flex h-full min-w-0 items-center gap-1">
    <input value={title} maxLength={CANVAS_V2_LIMITS.title} onChange={event => onTitle(event.target.value)} aria-label={t('app.canvasV2.canvasName')} placeholder={t('app.canvasV2.untitled')} dir="auto"
      className="min-h-11 w-0 min-w-0 max-w-[14rem] flex-1 truncate rounded-lg bg-transparent px-2 text-sm font-medium text-[#F7F8FA] placeholder:text-[#B6BBC5] hover:bg-[#202227] focus-visible:outline-2 focus-visible:outline-vx-accent" />
    <button type="button" aria-pressed={panel} onClick={() => setPanel(!panel)} aria-label={t(panel ? 'app.canvasV2.hidePanel' : 'app.canvasV2.showPanel')} title={t(panel ? 'app.canvasV2.hidePanel' : 'app.canvasV2.showPanel')} className={ICON_BUTTON}><Icon name="panel" size={18} className="rtl:-scale-x-100" /></button>
    <span className="hidden truncate ps-2 text-xs text-[#B6BBC5] xl:block">{saved}</span>
  </div>, slot);
}
