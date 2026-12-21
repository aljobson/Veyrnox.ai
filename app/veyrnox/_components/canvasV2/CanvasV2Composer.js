'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_GENERATION_TYPES, CANVAS_V2_LIMITS } from '../../_lib/canvasV2Graph.mjs';
import { canvasV2Choices, canvasV2ClipSeconds } from '../../_lib/canvasV2Run.js';
import { useCanvasV2MediaSource } from './CanvasV2Media';

/** An input chip with its real preview: the picture or poster for media, the opening words for text. */
function InputChip({ node }) {
  const { t } = useI18n();
  const source = useCanvasV2MediaSource(node.media);
  const title = node.title || t(`app.canvasV2.node.${node.type}`);
  const thumb = source.poster || (source.kind === 'image' ? source.url : null);
  return <li className="flex min-h-11 max-w-[11rem] items-center gap-2 rounded-xl border border-[#34373F] bg-[#191B20] p-1 pe-2" aria-label={t('app.canvasV2.inputChip', { title })}>
    {thumb ? <img src={thumb} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
      : source.kind === 'video' && source.url ? <video src={source.url} muted preload="metadata" aria-hidden="true" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
        : <span aria-hidden="true" className="line-clamp-2 h-9 w-12 shrink-0 overflow-hidden rounded-lg bg-[#111216] p-1 text-[8px] leading-[10px] text-[#B6BBC5]">{node.body.slice(0, 80)}</span>}
    <span className="truncate text-xs font-bold text-[#F7F8FA]">{title}</span>
  </li>;
}

const RUNNING = new Set(['submitting', 'queued', 'running']);

/**
 * The docked composer under a selected card. Generation cards default to the fastest model that creates from words,
 * show the live price, offer a one-tap switch to a cheaper model, and send only when Create is pressed.
 */
export function CanvasV2Composer({ node, inputs, models, live, onChange, onCreate, notice }) {
  const { t } = useI18n();
  const generates = CANVAS_V2_GENERATION_TYPES.includes(node.type);
  const { options, chosen, fastest, cheaper } = generates ? canvasV2Choices(models, node) : { options: [] };
  const busy = RUNNING.has(node.run?.state);
  const seconds = chosen ? canvasV2ClipSeconds(chosen.model, node.settings) : undefined;
  const mediaInputs = inputs.filter(input => input.media);
  const blocked = !live ? t('app.canvasV2.catalogStale') : !options.length ? t('app.canvasV2.noModels') : !node.body.trim() && !inputs.some(input => input.type === 'prompt' && input.body.trim()) ? t('app.canvasV2.emptyPrompt') : '';

  return <section aria-label={t('app.canvasV2.composer')} className="w-full rounded-2xl border border-[#34373F] bg-[#111216] p-3 text-[#F7F8FA] shadow-[0_12px_32px_rgba(0,0,0,.5)]">
    <label className="block text-xs font-semibold text-[#B6BBC5]">
      {t('app.canvasV2.titleLabel')}
      <input value={node.title} maxLength={CANVAS_V2_LIMITS.title} onChange={event => onChange({ title: event.target.value })}
        className="mt-1 min-h-11 w-full rounded-xl border border-[#34373F] bg-[#191B20] px-3 text-sm font-bold text-[#F7F8FA] focus:border-vx-accent focus:outline-none" />
    </label>
    {inputs.length > 0 && <div className="mt-3">
      <p className="text-xs font-semibold text-[#B6BBC5]">{t('app.canvasV2.inputs')}</p>
      <ul className="mt-1 flex flex-wrap gap-1.5">{inputs.map(input => <InputChip key={input.id} node={input} />)}</ul>
    </div>}
    <label className="mt-3 block text-xs font-semibold text-[#B6BBC5]">
      {t(generates ? 'app.canvasV2.promptLabel' : 'app.canvasV2.textLabel')}
      <textarea value={node.body} maxLength={CANVAS_V2_LIMITS.body} rows={generates ? 4 : 6} placeholder={t('app.canvasV2.promptPlaceholder')}
        onChange={event => onChange({ body: event.target.value })}
        className="mt-1 w-full resize-y rounded-xl border border-[#34373F] bg-[#191B20] p-3 text-sm leading-5 text-[#F7F8FA] placeholder:text-[#6B7080] focus:border-vx-accent focus:outline-none" />
    </label>
    {generates && <>
      {options.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t('app.canvasV2.model')}</span>
          <select value={chosen.model.id} onChange={event => onChange({ model: event.target.value })} disabled={busy}
            className="min-h-11 w-full rounded-xl border border-[#34373F] bg-[#191B20] px-2 text-xs font-bold text-[#F7F8FA]">
            {options.map(option => <option key={option.model.id} value={option.model.id}>
              {option === fastest ? t('app.canvasV2.fast', { model: option.model.name }) : option.model.name} · {t('app.canvasV2.credits', { credits: option.price })}
            </option>)}
          </select>
        </label>
        {cheaper && <button type="button" disabled={busy} onClick={() => onChange({ model: cheaper.model.id })}
          className="min-h-11 rounded-xl border border-[#34373F] px-3 text-xs font-bold text-vx-accent hover:border-vx-accent disabled:opacity-50">
          {t('app.canvasV2.switchCheaper', { model: cheaper.model.name, credits: cheaper.price })}
        </button>}
      </div>}
      {chosen && node.settings?.duration && seconds !== node.settings.duration && <p className="mt-2 text-xs text-[#B6BBC5]">{t('app.canvasV2.lengthNote', { seconds })}</p>}
      {mediaInputs.length > 0 && <p className="mt-2 text-xs text-[#B6BBC5]">{t('app.canvasV2.refsNote')}</p>}
      {(notice || blocked) && <p role="status" className="mt-2 text-xs font-bold text-amber-200">{notice || blocked}</p>}
      <button type="button" data-canvas-v2-create="" disabled={busy || Boolean(blocked) || !chosen} onClick={() => onCreate(chosen)}
        className="mt-3 min-h-11 w-full rounded-full bg-white px-4 text-sm font-black text-[#0B0C0E] hover:bg-[#E9EAEE] disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? t('app.canvasV2.run.running') : chosen ? t('app.canvasV2.create', { credits: chosen.price }) : t('app.canvasV2.createPlain')}
      </button>
    </>}
  </section>;
}
