'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { studioStart } from '../../../lib/i18n/messages/motion/studioStart.mjs';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { activeTierOf, sizeForDraft, unitPrice } from '../_lib/createSwitchPrice';
import { promptModels } from '../_lib/starterModels';
import { distinctShelfNames } from '../_lib/tokens';
import { outputDurationLabel } from '../_lib/chatMedia';
import { creditLabel } from '../_lib/modelPricing';
import { CREATE_KINDS, HANDED_OVER } from '../_lib/createKinds';
import { usePromptReferences } from './PromptReferences';
import { Seedance25Actions } from './Seedance25Actions';
import { PromptCount, PromptOver, promptUse } from './PromptCount';
import { StudioPicker, ModelMark } from './StudioPicker';
import { Icon } from './Icon';
import styles from './StudioFrame.module.css';

const studioCopy = t => key => tOr(t, 'app.studioStart.' + key, studioStart[key]);

export function StudioTitle({ mode }) {
  const { t } = useI18n();
  const say = studioCopy(t);
  return <p>{say(mode ? mode + 'Title' : 'home')}</p>;
}

export function StudioBanner({ mode }) {
  const { t } = useI18n();
  const say = studioCopy(t);
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return <div className={styles.banner}>
    <a href={mode ? '/app#gallery-season' : '#gallery-season'}>
      <strong>{say('collection')}</strong>
      <span>{say('see')}</span>
    </a>
    <button type="button" aria-label={say('dismiss')} onClick={() => setVisible(false)}><Icon name="close" /></button>
  </div>;
}

