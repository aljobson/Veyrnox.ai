'use client';
import { appendSpoken, EnhanceButton, DictateButton } from '../../_components/PromptTools';
import { sourceList } from '../../../../lib/generationSourceSlots.mjs';
import { Icon } from '../../_components/Icon';

export function CreatePromptFooter({
    activeTemplate, media, t, photosUnavailable, attachConverting, sourcesConverting, setAddFilesOpen, promptDisplay, hydrated,
    prompt, setPrompt, setTemplatesOpen, draftRecovery, sources
}) {
  const savedLabel = Object.values(sources).flatMap(sourceList).some(source => source.file) ? t("app.create.settingsSaved") : t("app.create.savedInTab");
  return (<>
  {!(activeTemplate && Object.keys(media).length === 0) && <button type="button" data-testid="create-add-files" aria-label={t('app.create.addFiles.button')} title={t('app.create.addFiles.button')} disabled={photosUnavailable || attachConverting || sourcesConverting} onClick={() => setAddFilesOpen(true)} className="grid size-11 shrink-0 place-items-center rounded-xl text-vx-fg-muted hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-50"><Icon name="paperclip" size={20} /></button>}
  {!promptDisplay.hidden && <EnhanceButton disabled={!hydrated} text={prompt} />}
  {!promptDisplay.hidden && <DictateButton disabled={!hydrated} onText={(spoken) => setPrompt((current) => appendSpoken(current, spoken))} />}
  <button type="button" data-testid="create-open-templates" aria-label={t('label.Templates')} title={t('label.Templates')} disabled={attachConverting || sourcesConverting} onClick={() => setTemplatesOpen(true)} className="grid size-11 shrink-0 place-items-center rounded-xl text-vx-fg-muted hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-50"><Icon name="layout" size={20} /></button>
  {draftRecovery.saved && <span role="status" title={savedLabel} className="ms-1 inline-flex shrink-0 items-center text-vx-fg-muted"><Icon name="check" size={14} /><span className="sr-only">{savedLabel}</span></span>}</>);
}
