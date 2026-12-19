'use client';
import { useI18n } from '../../../components/I18nProvider';
import { Icon } from './Icon';
import { SourcePreview } from './SourcePreview';
import { tOr, pluralKey } from '../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { useEffect, useRef, useState } from 'react';
import { generationSlotKind, sourceList, publicSlotMax, hasGenerationSource } from '../../../lib/generationSourceSlots.mjs';
import { pickerAccept } from '../../../lib/uploadInputTypes.mjs';
import { prepareUpload, needsConversion, UploadConvertError } from '../_lib/uploadConvert.mjs';
import { checkPickedFile } from '../../../lib/pickedFileCheck.mjs';

// One upload field per media slot the model declares in the catalog
// (capabilities.media): a start image, a video to lip-sync, the speech.
// Types match /api/v1/uploads (lib/uploadSource.js); caps come from the slot.
const SLOTS = {
  image: { labelKey: 'app.create.sources.image.label', hint: 'app.create.sources.image.hint', add: 'app.create.sources.image.add' },
  endImage: { labelKey: 'app.create.sources.endImage.label', hint: 'app.create.sources.image.hint', add: 'app.create.sources.endImage.add' },
  video: { labelKey: 'app.create.sources.video.label', hint: 'app.create.sources.video.hint', add: 'app.create.sources.video.add' },
  audio: { labelKey: 'app.create.sources.audio.label', hint: 'app.create.sources.audio.hint', add: 'app.create.sources.audio.add' },
};

const pill = 'inline-flex min-h-12 min-w-12 items-center justify-center text-xs font-semibold rounded-full px-3.5 py-1.5 border border-vx-border text-vx-fg-muted hover:text-vx-fg shrink-0 disabled:opacity-50 has-disabled:opacity-50';
// A file input is out of sight, so the label around it shows the keyboard focus.
const pickPill = `${pill} cursor-pointer has-focus-visible:outline-solid has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-vx-accent`;

/**
 * @param {object} props
 * @param {Record<string,{required:boolean,minSeconds?:number,maxSeconds?:number,minSide?:number,maxSide?:number,maxPixels?:number}>} props.media
 * @param {Record<string,{file:File, previewUrl:string}>} props.sources
 * @param {(slot:string, file:File|null) => void} props.onPick
 * @param {(() => void)|null} props.onDraw  shown for the image slot when set
 * @param {((slot:string) => void)|null} props.onLibrary  "From library" for each known media slot
 * @param {(busy:boolean) => void} [props.onConvertingChange]  true while any slot is converting; the caller must not generate then
 * @param {string} [props.resetKey]  changes when the model or account changes: every conversion still running is dropped
 * @param {{current:number}} [props.epochRef]  the caller bumps it at the moment the model or account changes; a conversion started under an older value never lands
 * @param {boolean} [props.tokens]  name each file @Image1, @Video1 ... beside it, in order, when the prompt refers to files that way
 * @param {string} [props.frame]  a "w:h" ratio the start image is cropped to before upload: the single-image thumbnails show that crop
 * @param {boolean} [props.refused]  the server did not accept these files: none of them is called ready until the files or the model change
 * @param {boolean} [props.locked]  another conversion (the paperclip) is running: every source control waits
 */
