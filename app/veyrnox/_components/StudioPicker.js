'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { outputDurationLabel, videoAudioLabel } from '../_lib/chatMedia';
import { unitPrice, activeTierOf } from '../_lib/createSwitchPrice';
import { creditLabel } from '../_lib/modelPricing';
import { resolutionVariants } from '../_lib/modelVariants';
import { searchStudioModels } from '../_lib/searchStudioModels.mjs';
import { nativeSizeChoices, outputSizes, videoLengthChoices } from '../_lib/referencePlan.mjs';
import { Icon } from './Icon';
import styles from './StudioPicker.module.css';

const marks = [
  <path key="0" d="M3 5h5l4 7 4-7h5l-9 15zM12 12v8" />,
  <path key="1" d="M4.2 17.4a9.5 4 -35 1 0 15.6-10.9a9.5 4 -35 1 0-15.6 10.9zM12 9.5l.9 1.6 1.6.9-1.6.9-.9 1.6-.9-1.6-1.6-.9 1.6-.9z" />,
  <path key="2" d="M4 20c0-6 2-11 5-15M9.5 20c0-6 2-11 5-15M15 20c0-6 2-11 5-15" />,
  <path key="3" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM12 3l3.9 6.75M19.8 16.5H12M4.2 16.5l3.9-6.75" />,
  <path key="4" d="M3 4c2 0 2.5 12 4.5 12S10 8 12 8s2.5 8 4.5 8S19 4 21 4M6 20.5c2-1.3 4 1.3 6 0s4 1.3 6 0" />,
  <path key="5" d="M16.5 13.5A6.5 6.5 0 1 1 9.5 4.5a6.5 6.5 0 0 0 7 9zM3 20.5h18" />,
  <path key="6" d="M4 20C4 10 9 4 20 4c0 11-5 16-16 16zM13 8l-3.5 4.5h4L10.5 17" />,
  <path key="7" d="M12 3l7 6.5L12 21 5 9.5zM5 9.5h14M12 3L9 9.5 12 21M12 3l3 6.5L12 21" />,
];
const families = [/^veo/, /seedance/, /kling/, /magi|flux/, /wan/, /hailuo/, /banana/, /seedream/];

export function ModelMark({ model }) {
  const index = families.findIndex(pattern => pattern.test(model.id));
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {marks[index] || marks[0]}
  </svg>;
}

function resolutionLabel(model, choices) {
  return resolutionVariants(model.id, choices).find(row => row.model.id === model.id)?.label
    || model.presentation?.resolutionLabel;
}

function tierLabel(tier) {
  return tier?.label || (tier?.id === '4k' ? '4K' : tier?.id);
}

function lengthSteps(model, tier) {
  return videoLengthChoices(model, seconds => ({
    label: outputDurationLabel(model, seconds),
    price: unitPrice(model, tier?.seconds && tier.seconds !== seconds ? activeTierOf(model) : tier, seconds),
  }));
}