export function StudioComposer(props) {
  const { mode, kindNow, kindStart, chooseKind, nameOf, setSeconds, models, prompt, priceReady,
    setPrompt, onSubmit, onStart } = props;
  const { t, locale } = useI18n();
  const say = studioCopy(t);
  const video = kindNow === 'video';
  const music = !!HANDED_OVER[kindNow];
  const refs = usePromptReferences({ video, music, models, say, priceReady, textModel: props.model.id });
  const choices = refs.attached ? refs.choices : props.choices;
  const setModelId = refs.attached ? refs.select : props.setModelId;
  const model = (refs.attached && refs.model) || props.model;
  const lengths = video && model.durations?.length ? model.durations : props.lengths;
  // The text model can be fixed at 8s even while an attached photo can do 30s.
  const requested = refs.attached ? props.wanted ?? props.seconds : props.seconds;
  const seconds = lengths.includes(requested) ? requested : lengths[0];
  const { used, max, over: promptTooLong } = promptUse(prompt, music ? HANDED_OVER[kindNow] : model);
  const unit = video ? t('slip.unitClip', { length: outputDurationLabel(model, seconds) }) : t('slip.unitImage');
  const [aspect, setAspect] = useState('');
  const [resolution, setResolution] = useState(null);
  const [sound, setSound] = useState(null);
  const audioEnabled = model.audioOptions?.length > 1
    ? (sound?.model === model.id ? sound.value : model.presentation?.audioIncluded ?? true) : undefined;
  const [output, setOutput] = useState(null);
  const saveSize = output?.kind === kindNow ? output.size : '';
  const options = model.aspects || [];
  const ratio = options.includes(aspect) ? aspect : options[0];
  const sized = sizeForDraft(model, seconds + 's', ratio, !priceReady || refs.attached);
  const tier = activeTierOf(sized, resolution?.model === model.id ? resolution.id : '');
  const cost = unitPrice(sized, tier, seconds);
  function submit(event) {
    event.preventDefault();
    if (refs.blocked || promptTooLong) return;
    if (refs.attached) refs.review({ prompt, ratio, seconds, resolution: tier?.id, saveSize, onStart });
    else onSubmit(event, ratio, tier?.id, publicModelId(model.id), saveSize, audioEnabled);
  }
  // Whole clips must use the measured quote and its own final confirmation.
  // Unmount the ordinary Generate button until the user returns to stills.
  if (refs.fullClip) {
    const { model: clip, file, brief, back } = refs.fullClip;
    return <div className={styles.composer} data-testid="whole-clip-prompt">
      <Seedance25Actions key={clip.id} models={[clip]} file={file}
        inline={{ initial: prompt.trim() || brief, back, backLabel: say('useStills'), update: setPrompt }} />
    </div>;
  }
  return <>
    {!mode && <div className={styles.tabs} role="group" aria-label={t('slip.aria')}>
      {['video', 'image'].map(kind => kindStart[kind] && <button key={kind} type="button"
        aria-pressed={kindNow === kind} onClick={() => chooseKind(kind)}>{t('home.models.' + kind)}</button>)}
      {!refs.attached && CREATE_KINDS.filter(([kind]) => HANDED_OVER[kind]).map(([kind, key]) =>
        <button type="button" key={kind} onClick={() => chooseKind(kind)} aria-pressed={kindNow === kind}>{t(key)}</button>)}
      {video && !refs.attached && <Link href={'/app/templates?collection=stories&stories=1#motion-templates'}
        prefetch={false} target={prompt.trim() ? '_blank' : undefined} rel="noopener">{t('app.chat.skill.storyboard.name')}</Link>}
      <Link href="/app/chat">{say('assistant')}</Link>
    </div>}
    <form onSubmit={submit} {...refs.handlers} data-testid="home-prompt" className={styles.composer} aria-label={t('slip.aria')}>
      {refs.tray}
      <div className={styles.prompt}>
        {refs.picker}
        <label className="sr-only" htmlFor="slip-prompt">{t('slip.prompt')}</label>
        <textarea id="slip-prompt" rows={3} value={prompt} onChange={e => setPrompt(e.target.value)}
          placeholder={music ? t('slip.placeholder') : say(kindNow)}
          aria-describedby="slip-prompt-count" aria-invalid={promptTooLong} />
      </div>
      <div className={styles.usage}>
        <PromptOver t={t} locale={locale} used={used} max={max} className="text-xs" />
        <PromptCount id="slip-prompt-count" t={t} locale={locale} used={used} max={max} className={used ? '' : 'sr-only'} />
      </div>
      <div className={styles.controls}>
        {music ? <span>{t('slip.quoted')}</span> : <>
          {!!choices.length && <StudioPicker attached={refs.attached} reference={refs.options} saveSize={saveSize}
            setSaveSize={size => setOutput({ kind: kindNow, size })} {...{ video, model: sized, choices, setModelId, nameOf, seconds, lengths,
            setSeconds: value => { if (tier?.seconds && value !== seconds) setResolution(null); setSeconds(value); },
            ratio, setAspect: value => { if (tier?.aspect && value !== ratio) setResolution(null); setAspect(value); }, tier, setResolution, priceReady, say, t, audioEnabled, setSound }} />}
        </>}
        <button type="submit" className={styles.generate} disabled={promptTooLong || refs.blocked}>
          {t('slip.generate')}
          {priceReady && !refs.blocked && !music && <><Icon name="coins" /><bdi>{cost} cr</bdi></>}
          <span><Icon name="arrowUp" size={17} /></span>
        </button>
      </div>
      <p className="sr-only" aria-live="polite">{priceReady && !refs.blocked && !music ? [nameOf(model), unit, creditLabel(cost), t('slip.back', { n: cost })].join(', ') : ''}</p>
    </form>
  </>;
}

export function StudioModels({ models, kind }) {
  const { t } = useI18n();
  const say = studioCopy(t);
  const names = distinctShelfNames(models);
  return <section className={styles.models}>
    <header>
      <h2>{say('models')}</h2>
      <Link href={'/app/create?workflow=' + kind}>{say('advanced')}<Icon name="sliders" /></Link>
    </header>
    <div>
      {promptModels(models, kind).map(model => {
        const seconds = model.durations?.[0] || 5;
        const tier = activeTierOf(model);
        const details = [tier?.label || tier?.id || model.presentation?.resolutionLabel,
          kind === 'video' && outputDurationLabel(model, seconds),
          creditLabel(unitPrice(model, tier, seconds))].filter(Boolean);
        return <Link key={model.id} href={'/app/create?model=' + publicModelId(model.id)} prefetch={false}>
          <ModelMark model={model} />
          <span><strong>{names(model)}</strong><small>{details.join(' · ')}</small></span>
          <Icon name="arrowUpRight" />
        </Link>;
      })}
    </div>
  </section>;
}
