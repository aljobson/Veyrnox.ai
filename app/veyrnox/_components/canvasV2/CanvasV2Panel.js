'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_LIMITS } from '../../_lib/canvasV2Graph.mjs';
import { Icon } from '../Icon';
import { CANVAS_V2_TYPE_ICONS } from './CanvasV2AddMenu';
import { CanvasV2Starters } from './CanvasV2Starters';
import { ICON_BUTTON } from './CanvasV2Popover';

const TYPES = ['image', 'video', 'audio', 'prompt'];

/**
 * The panel beside the board: ways to start, and a box that turns a description into a card. The box writes the card
 * only; it sends nothing and spends nothing. `source` is the selected card, which the new card continues from.
 */
export function CanvasV2Panel({ name, starters, confirming, onChoose, source, onDescribe, onClose }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [type, setType] = useState('image');
  const send = () => {
    if (!text.trim()) return;
    if (onDescribe(type, text.trim())) setText(''); // a full board keeps the words
  };
  return <aside aria-label={t('app.canvasV2.panel')} className="absolute inset-y-0 start-0 z-40 flex w-full max-w-[27.5rem] flex-col bg-[#111216] p-4 text-[#F7F8FA] lg:static lg:z-auto lg:w-[22rem] lg:shrink-0 xl:w-[27.5rem]">
    <div className="min-h-0 flex-1 overflow-y-auto px-1">
      <div className="flex items-start justify-between gap-2">
        <p className="pt-2 text-2xl leading-9">{name ? t('app.canvasV2.hello', { name }) : t('app.canvasV2.helloGuest')}</p>
        <button type="button" onClick={onClose} aria-label={t('app.canvasV2.hidePanel')} className={`${ICON_BUTTON} lg:hidden`}><Icon name="close" size={18} /></button>
      </div>
      <h2 className="mb-4 text-xl font-medium">{t('app.canvasV2.startQuestion')}</h2>
      <CanvasV2Starters starters={starters} confirming={confirming} onChoose={onChoose} />
      {confirming && <p role="status" className="mt-2 text-xs leading-5 text-[#B6BBC5]">{t('app.canvasV2.replaceNotice')}</p>}
    </div>
    <div className="mt-3 rounded-2xl border border-[#34373F] p-2 focus-within:border-[#6B7080]">
      {source && type !== 'prompt' && <p className="truncate px-2 pt-1 text-xs text-[#B6BBC5]">{t('app.canvasV2.continueFrom', { title: source.title || t(`app.canvasV2.node.${source.type}`) })}</p>}
      <textarea value={text} onChange={event => setText(event.target.value)} maxLength={CANVAS_V2_LIMITS.body} rows={3} dir="auto"
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }}
        aria-label={t('app.canvasV2.describe')} placeholder={t('app.canvasV2.describe')}
        className="w-full resize-none bg-transparent p-2 text-[15px] leading-6 placeholder:text-[#8A8F9B] focus:outline-none" />
      <div className="flex items-center gap-1">
        <div role="group" aria-label={t('app.canvasV2.cardType')} className="flex flex-1 gap-1">
          {TYPES.map(item => <button key={item} type="button" aria-pressed={type === item} onClick={() => setType(item)} aria-label={t(`app.canvasV2.node.${item}`)} title={t(`app.canvasV2.node.${item}`)}
            className={`${ICON_BUTTON} border ${type === item ? 'border-[#6B7080] bg-[#2A2D34]' : 'border-[#2A2D34]'}`}><Icon name={CANVAS_V2_TYPE_ICONS[item]} size={18} /></button>)}
          <Link href="/app/chat" aria-label={t('app.canvasV2.openChat')} title={t('app.canvasV2.openChat')} className={`${ICON_BUTTON} border border-[#2A2D34]`}><Icon name="chat" size={18} /></Link>
        </div>
        <button type="button" onClick={send} disabled={!text.trim()} aria-label={t('app.canvasV2.addCard')} title={t('app.canvasV2.addCard')}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#0B0C0E] hover:bg-[#E9EAEE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:cursor-not-allowed disabled:opacity-40"><Icon name="arrowUp" size={20} /></button>
      </div>
      <p className="px-2 pb-1 pt-2 text-xs leading-5 text-[#B6BBC5]">{t('app.canvasV2.describeNote')}</p>
    </div>
  </aside>;
}
