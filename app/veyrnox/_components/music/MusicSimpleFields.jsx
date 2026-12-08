'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { MusicSampleSeedCard } from './MusicSampleSeedCard';
import { LicensedTemplateCard } from './LicensedTemplateCard';
import { MusicDescribeRestoredNotice } from './MusicDescribeRestoredNotice';
import { MusicPromptBox } from './MusicPromptBox';
import { MusicCreateControlsRow, MusicModelChoices } from './MusicCreateControlsRow';
import { MusicAdvancedDirectionFields } from './MusicAdvancedDirectionFields';
import { MusicDurationField } from './MusicDurationField';
import { MusicTempoKeyControls } from './MusicTempoKeyControls';
import { MusicCreateAction } from './MusicCreateAction';
import { useMusicCreateSession } from './MusicCreateSession';
import { MUSIC_SAMPLE_DIRECTION_MAX } from '../../../../lib/musicDiscover';
export function MusicSimpleFields({ activeSeed, activeMix, activeTemplate, removeSample, removeTemplate, description, setDescription, title, setTitle, direction, updateDirection, entitlements, model, modelId, setModelId, durationSeconds, setDurationSeconds, variety, setVariety, styleInfluence, setStyleInfluence, excludeStyles, setExcludeStyles, tempoKey, setTempoKey, instrumental, setInstrumental, change, clearQuote, request, review, canQuote, hasSharedSlot, describeRestored, startFresh }) {
 const { t } = useI18n();
 const { pendingConfirmation, busy } = useMusicCreateSession();
 return <>
 <fieldset disabled={Boolean(pendingConfirmation)} className="min-w-0 space-y-3">
 {describeRestored ? <MusicDescribeRestoredNotice onStartFresh={startFresh} /> : null}
 <MusicSampleSeedCard seed={activeSeed} mix={activeMix} onRemove={removeSample} />
 <LicensedTemplateCard disabled={Boolean(busy)} template={activeTemplate} onRemove={removeTemplate} />
 <MusicPromptBox value={description} max={activeSeed ? MUSIC_SAMPLE_DIRECTION_MAX : 500} onChange={value => { setDescription(value); clearQuote(); }} />
 <MusicCreateControlsRow instrumental={instrumental} locked={model?.instrumental_only} onInstrumental={value => { setInstrumental(value); updateDirection({ ...direction, voice: value ? 'Instrumental' : '' }); clearQuote(); }}
 durationText={`${durationSeconds}s`} duration={model?.controls?.duration_seconds && <MusicDurationField id="music-duration" ariaLabel="Song duration" value={durationSeconds} onChange={change(value => setDurationSeconds(Number(value)))} bounds={model.controls.duration_seconds} blockSeconds={model.controls.duration_price_block_seconds} />}
 modelText={model?.name} models={entitlements?.models?.length > 1 && <MusicModelChoices models={entitlements.models} selected={model?.id || modelId} onSelect={id => { setModelId(id); clearQuote(); }} />}
 style={<><label className="block text-sm">{t('app.music.suno.title')}<input value={title} onChange={change(setTitle)} maxLength={80} className="mt-2 min-h-11 w-full rounded-xl border border-vx-border bg-vx-base px-3" /></label>
 <MusicAdvancedDirectionFields value={direction} onChange={updateDirection} voiceLocked={model?.instrumental_only} />
 {model?.controls?.variety ? <div className="space-y-4">
                  <label className="block font-bold">
                    <span className="flex items-center justify-between gap-3"><span>Variety</span><output htmlFor="music-variety" className="font-vx-mono text-xs text-vx-accent">{variety}%</output></span>
                    <input id="music-variety" aria-label="Variety" type="range" min="0" max="100" step="1" value={variety} onChange={change((value) => setVariety(Number(value)))} className="mt-3 w-full accent-vx-accent" />
                    <span className="mt-2 block font-normal leading-5 text-vx-fg-muted">Higher values ask {model.name} for more creative, diverse musical decisions. 50 keeps its verified provider default.</span>
                  </label>
                  <label className="block font-bold">
                    <span className="flex items-center justify-between gap-3"><span>Style influence</span><output htmlFor="music-style-influence" className="font-vx-mono text-xs text-vx-accent">{styleInfluence}%</output></span>
                    <input id="music-style-influence" aria-label="Style influence" type="range" min="0" max="100" step="1" value={styleInfluence} onChange={change((value) => setStyleInfluence(Number(value)))} className="mt-3 w-full accent-vx-accent" />
                    <span className="mt-2 block font-normal leading-5 text-vx-fg-muted">Higher values strengthen language-model guidance. Any value above 0 can make provider generation substantially slower; 0 keeps its verified default.</span>
                  </label>
                  <label className="block font-bold">
                    <span className="flex items-center justify-between gap-3"><span>Exclude styles or instruments</span><span className="font-vx-mono text-xs text-vx-fg-faint">{excludeStyles.length}/500</span></span>
                    <input value={excludeStyles} onChange={change(setExcludeStyles)} maxLength={500} placeholder="e.g. distorted guitar, orchestral strings" className="mt-2 min-h-12 w-full rounded-xl border border-vx-border-boost bg-vx-panel px-4 font-normal text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
                    <span className="mt-2 block font-normal leading-5 text-vx-fg-muted">Sent as {model.name}&apos;s negative music guidance; it is not a guaranteed content filter.</span>
                  </label>
                  {model.controls?.tempo_key_meter ? <MusicTempoKeyControls value={tempoKey} onChange={(next) => { setTempoKey(next); clearQuote(); }} /> : null}

 </div> : null}</>} />
 </fieldset>
 <MusicCreateAction request={request} ready={canQuote} review={review} context={{ title: title.trim() }} hasSharedSlot={hasSharedSlot} missing={model?.available === false ? t('app.music.suno.hint.plan_required') : !instrumental ? t('app.music.suno.vocalsUnavailable') : !request?.prompt?.trim() ? t('app.music.suno.brief') : ''} />
 </>;
}