function ModelList({ choices, model, reference, pickClip, pick, nameOf, seconds, tier, priceReady, say }) {
  const [search, setSearch] = useState('');
  const field = useRef(null);
  useEffect(() => { field.current?.focus({ preventScroll: true }); }, []);
  const rows = choices.map(item => {
    const name = nameOf(item);
    const sizes = item.resolutionTiers?.options.map(tierLabel) || [resolutionLabel(item, choices)];
    const duration = item.durations?.includes(seconds) ? seconds : item.durations?.[0] || 5;
    const option = item.id === model.id ? tier : activeTierOf(item);
    const lengths = priceReady ? lengthSteps(item, option).map(step => step.label) : [];
    const length = item.kind === 'video' && (lengths.join(' / ') || outputDurationLabel(item, duration));
    const price = unitPrice(item, option, duration);
    const detail = [sizes.filter(Boolean).join(' / '), length,
      item.presentation?.audioIncluded && say('sound'), priceReady && (lengths.length > 1 ? creditLabel(price) + ' / ' + outputDurationLabel(item, duration) : creditLabel(price))].filter(Boolean).join(' · ');
    return { item, name, detail };
  });
  for (const clip of reference?.clips || []) {
    const label = say('mode.' + clip.mode);
    rows.push({ ...clip, label, detail: [label, 'MP4 ' + clip.lengths, '720p', clip.price + ' cr'].join(' · ') });
  }
  const { matches, suggestions } = searchStudioModels(rows, search);
  const select = row => row.mode ? pickClip(row.mode) : pick(row.item.id);
  return <>
    <label className={styles.search}>
      <Icon name="search" />
      <input ref={field} type="search" value={search} placeholder={say('search')}
        aria-label={say('search')} onChange={e => setSearch(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (matches.length === 1) select(matches[0]);
          }
        }} />
    </label>
    <div className={styles.results}>
      <p role="status">{matches.length ? say('models') : say('alternatives')}</p>
      {(matches.length ? matches : suggestions).map(({ item, name, detail, mode }) => (
        <button type="button" key={item.id} onClick={() => select({ item, mode })} aria-pressed={model.id === item.id}>
          <span className={styles.tile}><ModelMark model={item} /></span>
          <span><strong>{name}</strong>{detail && <small>{detail}</small>}</span>
          {model.id === item.id && <Icon name="check" />}
        </button>
      ))}
    </div>
  </>;
}

function DurationRail({ model, seconds, setSeconds, tier, label, priceReady, showModels, say }) {
  const priceId = useId();
  const steps = priceReady ? lengthSteps(model, tier) : [];
  const index = steps.findIndex(item => item.seconds === seconds);
  const value = outputDurationLabel(model, seconds);
  if (steps.length < 2 || index < 0) return <div className={styles.fixed}>
    <p>{value}</p>
    {showModels && <button type="button" onClick={showModels}>{say('models')}<Icon name="chevronDown" size={13} /></button>}
  </div>;
  return <>
    <div className={styles.rail}>
      <input className={styles.range} type="range" min={0} max={steps.length - 1} step={1} value={index}
        aria-label={label} aria-valuetext={value} style={{ '--p': index / (steps.length - 1) }}
        onChange={event => setSeconds(steps[Number(event.target.value)].seconds)} />
      <span>{value}</span>
    </div>
    <div className={styles.stops}>
      {steps.map((item, i) => <button type="button" key={item.label} aria-pressed={i === index}
        title={creditLabel(item.price)} aria-describedby={priceId + '-' + item.seconds}
        onClick={() => setSeconds(item.seconds)}>{item.label}</button>)}
      {steps.map(item => <span key={item.label + '-price'} id={priceId + '-' + item.seconds} hidden>{creditLabel(item.price)}</span>)}
    </div>
  </>;
}

function FrameShape({ ratio }) {
  const [w, h] = ratio.split(':').map(Number);
  if (!w || !h) return <Icon name="frameCorners" />;
  const scale = 16 / Math.max(w, h);
  return <svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true">
    <rect x={-w*scale/2} y={-h*scale/2} width={w*scale} height={h*scale} rx="1"
      stroke="currentColor" strokeWidth="1.5" fill="none" />
  </svg>;
}

