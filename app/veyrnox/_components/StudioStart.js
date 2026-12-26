'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { studioStart } from '../../../lib/i18n/messages/motion/studioStart.mjs';
import { outputDurationLabel } from '../_lib/chatMedia';
import { creditLabel } from '../_lib/modelPricing';
import { CREATE_KINDS, HANDED_OVER } from '../_lib/createKinds';
import { PromptCount, PromptOver } from './PromptCount';
import { Icon } from './Icon';
import styles from './StudioFrame.module.css';

const text = (t, key) => tOr(t, 'app.studioStart.' + key, studioStart[key]);

export function StudioTitle() {
  const { t } = useI18n();
  return <p>{text(t, 'home')}</p>;
}

export function StudioBanner() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return <div className={styles.banner}>
    <a href="#gallery-season">
      <strong>{text(t, 'collection')}</strong>
      <span>{text(t, 'see')}</span>
    </a>
    <button type="button" aria-label={text(t, 'dismiss')} onClick={() => setVisible(false)}><Icon name="close" /></button>
  </div>;
}

const routes = [
  ['film', 'filmSlate', '/app/create?workflow=film'],
  ['animate', 'video', '/app/create?workflow=animate'],
  ['frames', 'frameCorners', '/app/create?workflow=frames'],
  ['extend', 'arrowsOut', '/app/create?workflow=extend'],
  ['restyle', 'wand', '/app/create?workflow=restyle'],
  ['imageEdit', 'image', '/app/create?workflow=edit'],
  ['remix', 'sparkle', '#gallery-remix'],
  ['tools', 'gridFour', '/app/tools'],
];

export function StudioComposer({
  kindNow, kindStart, chooseKind, model, choices, setModelId, nameOf, seconds, lengths, setSeconds,
  cost, unit, priceReady, prompt, setPrompt, used, max, promptTooLong, onSubmit,
}) {
  const { t, locale } = useI18n();
  const [aspect, setAspect] = useState('');
  const options = model.aspects || [];
  const ratio = options.includes(aspect) ? aspect : options[0];
  const video = kindNow === 'video';
  const music = !!HANDED_OVER[kindNow];
  const refMode = video ? 'reference' : 'edit';
  return <>
    <div className={styles.tabs} role="group" aria-label={t('slip.aria')}>
      {['video', 'image'].map(kind => kindStart[kind] && <button key={kind} type="button"
        aria-pressed={kindNow === kind} onClick={() => chooseKind(kind)}>{t('home.models.' + kind)}</button>)}
      <Link href="/app/chat">{text(t, 'assistant')}</Link>
    </div>
    <form onSubmit={e => onSubmit(e, ratio)} data-testid="home-prompt" className={styles.composer} aria-label={t('slip.aria')}>
      <div className={styles.prompt}>
        {!music && <Link href={'/app/create?workflow=' + refMode} aria-label={text(t, 'reference')} title={text(t, 'reference')}>
          <Icon name="plus" size={18} />
        </Link>}
        <label className="sr-only" htmlFor="slip-prompt">{t('slip.prompt')}</label>
        <textarea id="slip-prompt" rows={3} value={prompt} onChange={e => setPrompt(e.target.value)}
          placeholder={music ? t('slip.placeholder') : text(t, kindNow)}
          aria-describedby="slip-prompt-count" aria-invalid={promptTooLong} />
      </div>
      <div className={styles.usage}>
        <PromptOver t={t} locale={locale} used={used} max={max} className="text-xs" />
        <PromptCount id="slip-prompt-count" t={t} locale={locale} used={used} max={max} className={used ? '' : 'sr-only'} />
      </div>
      <div className={styles.controls}>
        {music ? <span>{t('slip.quoted')}</span> : <>
          <select aria-label={t('slip.model')} value={model.id} onChange={e => setModelId(e.target.value)}>
            {choices.map(m => <option key={m.id} value={m.id}>{nameOf(m)}</option>)}
          </select>
          {ratio && <select aria-label={text(t, 'aspect')} value={ratio} onChange={e => setAspect(e.target.value)}>
            {options.map(value => <option key={value}>{value}</option>)}
          </select>}
          {video && (lengths.length > 1
            ? <select aria-label={t('slip.length')} value={seconds} onChange={e => setSeconds(Number(e.target.value))}>
              {lengths.map(s => <option key={s} value={s}>{outputDurationLabel(model, s)}</option>)}
            </select> : <span>{outputDurationLabel(model, seconds)}</span>)}
          {model.presentation?.resolutionLabel && <span>{model.presentation.resolutionLabel}</span>}
          <button type="submit" disabled={promptTooLong} aria-label={text(t, 'settings')} title={text(t, 'settings')}><Icon name="sliders" size={18} /></button>
        </>}
        <button type="submit" className={styles.generate} disabled={promptTooLong}>
          {t('slip.generate')}
          {priceReady && !music && <><Icon name="coins" /><bdi>{cost} cr</bdi></>}
          <span><Icon name="arrowUp" size={17} /></span>
        </button>
      </div>
      <p className="sr-only" aria-live="polite">{priceReady && !music ? [nameOf(model), unit, creditLabel(cost), t('slip.back', { n: cost })].join(', ') : ''}</p>
    </form>
    <div className={styles.chips}>
      {routes.map(([key, icon, href]) => <Link key={key} href={href} prefetch={false}><Icon name={icon} />{text(t, key)}</Link>)}
      {CREATE_KINDS.filter(([kind]) => HANDED_OVER[kind]).map(([kind, key]) =>
        <button type="button" key={kind} onClick={() => chooseKind(kind)} aria-pressed={kindNow === kind}>
          <Icon name="music" />{t(key)}
        </button>)}
    </div>
  </>;
}
