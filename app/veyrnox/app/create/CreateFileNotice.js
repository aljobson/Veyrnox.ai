'use client';
import { useRef } from 'react';
import { SourceFitNotice } from '../../_components/SourceFitNotice';
import { isTextOnlyModel } from '../../_lib/createSwitchPrice';
import { SourcePreview } from '../../_components/SourcePreview';

const LABELS = { image: 'app.create.sources.image.label', video: 'app.create.sources.video.label', audio: 'app.create.sources.audio.label' };
const BUTTON = 'inline-flex min-h-12 items-center justify-center rounded-full border border-vx-border px-4 text-center text-sm font-semibold text-vx-fg hover:border-vx-accent disabled:opacity-50';

// What happened to the attached files, above Create: the ones the open model cannot use, shown as they are, with the two
// ways on. The model changes only when the person taps Switch. `data-files-unused` lets the Create bar scroll with the page
// instead of covering these buttons.
export function CreateFileNotice({ t, model, leftOut, boundCount, switchOffer, switchForFiles, pickSource, attachNotice, sourceFit, sending, attachConverting, sourcesConverting, creditLabel, switchOfferCost }) {
  const region = useRef(null);
  const hold = sending || attachConverting || sourcesConverting;
  // The tapped button goes away with its file, so focus moves here instead of to the top of the page.
  const then = action => () => { action(); region.current?.focus(); };
  const one = leftOut.length === 1;
  // A model with no file slots at all did not refuse this file: it works from words alone. One sentence says what to do.
  const textOnly = leftOut.length > 0 && isTextOnlyModel(model);
  const thing = one && leftOut[0].kind === 'image' ? 'Photo' : 'Upload';
  const message = textOnly ? `${t('app.create.attach.textOnly', { current: model.name })} ${switchOffer
    ? t(`app.create.attach.keep${thing}`, { name: switchOffer.model.name }) : t(`app.create.attach.remove${thing}`)}`
    : !leftOut.length ? '' : one && switchOffer ? t('app.create.attach.cantUse', { current: model.name, name: switchOffer.model.name })
    : t(one ? 'app.create.attach.cantUseFile' : 'app.create.attach.cantUseFiles', { current: model.name });
  // The upload rows already list one file too many for a slot; numbered template photos have no row for it.
  const shown = leftOut.filter(item => !item.over || boundCount);
  return <div ref={region} tabIndex={-1} data-files-unused={message ? '' : undefined} data-testid="create-file-notice" className="outline-none">
    {attachNotice && <p role="status" className="text-sm text-vx-fg-body">{attachNotice}</p>}
    <SourceFitNotice fit={sourceFit} />
    <div className={leftOut.length ? 'space-y-3 rounded-xl border border-vx-danger bg-vx-panel p-3' : undefined}>
      <p role="status" data-testid="create-files-left-out" className={message ? 'text-sm font-semibold text-vx-fg' : 'sr-only'}>{message}</p>
      {shown.map(({ slot, index, kind, source }) => {
        const name = source.file?.name || source.label || t(LABELS[kind]);
        return <div key={`${slot}-${index}`} className="flex flex-wrap items-center gap-3">
          {source.previewUrl && <div className={kind === 'image' ? 'shrink-0' : 'basis-full'}><SourcePreview kind={kind} url={source.previewUrl} label={name} /></div>}
          <span className="min-w-0 flex-1 truncate text-xs text-vx-fg-body">{name}</span>
          <button type="button" disabled={hold} onClick={then(() => pickSource(slot, null, null, index))} aria-label={`${t('app.publish.smartlink.remove')}: ${name}`} className={BUTTON}>{t('app.publish.smartlink.remove')}</button>
        </div>;
      })}
      {switchOffer && <button type="button" disabled={hold} onClick={then(switchForFiles)} className={BUTTON}>{`${t('app.create.attach.switchTo', { name: switchOffer.model.name })} · ${switchOfferCost === 0 ? t('publish.plan.colFree') : creditLabel(switchOfferCost)}`}</button>}
    </div>
  </div>;
}
