'use client';
import { clipCredits } from '../../_lib/tokens';
import { ChipSelect } from '../../_components/ChipSelect';
import { ResolutionVariantChoice } from '../../_components/ResolutionVariantChoice';
import { FrameChoice } from '../../_components/FrameChoice';
import { CharacterPanel } from '../../_components/CharacterPanel';
import { GenerationSettings } from '../../_components/GenerationSettings';
import { CameraPanel } from '../../_components/CameraPanel';
import Link from 'next/link';

export function CreateMorePanel({
    tierOptions, t, audioEnabled, toggleVideoSound, promptSwitches, togglePrompt, activeTier, setResolution, model, duration, models, chooseModel, frame, setFrame, sourceDurationMax,
    fixedDurationLabel, audioDurationControl, audioDuration, invalidAudioDuration, setAudioDuration, number, oddlingTransfer,
    characterOn, setCharacterOn, character, setCharacter, isShort, seed, setSeed, negative, setNegative, loop, setLoop,
    takesCamera, cinemaOn, setCinemaOn, cinema, setCinema
}) {
  const tierLabel = id => tierOptions.find(tier => tier.id === id)?.label || (id === '4k' ? '4K' : id);
  return (<>
              {promptSwitches?.map(({ key, name, on, disabled }) => (
                <button key={key} type="button" role="switch" aria-checked={on} disabled={disabled}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full border border-vx-border px-3 py-2 text-xs aria-checked:text-vx-accent disabled:opacity-70"
                  onClick={() => togglePrompt({ key, on })}>
                  <span aria-hidden="true" className={`h-2 w-2 rounded-full ${on ? 'bg-vx-accent' : 'bg-vx-fg-faint'}`} />
                  {t('app.chat.media.' + name)}
                </button>
              ))}
              {typeof audioEnabled === 'boolean' && <button type="button" role="switch" aria-checked={audioEnabled}
                className="inline-flex items-center gap-2 rounded-full border border-vx-border px-3 py-2 text-xs aria-checked:text-vx-accent"
                onClick={toggleVideoSound}>
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${audioEnabled ? 'bg-vx-accent' : 'bg-vx-fg-faint'}`} />
                {t('app.chat.media.generateAudio')}
              </button>}
              {tierOptions.length > 1 && (
                <ChipSelect assistantTarget="create.resolution" aria-label={t('app.create.resolutionHeading')} options={tierOptions.map((o) => o.id)} value={activeTier?.id} onChange={setResolution} placement="down" icon="frameCorners"
                  formatValue={tierLabel}
                  formatOption={(id) => { const m = tierOptions.find((o) => o.id === id).multiplier; const c = Math.max(model.credits, Math.ceil(model.credits * m - 1e-9)); return `${tierLabel(id)} · ${model.kind === 'video' ? clipCredits(c, Number(duration.replace('s', '')), model.id) : c}`; }} />
              )}
              {model?.kind === 'video' && <ResolutionVariantChoice model={model} models={models} seconds={Number(duration.replace('s', ''))} onChoose={chooseModel} ariaLabel={t('app.create.resolutionHeading')} />}
              <FrameChoice modelId={model?.id} value={frame} onChange={setFrame} />
          {(model?.kind === 'video' || model?.kind === 'audio') && fixedDurationLabel && (
            <div data-assistant-target="create.duration" tabIndex={-1} className="scroll-mt-24 rounded-2xl border border-vx-border bg-vx-panel p-5">
              <div className="text-xs font-semibold text-vx-fg-muted">{t("app.create.fixedOutput")}</div>
              <div className="mt-3 font-vx-mono text-lg font-bold text-vx-fg">{fixedDurationLabel}</div>
              <p className="mt-1 text-xs text-vx-fg-muted">{t("app.create.fixedOutputHelp")}</p>
            </div>
          )}
          {model?.kind === 'audio' && audioDurationControl && (
            <div data-assistant-target="create.duration" className="scroll-mt-24 rounded-2xl border border-vx-border bg-vx-panel p-5">
              <label htmlFor="audio-duration" className="text-xs font-semibold text-vx-fg-muted">{t("app.create.durationHeading")}</label>
              <div className="mt-3 flex items-center gap-3">
                <input id="audio-duration" aria-label={t("app.create.audioDuration")} type="number" inputMode="numeric" step="1"
                  min={audioDurationControl.min} max={audioDurationControl.max} value={audioDuration}
                  aria-invalid={invalidAudioDuration} onChange={(event) => setAudioDuration(event.target.value)}
                  className="w-28 rounded-lg border border-vx-field bg-vx-base px-3 py-2 font-vx-mono text-sm text-vx-fg" />
                <span className="text-sm text-vx-fg-muted">{t("app.create.seconds")}</span>
              </div>
              <p className={`mt-2 text-xs ${invalidAudioDuration ? 'text-vx-danger' : 'text-vx-fg-muted'}`}>
                {invalidAudioDuration
                  ? t('app.create.durationInvalid',{min:number(audioDurationControl.min),max:number(audioDurationControl.max)})
                  : t('app.create.durationRange',{min:number(audioDurationControl.min),max:number(audioDurationControl.max),default:number(audioDurationControl.defaultValue)})}
              </p>
            </div>
          )}
          {model?.kind === 'image' && !oddlingTransfer && (
            <div className="scroll-mt-24" data-assistant-target="create.character"><CharacterPanel enabled={characterOn} onToggle={setCharacterOn} picks={character} onChange={setCharacter} /></div>
          )}

          {!isShort && (
            <div className="scroll-mt-24" data-assistant-target="create.settings"><GenerationSettings model={model} seed={seed} onSeed={setSeed} negative={negative} onNegative={setNegative} loop={loop} onLoop={setLoop} /></div>
          )}

          {takesCamera && (
            <div className="scroll-mt-24" data-assistant-target="create.camera"><CameraPanel enabled={cinemaOn} onToggle={setCinemaOn} settings={cinema} onChange={setCinema} /></div>
          )}          {!isShort && (
            <p className="mt-2 text-xs text-vx-fg-muted">
              {t("app.create.feedbackIntro")}{' '}
              <Link href="/app/chat?skill=prompt-writer" className="text-vx-accent underline underline-offset-2">{t("app.create.promptWriter")}</Link>,{' '}
              <Link href="/app/chat?skill=fix-my-prompt" className="text-vx-accent underline underline-offset-2">{t("app.create.fixPrompt")}</Link>,{' '}
              {t("app.create.orBrowse")}{' '}
              <Link href="/app/chat" className="text-vx-accent underline underline-offset-2">{t("app.create.allSkills")}</Link>.
            </p>
          )}
</>);
}
