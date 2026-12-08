'use client';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { MusicServerCandidate } from './MusicServerCandidate';
import { MusicRecentSongs } from './MusicRecentSongs';
export function MusicCreateResults({ mode, custom, customReady, generations, refreshGeneration, reconciled }) {
 const { t } = useI18n();
 const [open, setOpen] = useState(false);
 const [seen, setSeen] = useState(generations.length);
 if (seen !== generations.length) { setSeen(generations.length); if (generations.length > seen) setOpen(true); }
 return <div className="min-w-0 xl:col-span-7">
 <button type="button" aria-expanded={open} aria-controls="music-results" onClick={() => setOpen(!open)} className="min-h-11 w-full rounded-xl border border-vx-border bg-vx-panel px-3 text-start font-bold xl:hidden">{t('app.music.suno.yourSongs', { count: generations.length })}</button>
 <div id="music-results" className={open ? 'mt-3 xl:mt-0' : 'hidden xl:block'}>
        <section aria-labelledby="results-title" className="min-w-0 rounded-2xl border border-vx-border bg-vx-panel/55 p-4  sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-vx-border pb-4"><div><p className="font-vx-mono text-[11px] font-bold uppercase tracking-[0.18em] text-vx-accent">{mode === 'simple' ? 'Your track' : 'Revision-safe writing'}</p><h2 id="results-title" className="mt-1 font-vx text-xl font-black">{mode === 'simple' ? 'Current creation' : 'Lyrics workspace'}</h2></div><span className="rounded-lg border border-vx-border bg-vx-base px-2 py-1 font-vx-mono text-[10px] uppercase text-vx-fg-muted">Private</span></div>
          {mode === 'custom' && !generations.length ? (
            <div className="rounded-2xl border border-vx-border p-8 sm:p-12">
              <p className="font-vx text-2xl font-black">{customReady ? 'Your draft can become a private track.' : 'Draft first. Generate only when verified.'}</p>
              <p className="mt-3 max-w-xl text-vx-fg-muted">{customReady ? 'The selected paid model uses your saved style and, unless the track is instrumental, your lyrics. Lyrics need your ownership declaration. Nothing is spent until you review the price and confirm.' : 'This workspace keeps original lyrics, style direction and title with optimistic revisions. Choose a Custom-ready catalog model before any quote or spend.'}</p>
              <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-2xl bg-vx-panel p-4"><dt className="text-vx-fg-muted">Current revision</dt><dd className="mt-1 font-vx-mono font-bold">{custom.draft.revision}</dd></div>
                <div className="rounded-2xl bg-vx-panel p-4"><dt className="text-vx-fg-muted">Generation</dt><dd className="mt-1 font-bold">{customReady ? 'Ready for price review' : 'Catalog incompatible'}</dd></div>
              </dl>
            </div>
          ) : !generations.length ? (
            <div className="rounded-2xl border border-vx-border p-8 sm:p-12"><p className="font-vx text-2xl font-black">Your track will land here.</p><p className="mt-3 max-w-xl text-vx-fg-muted">Reviewing a quote does not create or charge anything. After confirmation, the track progresses privately.</p></div>
          ) : (
            <div className="space-y-5">{generations.map((generation, index) => (
              <section key={generation.id} data-testid={`music-generation-${generation.id}`} aria-label={`Music request ${generations.length - index}`} className="rounded-2xl border border-vx-border bg-vx-panel p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><p className="font-vx-mono text-xs font-bold uppercase tracking-widest text-vx-accent">Track request</p><h3 className="mt-1 font-vx text-xl font-black">{generation.title || 'Untitled sound draft'}</h3></div><span className="rounded-full border border-vx-border px-3 py-1 font-vx-mono text-xs uppercase text-vx-fg-muted">{generation.state}</span></div>
                <div className="space-y-3">{(generation.candidates || []).map((candidate) => <MusicServerCandidate key={candidate.job_id || candidate.ordinal} candidate={candidate} title={generation.title} onCancelled={() => refreshGeneration(generation.id)} />)}</div>
              </section>
            ))}</div>
          )}
          <MusicRecentSongs key={reconciled} shownJobIds={generations.flatMap((item) => (item.candidates || []).map((candidate) => candidate.job_id))} />
        </section>
 </div></div>;
}
