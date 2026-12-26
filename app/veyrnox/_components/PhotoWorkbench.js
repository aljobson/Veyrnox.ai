'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { photoWorkbenchCopy } from '../../../lib/i18n/messages/motion/photoWorkbench.mjs';
import { button, field, primary } from './motionControls.js';
import {
  ADJUST_MAX, ADJUST_MIN, ASPECTS, DEFAULT_EDIT, EXPORT_CHOICES, EXPORT_LONG_EDGES, MAX_DECODED_PIXELS,
  MAX_FILE_BYTES, ZOOM_MAX, ZOOM_MIN, adjustPixels, checkDecodedSize, checkFileSize, cropRect, exportFileName,
  filterString, isDefaultEdit, normalizeEdit, outputSize, previewSize, rotatedSize, sniffImageType,
} from '../_lib/photoWorkbench.mjs';

const HISTORY_LIMIT = 50;
// Slider drags inside this window become one undo step.
const COALESCE_MS = 700;
const adjustmentKeys = ['brightness', 'contrast', 'saturation'];
const unreadable = 'error.unreadable';
const errorPrefix = 'error.';
const SNIFF_BYTES = 12;
const ACCEPT = 'image/jpeg,image/png,image/webp';
const MB = 1024 * 1024;
const MEGAPIXEL = 1_000_000;

const panel = 'rounded-2xl border border-vx-border bg-vx-panel p-4';
const focusRing = 'focus-visible:outline-2 focus-visible:outline-vx-accent';

/** Draws the edited picture into `canvas` at `size`, the same way for the preview and for the PNG. */
function drawEdit(canvas, img, edit, size) {
  const rotated = rotatedSize(img.width, img.height, edit.rotate);
  const crop = cropRect(rotated.width, rotated.height, edit);
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas-unavailable');
  const hasFilter = 'filter' in ctx;
  const neutral = edit.brightness === 0 && edit.contrast === 0 && edit.saturation === 0;
  ctx.save();
  if (hasFilter && !neutral) ctx.filter = filterString(edit);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(size.width / crop.width, size.height / crop.height);
  ctx.translate(-crop.x, -crop.y);
  ctx.translate(rotated.width / 2, rotated.height / 2);
  ctx.scale(edit.mirror ? -1 : 1, 1);
  ctx.rotate((edit.rotate * Math.PI) / 180);
  ctx.translate(-img.width / 2, -img.height / 2);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
  if (!hasFilter && !neutral) {
    const pixels = ctx.getImageData(0, 0, size.width, size.height);
    ctx.putImageData(new ImageData(adjustPixels(pixels.data, edit), size.width, size.height), 0, 0);
  }
}

function canvasToPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png-failed'))), 'image/png');
  });
}

function Slider({ id, label, value, min, max, step, shown, onChange }) {
  return (
    <div>
      <label htmlFor={id} className="flex items-center justify-between text-xs font-semibold text-vx-fg-muted">
        <span>{label}</span>
        <span className="tabular-nums text-vx-fg-body">{shown}</span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value), event.timeStamp)}
        className={`mt-1 h-11 w-full accent-vx-accent ${focusRing}`}
      />
    </div>
  );
}

function Group({ legend, children }) {
  return (
    <fieldset className={`${panel} grid gap-3`}>
      <legend className="px-1 text-sm font-bold">{legend}</legend>
      {children}
    </fieldset>
  );
}

