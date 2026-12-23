'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { CANVAS_V2_GENERATION_TYPES, CANVAS_V2_LIMITS } from '../../_lib/canvasV2Graph.mjs';
import { canvasV2Choices, canvasV2ClipSeconds, canvasV2ReferenceMax, canvasV2Seconds } from '../../_lib/canvasV2Run.js';
import { activeTierOf } from '../../_lib/createSwitchPrice.js';
import { Icon } from '../Icon';
import { CanvasV2Thumb } from './CanvasV2Media';
import { CanvasV2MenuItem, CanvasV2Popover, ICON_BUTTON } from './CanvasV2Popover';

const RUNNING = new Set(['submitting', 'queued', 'running']);
const PICKER = 'inline-flex min-h-11 max-w-[13rem] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-medium text-[#F7F8FA] hover:bg-[#202227] focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-50';
const PANEL = 'bottom-12 start-0 max-h-[min(22rem,50vh)] overflow-y-auto p-2';
const OPTION = 'inline-flex min-h-11 min-w-14 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-vx-accent';
const option = on => `${OPTION} ${on ? 'border-[#6B7080] bg-[#2A2D34] text-[#F7F8FA]' : 'border-[#34373F] text-[#B6BBC5] hover:text-[#F7F8FA]'}`;

/** An input with its real preview: the picture or poster for media, the opening words for text. */
function InputChip({ node, onRemove }) {
  const { t } = useI18n();
  const title = node.title || t(`app.canvasV2.node.${node.type}`);
  return <li className="relative shrink-0" title={title} aria-label={t('app.canvasV2.inputChip', { title })}>
    <CanvasV2Thumb node={node} />
    <button type="button" onClick={onRemove} aria-label={t('app.canvasV2.removeInput', { title })}
      className="absolute -end-2 -top-2 inline-flex h-6 w-6 items-center justify-center rounded-full border border-[#34373F] bg-[#111216] text-[#F7F8FA] before:absolute before:-inset-2 hover:bg-[#2A2D34] focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="close" size={10} /></button>
  </li>;
}

/** The outline of a frame shape, drawn to its own proportions. */
function Shape({ aspect }) {
  const [w, h] = aspect.split(':').map(Number);
  const scale = 14 / Math.max(w, h);
  return <span aria-hidden="true" className="inline-block shrink-0 rounded-[2px] border-[1.5px] border-current" style={{ width: Math.max(5, w * scale), height: Math.max(5, h * scale) }} />;
}

function Settings({ node, model, onChange }) {
  const { t } = useI18n();
  const settings = node.settings || {};
  const set = patch => onChange({ settings: { ...settings, ...patch } });
  const aspects = (model.aspects || []).filter(value => /^\d{1,2}:\d{1,2}$/.test(value));
  const lengths = model.kind === 'video' ? model.durations || [] : [];
  const tiers = model.resolutionTiers?.options || [];
  const group = (title, children) => <div className="mb-3 last:mb-0"><p className="mb-2 text-xs font-semibold text-[#F7F8FA]">{title}</p><div className="flex flex-wrap gap-2">{children}</div></div>;
  return <div className="w-[min(20rem,78vw)] p-2">
    {aspects.length > 0 && group(t('app.canvasV2.aspect'), aspects.map(value => <button key={value} type="button" aria-pressed={settings.aspect === value} onClick={() => set({ aspect: value })} className={option(settings.aspect === value)}><Shape aspect={value} />{value}</button>))}
    {lengths.length > 0 && group(t('app.canvasV2.length'), lengths.map(value => <button key={value} type="button" aria-pressed={canvasV2Seconds(model, settings) === value} onClick={() => set({ duration: value })} className={option(canvasV2Seconds(model, settings) === value)}>{t('app.canvasV2.seconds', { seconds: canvasV2ClipSeconds(model, { ...settings, duration: value }) })}</button>))}
    {tiers.length > 0 && group(t('app.canvasV2.resolution'), tiers.map(tier => <button key={tier.id} type="button" aria-pressed={activeTierOf(model, settings.quality)?.id === tier.id} onClick={() => set({ quality: tier.id })} className={option(activeTierOf(model, settings.quality)?.id === tier.id)}>{tier.id}</button>))}
  </div>;
}

