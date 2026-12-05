'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { pluralKey } from '../../../lib/i18n/translate.mjs';
import { gatewayFetch } from '../_lib/gateway';
import { SMART_CUT_MAX_SEGMENTS } from '../_lib/smartCut';
import { analysePictureFrames, keepRanges, refineFlaggedEdges, snapToShotChanges, splitAtShotChanges } from '../_lib/smartCutPicture';
import { samplePicture } from '../_lib/smartCutPictureSampler';

const MAX_OUTPUT_S = 60;
const KIND_KEYS = { dark: 'app.smartCut.picture.kind.dark', blur: 'app.smartCut.picture.kind.blur', frozen: 'app.smartCut.picture.kind.frozen' };
const clipRange = (item) => {
  const start = Math.max(0, Number(item?.in_s) || 0);
  const end = item?.out_s != null && Number.isFinite(Number(item.out_s)) ? Number(item.out_s) : Number(item?.duration) || 0;
  return { start, end };
};
const freshAsset = async (clip, fetchAsset) => {
  if (!clip.job_id) return { url: clip.asset_url };
  try { return await fetchAsset(clip.job_id); } catch (error) { if (clip.asset_url) return { url: clip.asset_url }; throw error; }
};
const seconds = (value) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}.${String(Math.floor((value % 1) * 10))}`;

/** Free, on-device picture check: scene changes and dark, blurry or frozen stretches, offered as cuts to accept. */
export function SmartCutPicture({ clips, disabled = false, onApply, sample = samplePicture, fetchAsset = (id) => gatewayFetch(`/jobs/${encodeURIComponent(id)}/asset`) }) {
  const { t, locale } = useI18n();
  const [run, setRun] = useState({ state: 'idle', progress: 0 });
  const [paused, setPaused] = useState(false);
  const [stored, setStored] = useState(null); // { signature, found: [{ uid, shotChanges, flagged }] }
  const [skipped, setSkipped] = useState(() => new Set());
  const [splitShots, setSplitShots] = useState(false);
  const [notice, setNotice] = useState('');
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);
  // A result belongs to the exact clips and trims it was measured on; any edit makes it stale and it is not shown.
  const signature = clips.map((c) => `${c.uid}:${c.in_s}:${c.out_s}`).join('|');
  const results = stored?.signature === signature ? stored.found : null;

  async function check() {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setNotice('');
    setRun({ state: 'running', progress: 0 });
    try {
      const found = [];
      for (const [index, clip] of clips.entries()) {
        const { start, end } = clipRange(clip);
        if (!(end - start > 0.5)) { found.push({ uid: clip.uid, shotChanges: [], flagged: [] }); continue; }
        // Asset links last 15 minutes, so ask for a fresh one each run and keep the stored link only as a fallback.
        const asset = await freshAsset(clip, fetchAsset);
        // Once the coarse pass is done and the clip is still open, place each flagged edge to within a fraction of a step.
        const analyse = async ({ frames, step, readFrame }) => {
          const coarse = analysePictureFrames(frames, { step, duration: end });
          return { ...coarse, flagged: await refineFlaggedEdges(coarse.flagged, { frames, step, duration: end, readFrame }) };
        };
        const { frames, step, analysis } = await sample({
          url: asset.url, start, end, signal: controller.signal, analyse,
          onProgress: (share) => setRun({ state: 'running', progress: (index + share) / clips.length }),
          onPaused: setPaused,
        });
        found.push({ uid: clip.uid, ...(analysis || analysePictureFrames(frames, { step, duration: end })) });
      }
      setStored({ signature, found });
      setSkipped(new Set());
      setRun({ state: 'done', progress: 1 });
    } catch (error) {
      if (error?.name === 'AbortError') { setRun({ state: 'idle', progress: 0 }); return; }
      setRun({ state: 'error', progress: 0 });
    } finally { setPaused(false); }
  }

  const rows = (results || []).flatMap((result) => result.flagged.map((range, index) => ({ ...range, uid: result.uid, key: `${result.uid}:${index}` })));
  const shotTotal = (results || []).reduce((sum, result) => sum + result.shotChanges.length, 0);
  const chosen = rows.filter((row) => !skipped.has(row.key));

  function apply() {
    const next = [];
    for (const clip of clips) {
      const found = results?.find((result) => result.uid === clip.uid);
      const { start, end } = clipRange(clip);
      const removals = chosen.filter((row) => row.uid === clip.uid).map((row) => snapToShotChanges(row, found?.shotChanges || []));
      const kept = keepRanges(start, end, removals);
      const pieces = splitShots ? kept.flatMap((range) => splitAtShotChanges(range.start, range.end, found?.shotChanges || [])) : kept;
      pieces.forEach((range, n) => next.push({ ...clip, uid: `${clip.uid}#picture-${n}`, in_s: range.start, out_s: range.end }));
    }
    const total = next.reduce((sum, item) => sum + item.out_s - item.in_s, 0);
    if (!next.length || next.length > SMART_CUT_MAX_SEGMENTS || total > MAX_OUTPUT_S + 1e-9) { setNotice(t('app.smartCut.picture.limits')); return; }
    setNotice(onApply(next) === false ? t('app.smartCut.notice.confirmReplace') : '');
  }

  const busy = run.state === 'running';
  return (
    <section id="smart-cut-picture" className="mb-4 rounded-2xl border border-vx-border bg-vx-panel-raised p-4" aria-labelledby="smart-cut-picture-title">
      <p className="font-vx-mono text-[9px] font-bold tracking-[0.14em] text-vx-accent">{t('app.smartCut.picture.eyebrow')}</p>
      <h3 id="smart-cut-picture-title" className="mt-1 text-sm font-black">{t('app.smartCut.picture.title')}</h3>
      <p className="mt-2 text-xs leading-5 text-vx-fg-muted">{t('app.smartCut.picture.intro')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {busy
          ? <button type="button" onClick={() => abort.current?.abort()} className="min-h-11 rounded-full border border-vx-border px-4 text-xs font-extrabold">{t('app.smartCut.picture.stop')}</button>
          : <button type="button" disabled={disabled || !clips.length} onClick={check} className="min-h-11 rounded-full bg-vx-accent px-4 text-xs font-extrabold text-vx-accent-ink disabled:opacity-40">{t(results ? 'app.smartCut.picture.again' : 'app.smartCut.picture.run')}</button>}
        {busy && <span role="status" className="text-xs font-bold text-vx-fg-muted">{paused ? t('app.smartCut.picture.paused') : t('app.smartCut.picture.running', { percent: Math.round(run.progress * 100) })}</span>}
      </div>
      {run.state === 'error' && !results && <p role="alert" className="mt-3 text-xs font-semibold text-vx-danger">{t('app.smartCut.picture.unreadable')}</p>}
      {results && !busy && <div className="mt-3" role="status">
        <p className="text-xs font-bold text-vx-fg">{t('app.smartCut.picture.shots', { count: shotTotal })}</p>
        {!rows.length ? <p className="mt-2 text-xs text-vx-fg-muted">{t('app.smartCut.picture.none')}</p> : <ul className="mt-2 flex flex-col gap-1.5">
          {rows.map((row) => (
            <li key={row.key}>
              <label className="flex min-h-11 items-center gap-3 rounded-xl border border-vx-border bg-vx-base px-3 text-xs">
                <input type="checkbox" checked={!skipped.has(row.key)} disabled={disabled} onChange={(event) => setSkipped((current) => { const next = new Set(current); if (event.target.checked) next.delete(row.key); else next.add(row.key); return next; })} />
                <span className="font-extrabold">{t(KIND_KEYS[row.kind])}</span>
                <span className="font-vx-mono text-vx-fg-muted">{seconds(row.start)}–{seconds(row.end)}</span>
              </label>
            </li>
          ))}
        </ul>}
        {shotTotal > 0 && <label className="mt-2 flex min-h-11 items-center gap-3 text-xs"><input type="checkbox" checked={splitShots} disabled={disabled} onChange={(event) => setSplitShots(event.target.checked)} />{t('app.smartCut.picture.split')}</label>}
        {(chosen.length > 0 || (splitShots && shotTotal > 0)) && <button type="button" disabled={disabled} onClick={apply} className="mt-2 min-h-11 rounded-full bg-vx-accent px-4 text-xs font-extrabold text-vx-accent-ink disabled:opacity-40">{chosen.length ? t(pluralKey(t, locale, 'app.smartCut.picture.apply', chosen.length), { count: chosen.length }) : t('app.smartCut.picture.applySplit')}</button>}
      </div>}
      {notice && <p role="status" className="mt-3 text-xs font-semibold text-vx-fg-muted">{notice}</p>}
    </section>
  );
}