export default function PhotoWorkbench({ target } = {}) {
  const { t } = useI18n();
  const say = (key, vars) => tOr(t, 'app.create.photoWorkbench.' + key, photoWorkbenchCopy[key], vars);
  const baseId = useId();
  const canvasRef = useRef(null);
  const beforeRef = useRef(null);
  const loadToken = useRef(0);
  const lastChange = useRef({ key: '', at: 0 });
  const mounted = useRef(true);

  const [source, setSource] = useState(null);
  const [edit, setEdit] = useState(DEFAULT_EDIT);
  const [past, setPast] = useState([]);
  const [exportChoice, setExportChoice] = useState(EXPORT_CHOICES.includes(target) ? target : 'original');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Both previews paint decoded pixels. The original file never becomes a DOM URL.
  useEffect(() => {
    if (!source) return;
    const frame = requestAnimationFrame(() => {
      try {
        if (beforeRef.current) drawEdit(beforeRef.current, source.img, DEFAULT_EDIT, previewSize(source));
      } catch {
        setError(unreadable);
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      source.img.close();
    };
  }, [source]);

  const geometry = useMemo(() => {
    if (!source) return null;
    const rotated = rotatedSize(source.width, source.height, edit.rotate);
    const crop = cropRect(rotated.width, rotated.height, edit);
    return { crop, preview: previewSize(crop), output: outputSize(crop, exportChoice) };
  }, [source, edit, exportChoice]);

  useEffect(() => {
    if (!source || !geometry || !canvasRef.current) return;
    const frame = requestAnimationFrame(() => {
      try {
        if (canvasRef.current) drawEdit(canvasRef.current, source.img, edit, geometry.preview);
      } catch {
        setError(unreadable);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [source, geometry, edit]);

  function fail(code) {
    setStatus('');
    setError(errorPrefix + code);
    setBusy('');
  }

  async function openFile(file) {
    if (!file) return;
    const token = ++loadToken.current;
    setError('');
    setStatus('');
    const sizeProblem = checkFileSize(file.size);
    if (sizeProblem) return fail(sizeProblem);
    setBusy('loading');
    let img;
    try {
      const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
      if (token !== loadToken.current || !mounted.current) return;
      const type = sniffImageType(head);
      if (!type) return fail('type');
      img = await createImageBitmap(file.slice(0, file.size, type), { imageOrientation: 'from-image' });
      if (token !== loadToken.current || !mounted.current) {
        img.close();
        return;
      }
      const decodedProblem = checkDecodedSize(img.width, img.height);
      if (decodedProblem) {
        img.close();
        return fail(decodedProblem);
      }
      lastChange.current = { key: '', at: 0 };
      setSource({ img, width: img.width, height: img.height, name: file.name });
      setEdit(DEFAULT_EDIT);
      setPast([]);
      setBusy('');
      setStatus(say('loaded', { width: String(img.width), height: String(img.height) }));
    } catch {
      img?.close();
      if (token === loadToken.current && mounted.current) fail('unreadable');
    }
  }

  function change(patch, key = '', now = 0) {
    const next = normalizeEdit({ ...edit, ...patch });
    const sameDrag = key !== '' && lastChange.current.key === key && now - lastChange.current.at < COALESCE_MS;
    lastChange.current = { key, at: now };
    if (!sameDrag) setPast((steps) => [...steps.slice(-(HISTORY_LIMIT - 1)), edit]);
    setEdit(next);
    setStatus('');
  }

  function undo() {
    if (past.length === 0) return;
    lastChange.current = { key: '', at: 0 };
    setEdit(past[past.length - 1]);
    setPast(past.slice(0, -1));
    setStatus(say('undone'));
  }

  function reset() {
    if (isDefaultEdit(edit)) return;
    lastChange.current = { key: '', at: 0 };
    setPast((steps) => [...steps.slice(-(HISTORY_LIMIT - 1)), edit]);
    setEdit(DEFAULT_EDIT);
    setStatus(say('resetDone'));
  }

  async function download() {
    if (!source || !geometry || busy) return;
    setBusy('exporting');
    setError('');
    setStatus(say('exporting'));
    let url = '';
    try {
      const canvas = document.createElement('canvas');
      drawEdit(canvas, source.img, edit, geometry.output);
      const blob = await canvasToPng(canvas);
      canvas.width = 0;
      canvas.height = 0;
      const name = exportFileName(source.name, geometry.output);
      url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      if (mounted.current) setStatus(say('exported', { name }));
    } catch {
      if (mounted.current) fail('export');
    } finally {
      // Give the browser a moment to start the save before the link goes away.
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (mounted.current) setBusy('');
    }
  }

  const limits = { size: String(MAX_FILE_BYTES / MB), pixels: String(MAX_DECODED_PIXELS / MEGAPIXEL) };
  const choose = (
    <>
      <input
        id={`${baseId}-file`}
        type="file"
        accept={ACCEPT}
        data-testid="photo-workbench-input"
        className="peer sr-only"
        onChange={(event) => {
          openFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <label
        htmlFor={`${baseId}-file`}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          openFile(event.dataTransfer.files?.[0]);
        }}
        className={source
          ? `${button} inline-flex cursor-pointer items-center peer-focus-visible:outline-2 peer-focus-visible:outline-vx-accent`
          : 'flex min-h-40 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-vx-border bg-vx-panel p-6 text-center hover:border-vx-accent peer-focus-visible:outline-2 peer-focus-visible:outline-vx-accent'}
      >
        <span className={source ? '' : 'text-base font-bold'}>{say(source ? 'replace' : 'choose')}</span>
        {!source && <span className="text-sm text-vx-fg-muted">{say('chooseHint', limits)}</span>}
      </label>
    </>
  );

  const upscaled = geometry && EXPORT_LONG_EDGES[exportChoice]
    && EXPORT_LONG_EDGES[exportChoice] > Math.max(geometry.crop.width, geometry.crop.height);

  const sizePicker = (
    <label htmlFor={`${baseId}-size`} className="block text-xs font-semibold text-vx-fg-muted">
      {say('exportSize')}
      <select id={`${baseId}-size`} value={exportChoice} data-testid="photo-workbench-size" onChange={(event) => setExportChoice(event.target.value)} className={field}>
        {EXPORT_CHOICES.map((choice) => <option key={choice} value={choice}>{say('export.' + choice)}</option>)}
      </select>
    </label>
  );

  return (
    <section aria-labelledby={`${baseId}-title`} data-testid="photo-workbench" className="@container mb-10 min-w-0">
      <h2 id={`${baseId}-title`} className="vx-display text-balance text-[24px] sm:text-[28px]">{say('title')}</h2>
      <p className="mt-1 text-sm text-vx-fg-muted">{say('intro')}</p>
      <p className="mt-1 text-sm text-vx-fg-muted">{say('private')}</p>
      <p data-testid="photo-workbench-not-ai" className="mt-2 inline-block rounded-xl border border-vx-border bg-vx-panel px-3 py-2 text-xs font-semibold text-vx-fg-body">
        {say('notAi')}
      </p>

      {!source && <div className="mt-4">{sizePicker}</div>}
      <div className="mt-4">{choose}</div>

      {error && (
        <p role="alert" data-testid="photo-workbench-error" className="mt-3 rounded-xl border border-vx-border bg-vx-panel px-3 py-2 text-sm font-semibold text-vx-fg">
          {say(error, limits)}
        </p>
      )}
      <p role="status" aria-live="polite" data-testid="photo-workbench-status" className={status || busy === 'loading' ? 'mt-3 text-sm text-vx-fg-muted' : 'sr-only'}>
        {busy === 'loading' ? say('loading') : status}
      </p>

      {source && geometry && (
        <div className="mt-4 grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 content-start gap-4 @md:grid-cols-2">
            <figure className={`${panel} m-0`}>
              <figcaption className="mb-2 text-sm font-bold">{say('before')}</figcaption>
              <canvas ref={beforeRef} role="img" aria-label={say('beforeAlt')} className="mx-auto block h-auto max-h-[60vh] w-auto max-w-full rounded-xl" data-testid="photo-workbench-before" />
              <p className="mt-2 text-xs text-vx-fg-muted">{say('dimensions', { width: source.width, height: source.height })}</p>
            </figure>
            <figure className={`${panel} m-0`}>
              <figcaption className="mb-2 text-sm font-bold">{say('after')}</figcaption>
              <canvas
                ref={canvasRef}
                role="img"
                aria-label={`${say('afterAlt')}. ${say('afterSize', { width: String(geometry.crop.width), height: String(geometry.crop.height) })}`}
                className="mx-auto block h-auto max-h-[60vh] w-auto max-w-full rounded-xl"
                data-testid="photo-workbench-after"
              />
              <p className="mt-2 text-xs text-vx-fg-muted">{say('afterSize', { width: String(geometry.output.width), height: String(geometry.output.height) })}</p>
            </figure>
          </div>

          <div className="grid content-start gap-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" data-testid="photo-workbench-undo" disabled={past.length === 0} onClick={undo} className={button}>{say('undo')}</button>
              <button type="button" data-testid="photo-workbench-reset" disabled={isDefaultEdit(edit)} onClick={reset} className={button}>{say('reset')}</button>
            </div>

            <Group legend={say('cropGroup')}>
              <div role="group" aria-label={say('aspect')} className="flex flex-wrap gap-2">
                {ASPECTS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    aria-pressed={edit.aspect === entry.id}
                    data-testid={`photo-workbench-aspect-${entry.id.replace(':', 'x')}`}
                    onClick={() => change({ aspect: entry.id })}
                    className={`${button} ${edit.aspect === entry.id ? 'border-vx-accent bg-vx-base' : ''}`}
                  >
                    {say('aspect.' + entry.id)}
                  </button>
                ))}
              </div>
              <Slider id={`${baseId}-zoom`} label={say('zoom')} value={Math.round(edit.zoom * 100)} min={ZOOM_MIN * 100} max={ZOOM_MAX * 100} step={5} shown={`${edit.zoom.toFixed(2).replace(/\.?0+$/, '')}×`} onChange={(value,time) => change({ zoom: value / 100 }, 'zoom', time)} />
              <Slider id={`${baseId}-posx`} label={say('posX')} value={Math.round(edit.posX * 100)} min={0} max={100} step={1} shown={`${Math.round(edit.posX * 100)}%`} onChange={(value,time) => change({ posX: value / 100 }, 'posX', time)} />
              <Slider id={`${baseId}-posy`} label={say('posY')} value={Math.round(edit.posY * 100)} min={0} max={100} step={1} shown={`${Math.round(edit.posY * 100)}%`} onChange={(value,time) => change({ posY: value / 100 }, 'posY', time)} />
            </Group>

            <Group legend={say('turnGroup')}>
              <div className="flex flex-wrap gap-2">
                <button type="button" data-testid="photo-workbench-rotate-left" onClick={() => change({ rotate: edit.rotate - 90 })} className={button}>{say('rotateLeft')}</button>
                <button type="button" data-testid="photo-workbench-rotate-right" onClick={() => change({ rotate: edit.rotate + 90 })} className={button}>{say('rotateRight')}</button>
                <button type="button" aria-pressed={edit.mirror} data-testid="photo-workbench-mirror" onClick={() => change({ mirror: !edit.mirror })} className={`${button} ${edit.mirror ? 'border-vx-accent bg-vx-base' : ''}`}>{say('mirror')}</button>
              </div>
            </Group>

            <Group legend={say('adjustGroup')}>
              {adjustmentKeys.map((name) => (
                <Slider key={name} id={`${baseId}-${name}`} label={say(name)} value={edit[name]} min={ADJUST_MIN} max={ADJUST_MAX} step={1} shown={String(edit[name])} onChange={(value,time) => change({ [name]: value }, name, time)} />
              ))}
            </Group>

            <Group legend={say('exportGroup')}>
              {sizePicker}
              <p data-testid="photo-workbench-exact" className="text-sm text-vx-fg-body">
                {say('exportExact', { width: String(geometry.output.width), height: String(geometry.output.height) })}
              </p>
              {upscaled && <p className="text-xs text-vx-fg-muted">{say('exportUpscale')}</p>}
              <button type="button" data-testid="photo-workbench-download" disabled={Boolean(busy)} onClick={download} className={primary}>
                {busy === 'exporting' ? say('exporting') : say('download')}
              </button>
            </Group>
          </div>
        </div>
      )}
    </section>
  );
}