/**
 * The composer under a selected card: its inputs, its direction, and one row of choices ending in the price and Create.
 * Generation cards default to the fastest model that fits, and send only when Create is pressed.
 */
export function CanvasV2Composer({ node, inputs, references = 0, models, live, onChange, onCreate, onAddInput, onRemoveInput, expanded, onExpand, notice }) {
  const { t } = useI18n();
  const generates = CANVAS_V2_GENERATION_TYPES.includes(node.type);
  const { options, chosen, fastest, cheaper, canReference, usesReferences } = generates ? canvasV2Choices(models, node, references) : { options: [] };
  const busy = RUNNING.has(node.run?.state);
  const model = chosen?.model;
  const seconds = model ? canvasV2ClipSeconds(model, node.settings) : undefined;
  const max = usesReferences ? canvasV2ReferenceMax(model) : 0;
  const usesPictures = generates && node.settings?.refs !== false;
  const waiting = usesPictures && inputs.some(input => input.type === 'image' && RUNNING.has(input.run?.state));
  const unfinished = usesPictures && inputs.some(input => ['image', 'reference'].includes(input.type) && !input.media);
  const blocked = !live ? t('app.canvasV2.catalogStale') : !options.length ? t('app.canvasV2.noModels') : !node.body.trim() && !inputs.some(input => input.type === 'prompt' && input.body.trim()) ? t('app.canvasV2.emptyPrompt') : waiting ? t('app.canvasV2.inputRunning') : '';
  const aspect = model?.aspects?.includes(node.settings?.aspect) ? node.settings.aspect : null;
  const tier = model ? activeTierOf(model, node.settings?.quality) : null;
  const summary = [aspect || (model?.aspects?.length ? t('app.canvasV2.auto') : null), tier?.id, seconds ? t('app.canvasV2.seconds', { seconds }) : null].filter(Boolean);
  const hint = unfinished ? t('app.canvasV2.inputEmpty') : usesReferences ? t('app.canvasV2.refsUsed', { used: Math.min(max, references), count: references })
    : inputs.some(input => input.media) ? t('app.canvasV2.refsNote')
      : model && node.settings?.duration && seconds !== node.settings.duration ? t('app.canvasV2.lengthNote', { seconds }) : '';

  return <section aria-label={t('app.canvasV2.composer')} className="flex h-full w-full flex-col rounded-2xl bg-[#111216] p-3 text-[#F7F8FA] shadow-[0_12px_32px_rgba(0,0,0,.5)]">
    <div className="flex items-start gap-3">
      {generates && <ul aria-label={t('app.canvasV2.inputs')} className="flex min-w-0 flex-1 gap-3 overflow-x-auto pe-2 pt-2">
        <li className="shrink-0"><button type="button" onClick={onAddInput} aria-label={t('app.canvasV2.addInput')} title={t('app.canvasV2.addInput')}
          className="inline-flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-[#6B7080] text-[#B6BBC5] hover:text-[#F7F8FA] focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="plus" size={20} /></button></li>
        {inputs.map(input => <InputChip key={input.id} node={input} onRemove={() => onRemoveInput(input.id)} />)}
      </ul>}
      <input value={node.title} maxLength={CANVAS_V2_LIMITS.title} aria-label={t('app.canvasV2.titleLabel')} onChange={event => onChange({ title: event.target.value })}
        className={`min-h-11 rounded-lg bg-transparent px-2 text-xs text-[#B6BBC5] hover:bg-[#191B20] focus:bg-[#191B20] focus:text-[#F7F8FA] focus-visible:outline-2 focus-visible:outline-vx-accent ${generates ? 'hidden w-32 shrink-0 text-end sm:block' : 'min-w-0 flex-1'}`} />
      <button type="button" onClick={onExpand} aria-pressed={expanded} aria-label={t(expanded ? 'app.canvasV2.shrinkComposer' : 'app.canvasV2.growComposer')} className={ICON_BUTTON}><Icon name={expanded ? 'arrowsIn' : 'arrowsOut'} size={16} /></button>
    </div>
    <textarea value={node.body} maxLength={CANVAS_V2_LIMITS.body} placeholder={t('app.canvasV2.promptPlaceholder')} aria-label={t(generates ? 'app.canvasV2.promptLabel' : 'app.canvasV2.textLabel')}
      onChange={event => onChange({ body: event.target.value })} dir="auto"
      className="mt-1 min-h-0 w-full flex-1 resize-none rounded-lg bg-transparent p-1.5 text-[15px] leading-6 text-[#F7F8FA] placeholder:text-[#8A8F9B] focus-visible:outline-2 focus-visible:outline-vx-accent" />
    <div className="flex min-h-6 items-center gap-3 px-1.5 text-xs text-[#B6BBC5]">
      <p role="status" className={`min-w-0 flex-1 truncate ${notice || blocked ? 'font-semibold text-[#F7F8FA]' : ''}`} title={(generates && (notice || blocked)) || hint}>{(generates && (notice || blocked)) || hint}</p>
      <span dir="ltr" className="tabular-nums">{node.body.length} / {CANVAS_V2_LIMITS.body}</span>
    </div>
    {generates && <div className="flex items-center gap-1">
      <div className="flex min-w-0 flex-1 flex-wrap items-center">
        {model && <CanvasV2Popover label={t('app.canvasV2.model')} chevron disabled={busy} triggerClassName={PICKER} panelClassName={PANEL} trigger={<span className="truncate">{model.name}</span>}>
          {close => <ul className="w-[min(20rem,78vw)]">{options.map(item => <li key={item.model.id}>
            <button type="button" aria-pressed={item === chosen} onClick={() => { onChange({ model: item.model.id }); close(); }}
              className="flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-start hover:bg-[#202227] focus-visible:outline-2 focus-visible:outline-vx-accent">
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item === fastest ? t('app.canvasV2.fast', { model: item.model.name }) : item.model.name}</span>
                <span className="block text-xs text-vx-money">{t('app.canvasV2.credits', { credits: item.price })}</span></span>
              {item === chosen && <Icon name="check" size={16} />}
            </button></li>)}</ul>}
        </CanvasV2Popover>}
        {canReference && <CanvasV2Popover label={t('app.canvasV2.mode')} chevron disabled={busy} triggerClassName={PICKER} panelClassName={`${PANEL} w-60`} trigger={<span className="truncate">{t(usesReferences ? 'app.canvasV2.modeRefs' : 'app.canvasV2.modeWords')}</span>}>
          {close => [true, false].map(refs => <CanvasV2MenuItem key={String(refs)} icon={refs ? 'image' : 'textLines'} label={t(refs ? 'app.canvasV2.modeRefs' : 'app.canvasV2.modeWords')} checked={usesReferences === refs}
            onClick={() => { onChange({ settings: { ...node.settings, refs } }); close(); }} />)}
        </CanvasV2Popover>}
        {summary.length > 0 && <CanvasV2Popover label={t('app.canvasV2.settings')} chevron disabled={busy} triggerClassName={PICKER} panelClassName={PANEL} trigger={<>{aspect && <Shape aspect={aspect} />}<span className="truncate">{summary.join(' · ')}</span></>}>
          {() => <Settings node={node} model={model} onChange={onChange} />}
        </CanvasV2Popover>}
        {cheaper && <button type="button" disabled={busy} onClick={() => onChange({ model: cheaper.model.id })} className={`${PICKER} text-vx-accent`}>
          <span className="truncate">{t('app.canvasV2.switchCheaper', { model: cheaper.model.name, credits: cheaper.price })}</span>
        </button>}
      </div>
      {chosen && <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-1 px-1 text-sm font-semibold tabular-nums text-vx-money"><Icon name="coins" size={16} />{chosen.price}</span>}
      <button type="button" data-canvas-v2-create="" disabled={busy || Boolean(blocked) || !chosen} onClick={() => onCreate(chosen)}
        aria-label={busy ? t('app.canvasV2.run.running') : chosen ? t('app.canvasV2.create', { credits: chosen.price }) : t('app.canvasV2.createPlain')}
        title={chosen ? t('app.canvasV2.create', { credits: chosen.price }) : t('app.canvasV2.createPlain')}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#0B0C0E] hover:bg-[#E9EAEE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:cursor-not-allowed disabled:opacity-40"><Icon name="arrowUp" size={20} /></button>
    </div>}
  </section>;
}