function Settings({ model, choices, showModels, nameOf, priceReady, ratio, setAspect, seconds, setSeconds, tier, setResolution, saveSize, setSaveSize, say, t }) {
  const descriptionId = useId();
  const video = model.kind === 'video';
  const size = tierLabel(tier) || resolutionLabel(model, choices);
  // A generation size belongs to the selected model. Only Models can switch it.
  const native = priceReady ? nativeSizeChoices([{ model, durations: model.durations }],
    model.id, seconds, () => (model.resolutionTiers?.options || [null]).map(option => ({
      label: tierLabel(option) || resolutionLabel(model, choices),
      tierId: option?.id || '', price: unitPrice(model, option, seconds),
    }))) : [];
  const exports = outputSizes(model.kind);
  const shapes = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'];
  const aspects = video ? [...shapes.filter(value => model.aspects?.includes(value)),
    ...(model.aspects || []).filter(value => !shapes.includes(value))] : model.aspects;
  return <div className={styles.settings}>
    {!!model.aspects?.length && <fieldset>
      <legend>{say('aspect')}</legend>
      <div className={styles.segments} data-shapes={video || undefined}
        data-image-grid={!video && aspects.length > 6 || undefined}>
        {aspects.map(value => <button key={value} type="button" onClick={() => setAspect(value)}
          data-auto={value === 'auto' || undefined} aria-pressed={ratio === value}><FrameShape ratio={value} />{value}</button>)}
      </div>
    </fieldset>}
    {video && <fieldset>
      <legend className={styles.length}>{t('slip.length')}
        {priceReady && <bdi role="status">{creditLabel(unitPrice(model, tier, seconds))}</bdi>}
      </legend>
      <DurationRail {...{ model, seconds, setSeconds, tier, priceReady, showModels, say }} label={t('slip.length')} />
    </fieldset>}
    {native.length ? <fieldset>
      <legend>{say(video ? 'resolution' : 'generateSize')}</legend>
      {native.length === 1 ? <div className={styles.fixed}>
        <p data-native-size={native[0].label}>{native[0].label} · {creditLabel(native[0].price)}</p>
        {showModels && <button type="button" onClick={showModels}>{say('models')}<Icon name="chevronDown" size={13} /></button>}
      </div> : <div className={styles.segments}>
        {native.map(({ label, tierId, price }) => {
          const description = nameOf(model) + ' · ' + creditLabel(price);
          return <button key={label} type="button" aria-label={label} aria-describedby={descriptionId + '-' + label}
            data-native-size={label} title={description} aria-pressed={(tier?.id || '') === tierId}
            onClick={() => setResolution({ model: model.id, id: tierId })}>
            <strong>{label}</strong>
            <small>{creditLabel(price)}</small>
          </button>;
        })}
        {native.map(({ label, offer, price }) => <span key={label + '-description'} id={descriptionId + '-' + label} hidden>
          {nameOf(offer.model)} · {creditLabel(price)}
        </span>)}
      </div>}
    </fieldset> : size && <fieldset><legend>{say('resolution')}</legend><p>{size}</p></fieldset>}
    <details className={styles.save} open={!video || !!saveSize}>
      <summary>{say('saveSize')}{saveSize && ' · ' + saveSize}</summary>
      <div className={styles.segments}>
        {['', ...exports].map(value => <button key={value} type="button" aria-pressed={saveSize === value}
          aria-label={say('saveSize') + ' · ' + (value || say('original'))}
          onClick={() => setSaveSize(value)}>{value || say('original')}</button>)}
      </div>
      {saveSize && <small role="status">{say('sizeHint')}</small>}
    </details>
    <details className={styles.export}>
      <summary className="cursor-pointer py-1">{say('export')}</summary>
      <div className={styles.segments}>
        {exports.map(value => <Link key={value} prefetch={false}
          href={'/app/create?workflow=' + model.kind + '&finish=1&exportSize=' + value}>
          {value}<Icon name="arrowUpRight" size={13} />
        </Link>)}
      </div>
    </details>
  </div>;
}

const moreTools = '/app/templates?tools=motion#motion-templates';
const modeRoutes = {
  video: { animate: 'mode.animate', reference: 'mode.reference', frames: 'mode.frames', extend: 'mode.extend', restyle: 'mode.restyle', film: 'mode.film' },
  image: { edit: 'mode.edit', upscale: 'mode.upscale', still: 'mode.still' },
};