// How a prompt names an attached file: @Image1, @Video1, @Audio1 (a model-facing token, not UI copy).
const promptToken = (kind, n) => ['@', { image: 'Image', video: 'Video' }[kind] || 'Audio', n].join('');
function fileSize(bytes, t) {
  if (!Number.isFinite(bytes) || bytes < 1) return '';
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} ${t('app.create.sources.megabytes')}`
    : `${Math.ceil(bytes / 1024)} ${t('app.create.sources.kilobytes')}`;
}

export function SourcePickers({ media, sources, onPick, onDraw, onLibrary, onReorder, onConvertingChange, resetKey = '', epochRef, locked = false, refused = false, tokens: showTokens = false, frame = '' }) {
  const { t, locale } = useI18n();
  // HEIC, AVIF, GIF, MOV and WebM are converted here before they reach onPick.
  // Each pick or removal bumps the slot's token, so a conversion that finishes
  // after the user picked again, removed the file or the slot went away is dropped.
  const [converting, setConverting] = useState({});
  const [convertError, setConvertError] = useState({});
  const tokens = useRef({});
  const latestMedia = useRef(media);
  useEffect(() => { latestMedia.current = media; });
  const busy = Object.values(converting).some(Boolean);
  // While any file converts, nothing else may change the sources: a slow conversion would otherwise overwrite the newer choice.
  const hold = busy || locked;
  useEffect(() => { onConvertingChange?.(busy); }, [busy, onConvertingChange]);
  useEffect(() => () => { onConvertingChange?.(false); }, [onConvertingChange]);
  const nextToken = slot => (tokens.current[slot] = (tokens.current[slot] || 0) + 1);
  // A new model, a new account or leaving the page drops every conversion in flight.
  const mediaKey = Object.keys(media || {}).sort().join(',');
  useEffect(() => {
    const live = tokens.current;
    for (const slot of Object.keys(live)) live[slot] += 1;
    setConverting({});
    setConvertError({});
    return () => { for (const slot of Object.keys(live)) live[slot] += 1; };
  }, [resetKey, mediaKey]);
  async function pickFile(slot, file, index) {
    const token = nextToken(slot);
    const epoch = epochRef?.current;
    setConvertError(previous => ({ ...previous, [slot]: '' }));
    const checked = await checkPickedFile(file);
    if (tokens.current[slot] !== token) return;
    if (!checked.ok) { setConvertError(previous => ({ ...previous, [slot]: t(`app.create.attach.${checked.code}`) })); return; }
    if (needsConversion(file)) setConverting(previous => ({ ...previous, [slot]: true }));
    try {
      const ready = await prepareUpload(file);
      if (tokens.current[slot] !== token || epochRef?.current !== epoch || !latestMedia.current?.[slot]) return;
      if (index === undefined) onPick(slot, ready); else onPick(slot, ready, null, index);
    } catch (error) {
      if (tokens.current[slot] !== token) return;
      const code = error instanceof UploadConvertError ? error.code : 'image_unreadable';
      setConvertError(previous => ({ ...previous, [slot]: t(`app.create.convert.${code}`) }));
    } finally {
      if (tokens.current[slot] === token) setConverting(previous => ({ ...previous, [slot]: false }));
    }
  }
  // A removal also cancels a conversion still running for that slot.
  function removeFile(slot, index) {
    nextToken(slot);
    setConverting(previous => ({ ...previous, [slot]: false }));
    if (index === undefined) onPick(slot, null); else onPick(slot, null, null, index);
  }
  const status = slot => converting[slot]
    ? <p role="status" className="basis-full text-xs text-vx-fg-muted">{t('app.create.convert.working')}</p>
    : convertError[slot] ? <p role="alert" className="basis-full text-xs text-vx-danger">{convertError[slot]}</p> : null;
  // The refusal does not name a file, so only a file that is there alone is called not accepted.
  const onlyFile = Object.keys(media).flatMap(slot => sourceList(sources[slot])).filter(hasGenerationSource).length === 1;
  const ready = picked => refused
    ? onlyFile ? <><Icon name="warning" size={10} className="inline-block text-vx-danger" /> {t('app.create.sources.refused')}</> : null
    : <><Icon name="dot" size={10} className="inline-block text-vx-accent" />{' '}{picked.file ? `${t('app.create.sources.localReady')}${fileSize(picked.file.size, t) ? ` · ${fileSize(picked.file.size, t)}` : ''}` : t('app.create.sources.libraryReady')}</>;
  const number = value => locale === 'en' ? String(value) : new Intl.NumberFormat(localeTag(locale)).format(value);
  return Object.entries(media).filter(([slot]) => SLOTS[slot]).map(([slot, spec]) => {
    // Repeated buttons are named by their action and the file's own row, so each one says which file it acts on.
    const rowBase = `source-row-${slot}`, rowId = index => `${rowBase}-${index + 1}`;
    const ui = SLOTS[slot], kind = generationSlotKind(slot), max = publicSlotMax(spec);
    // Display compact rows but keep edits pointed at the original source positions.
    const entries = sourceList(sources[slot]).map((source, index) => ({ source, index })).filter(({ source }) => hasGenerationSource(source));
    const files = entries.map(({ source }) => source);
    const mp4Only = kind === 'video' && spec.minSeconds != null;
    const hint = t(mp4Only ? 'app.create.sources.video.mp4Hint' : ui.hint);
    const accept = mp4Only ? 'video/mp4' : pickerAccept(kind);
    const helpId = `source-${slot}-transfer-help`;
    const limits = [
      spec.minSeconds ? (spec.maxSeconds ? t('app.create.sources.secondsRange', { min: number(spec.minSeconds), max: number(spec.maxSeconds) }) : t('app.create.sources.minSeconds', { min: number(spec.minSeconds) }))
        : spec.maxSeconds && t('app.create.sources.seconds', { count: number(spec.maxSeconds) }),
      spec.minSide && spec.maxSide ? t('app.create.sources.sideRange', { min: number(spec.minSide), max: number(spec.maxSide) })
        : spec.minSide ? t('app.create.sources.minSide', { min: number(spec.minSide) }) : spec.maxSide && t('app.create.sources.maxSide', { max: number(spec.maxSide) }),
      spec.maxPixels && t('app.create.sources.pixels', { count: number(spec.maxPixels / 1e6) }),
    ].filter(Boolean);
    if (max === 1 && files.length <= 1 && !files[0]?.needsUpload) {
      const picked = files[0];
    return (
      <div key={slot} className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-vx-border bg-vx-panel p-3">
        {picked && kind === 'image' && picked.previewUrl ? (
          <img src={picked.previewUrl} alt={slot === 'endImage' ? t("app.create.sources.endAlt") : t("app.create.sources.startAlt")} className="w-16 h-16 rounded-sm object-cover bg-black shrink-0" style={frame ? { width: 'auto', aspectRatio: frame.replace(':', ' / ') } : undefined} />
        ) : picked?.previewUrl ? (
          <div className="basis-full"><SourcePreview kind={kind} url={picked.previewUrl} label={picked.file?.name || picked.label || t(ui.labelKey)} /></div>
        ) : picked ? null : (
          <div className="w-16 h-16 rounded-sm border border-vx-border shrink-0" aria-hidden="true" />
        )}
        {/* On a phone the text keeps the rest of the picture's line and the buttons wrap below it. */}
        <div className="min-w-0 grow basis-[calc(100%-5rem)] sm:basis-40">
          <div className="text-xs font-semibold text-vx-fg-muted">
            {(spec.label ? tOr(t, `label.${spec.label}`, spec.label) : t(ui.labelKey))}{spec.required ? t("app.create.sources.required") : t("app.create.sources.optional")}
            {showTokens && picked && slot !== 'endImage' && <span className="ms-2 text-vx-fg-body">{promptToken(kind, 1)}</span>}
          </div>
          <div className={`text-xs text-vx-fg-body mt-1 ${picked ? 'truncate' : ''}`}>
            {picked ? (picked.file ? picked.file.name : picked.sourceKey ? picked.label : t('app.create.sources.libraryName', {name: tOr(t, `app.helpers.message.${picked.labelCode}`, picked.label)})) : [hint, ...limits].join(', ')}
          </div>
          {picked ? <p id={helpId} className="mt-1 break-words text-xs font-semibold text-vx-fg-body">
            {ready(picked)}
          </p> : null}
          {picked && (spec.minSeconds || spec.minSide || spec.maxSide) ? <p className="text-xs text-vx-fg-muted mt-1">{(mp4Only ? [hint, ...limits] : limits).join(', ')}</p> : null}
        </div>
        {/* A Library image is a presigned R2 URL: the canvas cannot read it back. */}
        {picked?.file && slot === 'image' && entries[0].index === 0 && onDraw && (
          <button onClick={onDraw} disabled={hold} className={pill}>{t("app.create.sources.draw")}</button>
        )}
        {onLibrary && (
          <button data-assistant-control="create.upload" type="button" onClick={() => onLibrary(slot)} disabled={hold} className={pill}>{t("app.create.sources.library")}</button>
        )}
        <label className={pickPill}>
          <Icon name="paperclip" size={16} className="me-1.5 inline align-[-2px]" />{picked ? t("app.oddlings.replace") : t(ui.add)}
          <input data-testid={`source-upload-${slot}`} type="file" accept={accept} disabled={hold} className="sr-only" aria-describedby={helpId}
            onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) pickFile(slot, f); }} />
        </label>
        {picked && (
          <button onClick={() => removeFile(slot)} aria-label={tOr(t, `app.create.sources.${slot}.remove`, t('app.publish.smartlink.remove'))}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full font-vx-mono text-[11px] text-vx-fg-muted hover:text-vx-fg"><Icon name="close" size={14} /></button>
        )}
        {status(slot)}
      </div>
    );
    }
    return <div key={slot} className="mt-3 space-y-3 rounded-lg border border-vx-border bg-vx-panel p-3">
      <div className="font-vx-mono text-[10px] text-vx-fg-muted">{spec.label ? tOr(t, `label.${spec.label}`, spec.label) : t(ui.labelKey)}{spec.required ? t('app.create.sources.required') : t('app.create.sources.optional')}</div>
      {max > 1 && <p className="text-xs text-vx-fg-muted">{t(pluralKey(t, locale, 'app.create.sources.maxFiles', max), { count: number(max) })} · {files.length}/{number(max)} · {[hint, ...limits].join(', ')}</p>}
      {max === 1 && (spec.minSeconds || spec.minSide || spec.maxSide) ? <p className="text-xs text-vx-fg-muted">{(mp4Only ? [hint, ...limits] : limits).join(', ')}</p> : null}
      {files.length > max && <p role="alert">{t(pluralKey(t, locale, 'app.create.sources.overLimit', max), { count: number(max) })}</p>}
      {files.map((picked, index) => <div key={index} className="flex flex-wrap items-center gap-3">
        {kind === 'image' && picked.previewUrl && <img src={picked.previewUrl} alt={t(slot === 'endImage' ? 'app.create.sources.endAlt' : 'app.create.sources.startAlt')} className="w-16 h-16 rounded-sm object-cover" />}
        {kind !== 'image' && picked.previewUrl && <div className="basis-full"><SourcePreview kind={kind} url={picked.previewUrl} label={picked.file?.name || picked.label || t(ui.labelKey)} /></div>}
        {showTokens && <span className="font-vx-mono text-[10px] text-vx-fg-muted shrink-0">{promptToken(kind, index + 1)}</span>}
        <span id={rowId(index)} className="min-w-0 flex-1 truncate text-xs">{picked.file?.name || picked.label || <>{t('app.create.sources.image.label')}<span className="sr-only"> {number(index + 1)}</span></>}</span>
        {!picked.needsUpload && <span className="basis-full break-words text-xs font-semibold text-vx-fg-body">{ready(picked)}</span>}
        {picked.needsUpload && <label className={`${pickPill} max-w-full`}><Icon name="paperclip" size={16} className="me-1.5 shrink-0" /><span className="min-w-0">{t('app.create.reattach')}</span><input type="file" className="sr-only" accept={accept} disabled={hold} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) pickFile(slot, file, entries[index].index); }} /></label>}
        {picked.file && slot === 'image' && entries[index].index === 0 && onDraw && <button type="button" onClick={onDraw} disabled={hold} className={pill}>{t('app.create.sources.draw')}</button>}
        {onReorder && index > 0 && <button type="button" className={pill} disabled={hold} onClick={() => onReorder(slot, entries[index].index, entries[index - 1].index)} id={`${rowId(index)}-earlier`} aria-labelledby={`${rowId(index)}-earlier ${rowId(index)}`} aria-label={t('app.create.sources.moveEarlier')}><Icon name="arrowUp" size={14} /></button>}
        {onReorder && index < files.length - 1 && <button type="button" className={pill} disabled={hold} onClick={() => onReorder(slot, entries[index].index, entries[index + 1].index)} id={`${rowId(index)}-later`} aria-labelledby={`${rowId(index)}-later ${rowId(index)}`} aria-label={t('app.create.sources.moveLater')}><Icon name="arrowDown" size={14} /></button>}
        <button type="button" className="grid h-12 w-12 shrink-0 place-items-center rounded-full" onClick={() => removeFile(slot, entries[index].index)} id={`${rowId(index)}-remove`} aria-labelledby={`${rowId(index)}-remove ${rowId(index)}`} aria-label={tOr(t, `app.create.sources.${slot}.remove`, t('app.publish.smartlink.remove'))}><Icon name="close" size={14} /></button>
      </div>)}
      {(files.length < max || max === 1) && <div className="flex flex-wrap gap-3">
        {onLibrary && <button data-assistant-control="create.upload" type="button" onClick={() => onLibrary(slot)} disabled={hold} className={pill}>{t('app.create.sources.library')}</button>}
        <label className={pickPill}>
          <Icon name="paperclip" size={16} className="me-1.5 inline align-[-2px]" />{files.length && max === 1 ? t('app.oddlings.replace') : t(ui.add)}
          <input data-testid={`source-upload-${slot}`} type="file" accept={accept} disabled={hold} className="sr-only"
            onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) pickFile(slot, file); }} />
        </label>
      </div>}
      {status(slot)}
    </div>;
  });
}
