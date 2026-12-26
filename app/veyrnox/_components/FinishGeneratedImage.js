'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { imageExportCopy } from '../../../lib/i18n/messages/motion/imageExport.mjs';
import { EXPORT_LONG_EDGES } from '../_lib/photoWorkbench.mjs';
import { EXPORT_SIZES, exportSize, loadVerifiedBitmap, renderPng } from '../_lib/imageExport.mjs';
import { useAssetUrl } from '../_lib/useAssetUrl';
import { button, field, primary } from './motionControls';

const REVOKE_DELAY_MS = 30_000;
const KNOWN_ERRORS = ['invalid', 'tooBig', 'tooManyPixels'];

function ExportImage({ job, tr, target: preset }) {
  const asset = useAssetUrl(job.job_id, job.asset_url);
  const [bitmap, setBitmap] = useState(null);
  const [size, setSize] = useState(EXPORT_SIZES.includes(preset) ? preset : '1k');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const controller = useRef(null);
  const revoke = useRef(null);
  const held = useRef(null);

  useEffect(() => () => {
    controller.current?.abort();
    held.current?.close();
    revoke.current?.();
  }, []);

  async function run(kind, task) {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setError('');
    setSaved(false);
    setBusy(kind);
    try {
      await task(request.signal);
    } catch (caught) {
      if (request.signal.aborted) return;
      setError(KNOWN_ERRORS.includes(caught?.code) ? tr(caught.code) : tr('failed'));
      if (kind === 'load') asset.onError();
    } finally {
      controller.current = null;
      if (!request.signal.aborted) setBusy('');
    }
  }

  const load = () => asset.url && run('load', async (signal) => {
    const decoded = await loadVerifiedBitmap(asset.url, signal);
    if (signal.aborted) { decoded.close(); return; }
    held.current = decoded;
    setBitmap(decoded);
    asset.onLoad();
  });

  const target = bitmap && exportSize(bitmap.width, bitmap.height, EXPORT_LONG_EDGES[size]);

  const save = () => bitmap && run('save', async (signal) => {
    const blob = await renderPng(bitmap, target);
    signal.throwIfAborted();
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = `Veyrnox.ai-${job.job_id}-${size}.png`;
    link.rel = 'noopener';
    revoke.current?.();
    const release = () => { clearTimeout(timer); URL.revokeObjectURL(href); if (revoke.current === release) revoke.current = null; };
    const timer = setTimeout(release, REVOKE_DELAY_MS);
    revoke.current = release;
    link.click();
    setSaved(true);
  });

  const working = busy !== '' || asset.loading;
  const longest = bitmap && Math.max(bitmap.width, bitmap.height);
  return <div className="space-y-3">
    <p>{tr('explain')}</p>
    <p>{tr('noDetail')}</p>
    {!bitmap ? <>
      <p>{tr('info')}</p>
      <button type="button" className={button} disabled={working || !asset.url} onClick={load}>
        {tr(busy === 'load' || asset.loading ? 'loading' : 'load')}
      </button>
    </> : <>
      <p>{tr('source', { width: bitmap.width, height: bitmap.height })}</p>
      <label className="block">{tr('sizeLabel')}
        <select className={field} value={size} disabled={working} onChange={event => { setSize(event.target.value); setSaved(false); }}>
          {EXPORT_SIZES.map(key => <option key={key} value={key}>{tr('size' + key)}</option>)}
        </select>
      </label>
      <p>{tr('output', target)}</p>
      <p className="text-xs text-vx-fg-muted">{tr(Math.max(target.width, target.height) > longest ? 'enlarged' : 'reduced')}</p>
      <button type="button" className={primary} disabled={working} onClick={save}>
        {tr(busy === 'save' ? 'saving' : 'save')}
      </button>
    </>}
    {error && <p role="alert">{error}</p>}
    {saved && <p role="status">{tr('saved')}</p>}
  </div>;
}

export default function FinishGeneratedImage({ jobs, draft }) {
  const { t } = useI18n();
  const [choice, setChoice] = useState('');
  const tr = (key, values) => tOr(t, 'app.workflow.imageExport.' + key, imageExportCopy[key], values);
  const job = jobs.find(item => item.job_id === choice) || jobs[0];
  if (!job) return null;
  return <section className="space-y-3 rounded-xl border border-vx-field p-3 text-sm" data-testid="finish-image">
    <h3 className="text-base font-semibold">{tr('title')}</h3>
    {jobs.length > 1 && <label className="block">{tr('chooseOutput')}
      <select className={field} value={job.job_id} onChange={event => setChoice(event.target.value)}>
        {jobs.map((item, index) => <option key={item.job_id} value={item.job_id}>
          {[tr('imageNumber',{number:index+1}),item.model_name?.trim()].filter(Boolean).join(' · ')}
        </option>)}
      </select>
    </label>}
    <ExportImage key={job.job_id} job={job} tr={tr} target={draft?.modelId===job.model_id ? draft?.target?.toLowerCase() : undefined} />
  </section>;
}
