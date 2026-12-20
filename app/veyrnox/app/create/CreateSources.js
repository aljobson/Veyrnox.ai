'use client';
import { templatePhotoExampleKind } from '../../../../lib/templatePhotoGuidance.mjs';
import { sourceList, moveSlotSource } from '../../../../lib/generationSourceSlots.mjs';
import { takesFrame } from '../../../../lib/aspectFrame.mjs';
import { TemplatePhotoSlots } from '../../_components/TemplatePhotoSlots';
import { SourcePickers } from '../../_components/SourcePickers';
import { SourceDurationCard } from '../../_components/SourceDurationCard';

export function CreateSources({
    media, photosUnavailable, boundCount, sourceTemplateId, modelId, accountEpoch, sources, sending,
    attachConverting, setTemplateSlotsBusy, setSources, setConsent, frame, prompt, pickSource, setSourcesConverting,
    sourceEpoch, sourceRefused, model, setDrawing, setLibraryFor, sourceDurationMax, activeTemplate
}) {
  return (<>          <div className="scroll-mt-24" data-assistant-target={Object.keys(media).length ? 'create.upload' : undefined}>
            {photosUnavailable ? null : boundCount ? <TemplatePhotoSlots key={`${sourceTemplateId}|${modelId}|${accountEpoch}`} count={boundCount} exampleKind={templatePhotoExampleKind(activeTemplate)} files={sourceList(sources.image).map(source => source.file || (source.assetId || source.sourceKey ? { name: source.label } : null))} previews={sourceList(sources.image).map(source => source.previewUrl)} locked={sending || attachConverting} onBusy={(index, busy) => setTemplateSlotsBusy(previous => ({ ...previous, [index]: busy }))} onChange={(index, file) => {
              setSources(previous => ({ ...previous, image: [...Array.from({ length: boundCount }, (_, i) => {
                const old = sourceList(previous.image)[i];
                if (i !== index) return old || {};
                if (old?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(old.previewUrl);
                return file ? { file, previewUrl: URL.createObjectURL(file) } : {};
              }), ...sourceList(previous.image).slice(boundCount)] })); setConsent(true);
            }} /> : <SourcePickers frame={takesFrame(modelId) ? frame : ''} tokens={/@(Image|Video|Audio)\d/i.test(prompt)} media={media} sources={sources} onPick={pickSource} onConvertingChange={setSourcesConverting} resetKey={`${modelId}|${accountEpoch}`} epochRef={sourceEpoch} locked={attachConverting} refused={sourceRefused} onReorder={(slot, from, to) => { setConsent(true); setSources(prev => moveSlotSource(prev, slot, from, to)); }}
              onDraw={model?.kind === 'image' ? () => setDrawing(true) : null} onLibrary={setLibraryFor} />}
          </div>
          {/* The source limit sits beside the uploads it governs, not behind More. */}
          {(model?.kind === 'video' || model?.kind === 'audio') && sourceDurationMax && <SourceDurationCard model={model} />}
</>);
}
