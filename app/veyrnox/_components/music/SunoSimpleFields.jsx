'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { buildMusicSamplePrompt } from '../../../../lib/musicDiscover';
import { MusicDescribeRestoredNotice } from './MusicDescribeRestoredNotice';
import { MusicSampleSeedCard } from './MusicSampleSeedCard';
import { LicensedTemplateCard } from './LicensedTemplateCard';
import { MusicPromptBox } from './MusicPromptBox';
import { MusicCreateControlsRow, MusicModelChoices } from './MusicCreateControlsRow';
import { MusicCreateAction } from './MusicCreateAction';
import { MusicDurationField } from './MusicDurationField';
import { useMusicCreateSession } from './MusicCreateSession';
import { capSunoText, initialSunoInstrumental, sunoLimit, sunoDescribeQuoteRequest, sunoDuration } from './musicSunoForm';
import { buildMusicDirection, EMPTY_MUSIC_DIRECTION, MusicAdvancedDirectionFields } from './MusicAdvancedDirectionFields';

export function SunoSimpleFields({ describeRestored, setDescribeRestored, entitlements, model, modelId, setModelId, description, setDescription, sampleSeed, sampleMix, onRemoveSample, instrumental, setInstrumental, clearQuote, reviewQuote, canQuote, hasSharedSlot, title, setTitle, activeTemplate, onRemoveTemplate }) {
  const { t } = useI18n();
  const { pendingConfirmation, busy } = useMusicCreateSession();
  const promptMax = sunoLimit(model, 'prompt');
  const [direction, setDirection] = useState(EMPTY_MUSIC_DIRECTION);
  const [wantedDuration, setDurationSeconds] = useState(null);
  const durationSeconds = sunoDuration(model, wantedDuration);
  const basePrompt = sampleSeed ? buildMusicSamplePrompt(sampleSeed, description, sampleMix) : description;
  const directedPrompt = buildMusicDirection(basePrompt, direction, promptMax);
  const request = model ? sunoDescribeQuoteRequest({ model, prompt: directedPrompt, instrumental, title, durationSeconds }) : null;
  useEffect(() => {
    if (model?.instrumental_only && !instrumental) setInstrumental(true);
  }, [instrumental, model, setInstrumental]);
  async function review() { if (canQuote && request) return reviewQuote(request); return null; }
  function updateDirection(next) {
    const voiceChanged = next.voice !== direction.voice;
    setDirection(next);
    if (voiceChanged) setInstrumental(next.voice === 'Instrumental' || Boolean(model?.instrumental_only));
    clearQuote();
  }
  function startFresh() {
    setDescription(''); setDirection(EMPTY_MUSIC_DIRECTION); setTitle('');
    setInstrumental(initialSunoInstrumental(model)); setDescribeRestored(false); clearQuote();
  }
  return <>
    <fieldset disabled={Boolean(pendingConfirmation)} className="min-w-0 space-y-3">
      {describeRestored ? <MusicDescribeRestoredNotice onStartFresh={startFresh} /> : null}
      <MusicSampleSeedCard seed={sampleSeed} mix={sampleMix} onRemove={onRemoveSample} />
      <LicensedTemplateCard disabled={Boolean(busy)} template={activeTemplate} onRemove={onRemoveTemplate} />
      <MusicPromptBox limitByCodePoint value={description} max={promptMax} onChange={value => { setDescription(capSunoText(value, promptMax)); clearQuote(); }} />
      <MusicCreateControlsRow instrumental={instrumental} locked={model?.instrumental_only}
        onInstrumental={checked => { setInstrumental(checked); setDirection(current => ({ ...current, voice: checked ? 'Instrumental' : '' })); clearQuote(); }}
        durationDisabled={!instrumental} durationText={instrumental ? `${durationSeconds}s` : t('app.music.suno.gender.auto')} duration={model?.controls?.duration_seconds && <MusicDurationField id="music-duration" ariaLabel={t('app.music.suno.duration')} value={durationSeconds} onChange={event => { setDurationSeconds(Number(event.target.value)); clearQuote(); }} bounds={model.controls.duration_seconds} blockSeconds={model.controls.duration_price_block_seconds} />}
        modelText={model?.name} models={entitlements?.models?.length > 1 && <MusicModelChoices models={entitlements.models} selected={model?.id || modelId} onSelect={id => { const item = entitlements.models.find(item => item.id === id); setModelId(id); setInstrumental(Boolean(item.instrumental_only) || direction.voice === 'Instrumental'); clearQuote(); }} />}
        style={<><label className="block text-sm">{t('app.music.suno.title')}<input disabled={!instrumental || model?.controls?.title === false} value={title} onChange={event => { setTitle(event.target.value); clearQuote(); }} maxLength={sunoLimit(model, 'title')} className="mt-2 min-h-11 w-full rounded-xl border border-vx-border bg-vx-base px-3" /></label>{!instrumental ? <p className="text-xs text-vx-fg-muted">{t('app.music.suno.describeVocalControls')}</p> : null}<MusicAdvancedDirectionFields value={direction} onChange={updateDirection} voiceLocked={model?.instrumental_only} /></>} />
    </fieldset>
    <MusicCreateAction request={request} ready={canQuote} review={review} context={{ title: title.trim() }} hasSharedSlot={hasSharedSlot} missing={model?.available === false ? t('app.music.suno.hint.plan_required') : !directedPrompt.trim() ? t('app.music.suno.brief') : ''} />
  </>;
}
