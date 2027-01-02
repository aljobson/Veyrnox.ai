'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { readJobHistory, JOBS_CHANGED_EVENT } from '../_lib/jobHistory';
import { barRows } from '../_lib/generationProgress';

// One bar for every generation on every Veyrnox page. It reads the same job
// history JobWatcher and the studio write, so image, video, audio, chat and
// template jobs all show up without each page wiring its own. The percentage
// is an estimate (see generationProgress.mjs): providers only say whether a
// job is running, not how far along it is.
const TICK_MS = 1000;
const FINISH_HOLD_MS = 1400;
const MAX_ROWS = 3;
// Top of the screen and never interactive: the bottom edge holds Create's sticky
// cost card and Generate button, and a status line must not catch their taps.

// What the bar last worked out, for a page that draws a job's progress in its
// own layout (Create's canvas). It reads this rather than keep a second clock,
// so the two figures cannot disagree.
let progress = new Map();
let watchers = new Set();
function watchProgress(onChange) {
  watchers = new Set([...watchers, onChange]);
  return () => { watchers = new Set([...watchers].filter((w) => w !== onChange)); };
}
const noProgress = () => null;

// Jobs a page draws in their own card (Create's canvas, the swap screen). The floating bar leaves those rows out,
// so a job's progress shows once, on top of the generation it belongs to.
let inline = new Set();
let inlineWatchers = new Set();
function watchInline(onChange) {
  inlineWatchers = new Set([...inlineWatchers, onChange]);
  return () => { inlineWatchers = new Set([...inlineWatchers].filter((w) => w !== onChange)); };
}
const noInline = () => new Set();
const emptyInline = noInline();
const inlineNow = () => inline;
const inlineServer = () => emptyInline;
/** Mark a job as drawn by its own card while the caller is mounted. */
export function useInlineProgress(jobId) {
  useEffect(() => {
    if (!jobId) return undefined;
    inline = new Set([...inline, jobId]);
    inlineWatchers.forEach((notify) => notify());
    return () => {
      inline = new Set([...inline].filter((id) => id !== jobId));
      inlineWatchers.forEach((notify) => notify());
    };
  }, [jobId]);
}

/** `{ percent, minutes, overdue, submittedAt }` for a job the bar is tracking, else null. */
export function useGenerationProgress(jobId) {
  return useSyncExternalStore(watchProgress, () => progress.get(jobId) ?? null, noProgress);
}

// Rows to show: running jobs plus any that just succeeded and hold at 100%.
function useBarRows() {
  const [rows, setRows] = useState([]);
  const [finished, setFinished] = useState([]);
  const seen = useRef(new Map());

  useEffect(() => {
    let timer = null;
    let holds = new Set();

    function refresh() {
      const now = Date.now();
      const history = readJobHistory();
      const next = barRows(history, now);
      const nextIds = new Set(next.map((r) => r.job_id));
      // A job that left the list and settled as succeeded gets a full bar for
      // a moment. One that failed just goes: the toast says what happened.
      const done = [];
      for (const [id, row] of seen.current) {
        if (nextIds.has(id)) continue;
        seen.current.delete(id);
        if (history.find((h) => h.job_id === id)?.settled === 'succeeded') done.push({ ...row, percent: 100, overdue: false });
      }
      for (const row of next) seen.current.set(row.job_id, row);
      setRows(next);
      progress = new Map(next.map((row) => [row.job_id, {
        percent: row.percent,
        minutes: row.minutes,
        overdue: row.overdue,
        submittedAt: history.find((h) => h.job_id === row.job_id)?.submitted_at || now,
      }]));
      watchers.forEach((notify) => notify());
      if (done.length) {
        setFinished((prev) => [...prev, ...done]);
        const hold = setTimeout(() => {
          holds = new Set([...holds].filter((h) => h !== hold));
          setFinished((prev) => prev.filter((r) => !done.some((d) => d.job_id === r.job_id)));
        }, FINISH_HOLD_MS);
        holds = new Set([...holds, hold]);
      }
    }

    refresh();
    timer = setInterval(refresh, TICK_MS);
    window.addEventListener(JOBS_CHANGED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    const refreshVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      holds.forEach(clearTimeout);
      window.removeEventListener(JOBS_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('focus', refresh);
      // Nothing is working the figures out any more: a page reading them
      // (Create's clock) goes back to "no reading", not a frozen last value.
      progress = new Map();
      watchers.forEach((notify) => notify());
    };
  }, []);

  return [...rows, ...finished.filter((f) => !rows.some((r) => r.job_id === f.job_id))];
}

/** The bar for one reading. Once a job runs well past its usual time the figure would be a guess, so it says that instead. */
export function ProgressLine({ percent, minutes, overdue }) {
  const { t } = useI18n();
  const slow = overdue ? t('public.jobs.progress.slow', { minutes }) : null;
  return (
    <>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={slow ? undefined : percent}
        aria-label={slow || t('public.jobs.progress.aria', { percent })}
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-vx-border"
      >
        <div
          className={`h-full rounded-full bg-vx-accent ${slow ? 'opacity-60 animate-pulse motion-reduce:animate-none' : 'transition-[width] duration-700 ease-out motion-reduce:transition-none'}`}
          style={{ width: slow ? '100%' : `${percent}%` }}
        />
      </div>
      {/* Always mounted, so a screen reader is told when the sentence appears. */}
      <p role="status" className={slow ? 'mt-1.5 text-xs text-vx-fg-body' : 'sr-only'}>{slow}</p>
    </>
  );
}

/** The percent and the bar itself, for a card that shows a job's progress in its own layout. */
export function ProgressMeter({ percent, minutes, overdue }) {
  return (
    <div className="mt-3 w-full max-w-sm">
      {!overdue && <div className="flex justify-end font-vx-mono text-xs tabular-nums text-vx-fg">{percent}%</div>}
      <ProgressLine percent={percent} minutes={minutes} overdue={overdue} />
    </div>
  );
}

function BarRow({ row }) {
  const { t } = useI18n();
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 text-xs text-vx-fg-body">
        <span className="truncate">{row.label || t('public.jobs.default')}</span>
        {!row.overdue && <span className="font-vx-mono tabular-nums text-vx-fg">{row.percent}%</span>}
      </div>
      <ProgressLine percent={row.percent} minutes={row.minutes} overdue={row.overdue} />
    </li>
  );
}

export function GenerationStatusBar() {
  const { t } = useI18n();
  const all = useBarRows();
  const owned = useSyncExternalStore(watchInline, inlineNow, inlineServer);
  const shown = all.filter((row) => !owned.has(row.job_id));
  if (!shown.length) return null;
  const visible = shown.slice(0, MAX_ROWS);
  const hidden = shown.length - visible.length;

  return (
    <div className="pointer-events-none fixed inset-x-4 top-16 z-40 mx-auto max-w-md">
      <div className="rounded-2xl border border-vx-border bg-vx-panel px-4 py-3 shadow-lg">
        <p role="status" className="font-vx-mono text-[10px] tracking-[0.14em] text-vx-accent">
          <span className="uppercase">{t('public.jobs.progress.title')}</span> · {t('public.jobs.progress.patient')}
        </p>
        <ul className="mt-2 space-y-2">
          {visible.map((row) => <BarRow key={row.job_id} row={row} />)}
        </ul>
        {hidden > 0 && <p className="mt-2 text-xs text-vx-fg-muted">{t('public.jobs.progress.more', { count: hidden })}</p>}
      </div>
    </div>
  );
}
