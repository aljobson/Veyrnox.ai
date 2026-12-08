'use client';
import { templateModelId } from '../../_lib/tokens';
import { fidelityTemplateId, templateBoundPrompt } from '../../../../lib/templateClientContract';
import { settingsInputs } from '../../_lib/generationSettings';
import { attachCapacity } from '../../../../lib/createAttach.mjs';
import { SEEDANCE_REFERENCE_MODEL_ID } from '../../_lib/seedanceReference';
import { sourceList, generationSlotKind, generationMimeTypes } from '../../../../lib/generationSourceSlots.mjs';
import { TemplateHandoffCard } from '../../_components/TemplateHandoffCard';
import { VoiceDescription } from '../../_components/VoiceDescription';
import { SourceFitNotice } from '../../_components/SourceFitNotice';
import { AddFilesDialog } from '../../_components/AddFilesDialog';
import { TemplatePicker } from '../../_components/TemplatePicker';
import { TemplatePhotoExample } from '../../_components/TemplatePhotoExample';
import { LibraryPicker } from '../../_components/LibraryPicker';
import { DrawOnImage } from '../../_components/DrawOnImage';
import Link from 'next/link';

export function CreateNotices({
    soundEligible, t, continueWithGeneratedSound, soundRequested, job, continuationError, oddlingTransfer, model,
    focusCreateControl, activeTemplate, keptTemplate, keptTemplateModel, media, setAddFilesOpen, prompt, promptDisplay,
    aspectOptions, aspect, templateDuration, templateImageRequired, templateImageSource, templateImageCount, modelId, fidelity,
    templateBlocked, duration, seed, negative, voice, audioDuration, cinemaOn, characterOn, photoContract, boundCount,
    setVoice, animationPortrait, portraitStatus, animationMismatch, missingModel, attachNotice, sourceFit, switchOffer,
    switchForFiles, addFilesOpen, photosUnavailable, models, attachFiles, templatesOpen, goal, applyTemplate, templatePicking,
    templatePickError, setTemplatePickError, setTemplatesOpen, sources, libraryFor, setLibraryFor, pickSource, drawing,
    applyDrawing, setDrawing
}) {
  return (<>          {soundEligible && (
            <section className="mt-3 rounded-2xl border border-vx-border bg-vx-panel p-4 sm:flex sm:items-center sm:justify-between sm:gap-5">
              <div><p className="font-vx-mono text-[9px] font-bold tracking-[0.14em] text-vx-accent">{t('app.create.soundPassEyebrow')}</p><p className="mt-1 text-sm font-extrabold text-vx-fg">{t('app.create.soundPassTitle')}</p><p className="mt-1 text-xs leading-5 text-vx-fg-muted">{t('app.create.soundPassHelp')}</p></div>
              <button type="button" onClick={continueWithGeneratedSound} className="mt-3 min-h-11 shrink-0 rounded-full bg-vx-accent px-5 py-2.5 text-sm font-extrabold text-vx-accent-ink sm:mt-0">{t('app.create.soundPassAction')}</button>
            </section>
          )}
          {soundRequested && job?.state === 'succeeded' && !soundEligible && <p className="mt-3 text-xs leading-5 text-vx-fg-muted">{t('app.create.soundPassDuration')}</p>}
          {continuationError && <p role="alert" className="mt-3 text-xs text-vx-danger">{continuationError}</p>}
          {oddlingTransfer && (
            <section role="status" data-assistant-target="create.oddling-handoff" className="mt-3 flex flex-col gap-3 rounded-xl border border-vx-border bg-vx-panel px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="font-vx-mono text-[9px] font-bold tracking-[0.14em] text-vx-accent">{t("app.create.oddlingLoaded")}</div>
                <div className="mt-1 text-sm font-extrabold text-vx-fg">{t('app.create.characterLinked',{name:oddlingTransfer.oddling_name || t('app.create.editedCharacter')})}</div>
                <p className="mt-1 text-xs text-vx-fg-muted">
                  {[oddlingTransfer.body_type, oddlingTransfer.wardrobe_style, oddlingTransfer.hair].filter(Boolean).join(' · ')}
                </p>
              </div>
              {model?.kind === 'image' && <button type="button" onClick={() => focusCreateControl('character')} className="vx-press min-h-11 shrink-0 rounded-full border border-vx-border px-3 py-2 text-xs font-extrabold text-vx-accent hover:bg-vx-accent/10">
                {t("app.create.reviewCharacter")}</button>}
            </section>
          )}
          {(activeTemplate || keptTemplate) && <TemplateHandoffCard
            preset={activeTemplate || keptTemplate}
            otherModelName={keptTemplate ? (keptTemplateModel?.name || keptTemplate.model) : ''}
            canChooseSource={Boolean(activeTemplate?.needs && Object.keys(media).length)}
            onChooseSource={() => setAddFilesOpen(true)}
            settings={{
              prompt,
              ...(promptDisplay.unedited ? { promptHidden: true } : {}),
              model: model?.name,
              aspect: aspectOptions.length ? aspect : null,
              duration: templateDuration,
              sourceRequired: templateImageRequired,
              sourceLabel: templateImageSource?.file?.name || templateImageSource?.label || (templateImageCount > 0 ? t('app.create.sources.image.label') : ''),
            }}
            onEdit={focusCreateControl}
          />}
          {(activeTemplate || keptTemplate) && modelId !== templateModelId((activeTemplate || keptTemplate)) && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('presets.fidelity.modelSwitch')}</p>}
          {!fidelity && (activeTemplate || keptTemplate)?.kind !== 'image' && (activeTemplate || keptTemplate) && !templateBlocked && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('presets.fidelity.previewNotice')}</p>}
          {fidelity && !templateBlocked && ((fidelity.class === 'bound' && fidelity.slotCount > 1) || !fidelityTemplateId(fidelity, templateBoundPrompt(fidelity, prompt, modelId, fidelity?.slotCount || 1), modelId, { aspect_ratio: aspectOptions.length ? aspect : undefined, duration_seconds: model?.kind === 'video' ? Number(duration.replace('s', '')) : undefined, ...settingsInputs(model, { seed, negative, voice, duration: audioDuration }) }) || cinemaOn || characterOn) && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('presets.fidelity.previewNotice')}</p>}
          {photoContract && !boundCount && <p className="mt-3 text-sm text-vx-fg-muted">{t(photoContract.photoGuidance)}</p>}
          {/* An image template's photo is its input, not a scene override (QA 2026-12-06: it read "the whole video"). */}
          {activeTemplate && activeTemplate.kind !== 'image' && templateImageCount > 0 && (
            <p role="status" data-testid="template-reference-overrides" className="mt-3 rounded-xl border border-vx-border bg-vx-panel p-3 text-xs text-vx-fg-body">
              {t(templateImageRequired ? 'app.create.templateReferenceRequired' : 'app.create.templateReferenceOverrides')}</p>
          )}
          {model?.takesVoice && <VoiceDescription value={voice} onChange={setVoice} />}

          {animationPortrait && <div role="status" className="mt-4 rounded-xl border border-vx-border bg-vx-panel p-4 text-sm text-vx-fg-body">{portraitStatus}{animationMismatch && <p className="mt-2 text-vx-danger">{t("app.create.animationModel")}</p>}</div>}
          {missingModel && modelId === missingModel.fallbackId && <p role="status" data-testid="create-model-not-found" className="mt-2 text-xs text-vx-fg-muted">{t('app.create.modelNotFound', { id: missingModel.id, name: missingModel.name })}</p>}
          {attachNotice && <p role="status" className="mt-2 text-xs text-vx-fg-muted">{attachNotice}</p>}
          <SourceFitNotice fit={sourceFit} />
          {switchOffer && <button type="button" onClick={switchForFiles} className="mt-2 rounded-full border border-vx-border px-3 py-1.5 text-xs text-vx-fg hover:border-vx-accent">{t('app.create.attach.switchTo', { name: switchOffer.model.name })}</button>}
          {addFilesOpen && !photosUnavailable && <AddFilesDialog capacity={attachCapacity(model, models)} onAdd={attachFiles} onClose={() => setAddFilesOpen(false)} />}
          {templatesOpen && <TemplatePicker models={models} goal={goal} selectedKind={model?.kind} onPick={applyTemplate} busy={templatePicking} error={templatePickError} onClose={() => { setTemplatePickError(''); setTemplatesOpen(false); }} />}
          {['swap-recast', 'swap-quick'].includes(modelId) && <p role="note" data-testid="swap-consent-notice" data-assistant-target="create.consent" className="mt-2 text-xs text-vx-fg-muted">{t('app.create.swapConsentNotice')}</p>}
          {modelId === SEEDANCE_REFERENCE_MODEL_ID && <p role="note" data-testid="reference-likeness-notice" className="mt-2 text-xs text-vx-fg-muted">{t('app.create.referenceLikenessNotice')}</p>}
          {(activeTemplate || keptTemplate)?.kind === 'image' && templateImageRequired && !boundCount && <div className="mt-3"><TemplatePhotoExample kind="scene" /></div>}
          {Object.values(sources).flatMap(sourceList).some(source => source.file) && <p className="mt-2 text-xs text-vx-fg-muted">{t("app.create.reattach")}</p>}
          {libraryFor && (
            <LibraryPicker kind={generationSlotKind(libraryFor)} mimeTypes={generationMimeTypes(generationSlotKind(libraryFor))}
              onClose={() => setLibraryFor(null)}
              onPick={(item) => { pickSource(libraryFor, null, item); setLibraryFor(null); }} />
          )}


          {drawing && sourceList(sources.image)[0]?.file && (
            <DrawOnImage file={sourceList(sources.image)[0].file} onDone={applyDrawing} onCancel={() => setDrawing(false)} />
          )}
          {oddlingTransfer && (
            <section data-testid="oddling-generation-pipeline" className="rounded-2xl border border-vx-border bg-vx-panel p-5">
              <span className="font-vx-mono text-[10px] font-bold tracking-[0.14em] text-vx-accent">{t('app.create.oddlingPipeline')}</span>
              <h2 className="mt-2 text-lg font-extrabold text-vx-fg">{model?.name || t('app.create.checkingPrices')}</h2>
              <p className="mt-2 text-xs leading-5 text-vx-fg-muted">{t(model?.kind === 'video' ? 'app.create.oddlingMotionPipelineHelp' : model?.media?.image?.required ? 'app.create.oddlingReferencePipelineHelp' : 'app.create.oddlingPortraitPipelineHelp')}</p>
              <Link href="/app/oddlings" className="mt-4 inline-flex min-h-10 items-center rounded-full border border-vx-border px-4 py-2 text-xs font-extrabold text-vx-accent hover:bg-vx-accent/10">{t('app.create.changeOddling')}</Link>
            </section>
          )}</>);
}