export function StudioPicker(props) {
  const { model, nameOf, setModelId, seconds, ratio, tier, t, say, video } = props;
  const [panel, setPanel] = useState(null);
  const wrapper = useRef(null);
  const panelId = useId();
  const summary = [ratio, video && outputDurationLabel(model, seconds),
    tierLabel(tier) || resolutionLabel(model, props.choices)].filter(Boolean).join(' / ')
    + (props.saveSize ? ' · ' + say('saveSize') + ' ' + props.saveSize : '');
  const routes = video ? modeRoutes.video : modeRoutes.image;
  const label = panel === 'mode' ? say('workflow') : panel === 'models' ? t('slip.model') : say('options');
  const { reference } = props;
  const mode = props.attached ? say('mode.' + reference.mode)
    : say(video ? 'videoMode' : 'imageMode');
  useEffect(() => {
    if (!panel) return;
    function outside(event) {
      if (!wrapper.current?.contains(event.target)) setPanel(null);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [panel]);
  function close() {
    setPanel(null);
    wrapper.current?.querySelector('button[aria-expanded=true]')?.focus({ preventScroll: true });
  }
  function toggle(key) {
    return {
      type: 'button', 'aria-expanded': panel === key,
      'aria-controls': panel === key ? panelId : undefined,
      onClick: () => setPanel(panel === key ? null : key),
    };
  }
  const modeButton = toggle('mode');
  return <div className={styles.picker} ref={wrapper} onKeyDown={event => {
    if (panel && event.key === 'Escape') { event.preventDefault(); close(); }
  }}>
    {props.attached && reference.modes.length === 1 ? <span className={styles.attached}>{mode}</span> : <button {...modeButton} className={styles.mode}>
      {mode}<Icon name="chevronDown" size={12} />
    </button>}
    <button {...toggle('models')} className={styles.model} aria-label={t('slip.model') + ' · ' + nameOf(model)}>
      <ModelMark model={model} /><span>{nameOf(model)}</span>
    </button>
    {video && typeof props.audioEnabled === 'boolean' ? <button type="button" role="switch" className={styles.audio}
      aria-checked={props.audioEnabled} aria-label={t('app.chat.media.generateAudio')}
      onClick={() => props.setSound({ model: model.id, value: !props.audioEnabled })}>
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${props.audioEnabled ? 'bg-vx-accent' : 'bg-vx-fg-faint'}`} />
      {videoAudioLabel(model, props.audioEnabled)}
    </button> : video && typeof model.presentation?.audioIncluded === 'boolean' && <span className={styles.audio}>
      <svg width="15" height="15" viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.7" aria-hidden="true">
        <ellipse cx="6" cy="14.5" rx="3.7" ry="3.1" /><path d="M9.7 14V2c2.4 3.8 5.2 4.4 8 5" />
      </svg>{videoAudioLabel(model)}
    </span>}
    <button {...toggle('settings')} className={styles.summary} aria-label={[say('options'), summary].filter(Boolean).join(' · ')}>
      {summary || say('options')}<Icon name="sliders" />
    </button>
    {panel && <div key={panel} id={panelId} role="group" aria-label={label}
      className={styles.popover} data-panel={panel}>
      {panel === 'models' ? <ModelList {...props} pickClip={key => { close(); reference.choose(key, true); }} pick={id => { setModelId(id); close(); }} />
        : panel === 'settings' ? <Settings {...props} showModels={props.choices.length > 1 ? () => setPanel('models') : null} />
        : props.attached ? <div className={styles.modes}>
          {reference.modes.map(key => <button type="button" key={key} aria-pressed={key === reference.mode}
            onClick={() => { reference.setMode(key); close(); }}>
            {say('mode.' + key)}{key === reference.mode && <Icon name="check" />}
          </button>)}
        </div> : <div className={styles.modes}>
          <button type="button" onClick={close}><Icon name="check" />{mode}</button>
          {Object.entries(routes).map(([key, copy]) => ['animate','reference','frames','extend','restyle','edit'].includes(key) ?
            <button key={key} type="button" onClick={() => { close(); reference.choose(key); }}>
              {key === 'frames' ? <span className="text-start">{say(copy)}
                <small className="block text-vx-fg-muted">{say('frameSources')}</small>
              </span> : say(copy)}
              <Icon name="plus" size={15} />
            </button> :
            <Link key={key} prefetch={false} href={'/app/create?workflow=' + key}>
              {say(copy)}<Icon name="arrowUpRight" />
            </Link>)}
          <Link href={moreTools} prefetch={false} onClick={close}>
            {say('tools')}<Icon name="arrowUpRight" />
          </Link>
        </div>}
    </div>}
  </div>;
}
