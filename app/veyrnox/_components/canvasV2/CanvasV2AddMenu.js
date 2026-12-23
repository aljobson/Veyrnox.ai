'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { CanvasV2MenuItem } from './CanvasV2Popover';

export const CANVAS_V2_TYPE_ICONS = { prompt: 'textLines', reference: 'paperclip', image: 'image', video: 'video', audio: 'waveform' };

/** The card types a person can add. A text card takes no inputs, so it is left out of a menu that joins the new card. */
export function CanvasV2AddMenu({ types = ['prompt', 'image', 'video', 'audio'], onAdd, children }) {
  const { t } = useI18n();
  return <div className="w-64 p-2">
    <p className="px-2 pb-1 pt-1 text-xs text-[#B6BBC5]">{t('app.canvasV2.addNode')}</p>
    {types.map(type => <CanvasV2MenuItem key={type} icon={CANVAS_V2_TYPE_ICONS[type]} label={t(`app.canvasV2.node.${type}`)} onClick={() => onAdd(type)} />)}
    {children && <div className="mt-1 border-t border-[#34373F] pt-1">{children}</div>}
  </div>;
}
