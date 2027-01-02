'use client';

import { usePaidPress } from '../HardPaywallFlag';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMusicCelebrations } from '../../_lib/useMusicCelebrations';
import { gatewayFetch } from '../../_lib/gateway';
import { MusicPrivateAudio } from '../../_lib/useMusicAudioSrc';
import { MusicOrderNotice } from './MusicOrderNotice';
import { useMusicOrder } from './useMusicOrder';

const TERMINAL = new Set(['succeeded', 'partial', 'failed', 'refunded']);

function friendlyError(reason) {
  if (reason?.code === 'plan_unavailable') return 'Cover variations require an active paid plan.';
  if (reason?.code === 'model_unavailable') return 'The verified Cover provider is not active yet.';
  if (reason?.code === 'source_duration_invalid') return 'Cover supports owned audio up to two minutes.';
  if (reason?.code === 'revision_conflict' || reason?.code === 'source_changed') return 'The source version changed. Close this dialog and reopen Cover from the current version.';
  if (reason?.code === 'insufficient_balance') return 'There are not enough credits for both variations.';
  return 'The Cover request could not be completed. No unconfirmed spend was made.';
}

export function MusicCoverDialog({ song, onClose, onSaved }) {
  const guard = usePaidPress();
  const closeRef = useRef(null);
  const [prompt, setPrompt] = useState('');
  const [sourceInfluence, setSourceInfluence] = useState(60);
  const [rights, setRights] = useState(false);
  const [quote, setQuote] = useState(null);
  const [generation, setGeneration] = useState(null);
  const order = useMusicOrder({ tool: 'cover', songId: song.id, path: `/music/songs/${song.id}/covers` });
  const registerCelebration = useMusicCelebrations(generation ? [generation] : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    closeRef.current?.focus();
    function key(event) { if (event.key === 'Escape') onClose(); }
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);

  const refresh = useCallback(async (id) => {
    const next = await gatewayFetch(`/music/generations/${id}`);
    setGeneration(next);
    return next;
  }, []);

  useEffect(() => {
    if (!generation?.id || TERMINAL.has(generation.state)) return undefined;
    const timer = window.setInterval(() => { refresh(generation.id).catch(() => {}); }, 1000);
    return () => window.clearInterval(timer);
  }, [generation?.id, generation?.state, refresh]);

  async function requestQuote(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setQuote(null);
    try {
      const next = await gatewayFetch(`/music/songs/${song.id}/cover-quotes`, {
        method: 'POST',
        body: JSON.stringify({
          version_id: song.version_id,
          prompt: prompt.trim(),
          source_influence: sourceInfluence,
          rights_confirmed: rights,
        }),
      });
      setQuote(next);
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }

  async function confirm() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const accepted = await order.send(quote, prompt.trim());
      if (!accepted) return;
      registerCelebration(accepted, quote?.total_credits);
      setGeneration({ id: accepted.generation_id, state: 'queued', candidates: accepted.candidates });
    } catch (reason) { setQuote(null); setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }

  async function finish() {
    if (candidates.some((candidate) => candidate.state === 'ready')) await onSaved();
    onClose();
  }

  const candidates = generation?.candidates || [];
  const terminal = generation && TERMINAL.has(generation.state);
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="cover-title" className="w-full max-w-xl rounded-2xl border border-vx-border bg-vx-panel p-6 shadow-2xl sm:p-8">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-vx-accent">Owned-audio branch</p><h2 id="cover-title" className="mt-2 font-vx text-2xl font-black">Cover “{song.title}”</h2></div>
          <button ref={closeRef} type="button" aria-label="Close" onClick={onClose} className="grid min-h-11 min-w-11 place-items-center rounded-full border border-vx-border">×</button>
        </div>
        <p className="mt-4 text-sm leading-6 text-vx-fg-muted">Create two new interpretations from this exact private version. The source stays recoverable and each result records its lineage.</p>
        <MusicOrderNotice order={order} busy={busy} onSend={confirm} />
        {order.lost ? null : !generation ? (
          <form onSubmit={requestQuote} className="mt-6"><fieldset disabled={busy} className="min-w-0 space-y-5">
            <label className="block text-sm font-bold">New musical direction<textarea aria-label="New musical direction" value={prompt} onChange={(event) => { setPrompt(event.target.value); setQuote(null); }} maxLength={500} rows={4} placeholder="For example: cinematic dream-pop with warmer drums and a restrained final lift" className="mt-2 w-full rounded-2xl border border-vx-border bg-vx-base p-3 font-normal" /></label>
            <label className="block text-sm font-bold">Keep source character · {sourceInfluence}%<input aria-label="Keep source character" type="range" min="10" max="90" step="10" value={sourceInfluence} onChange={(event) => { setSourceInfluence(Number(event.target.value)); setQuote(null); }} className="mt-3 w-full" /><span className="mt-1 flex justify-between text-xs font-normal text-vx-fg-muted"><span>More reinterpretation</span><span>Closer to source</span></span></label>
            <label className="flex items-start gap-3 rounded-2xl border border-vx-border bg-vx-base p-4 text-sm"><input type="checkbox" checked={rights} onChange={(event) => { setRights(event.target.checked); setQuote(null); }} className="mt-1 size-4" /><span><strong className="block text-vx-fg">I own or have permission to transform this recording.</strong><span className="mt-1 block leading-5 text-vx-fg-muted">This attestation is frozen with the source version and quote.</span></span></label>
            {!quote ? <button type="submit" disabled={busy || !prompt.trim() || !rights} className="min-h-11 w-full rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink disabled:opacity-40">{busy ? 'Measuring source and quoting…' : 'Review exact Cover quote'}</button> : (
              <div className="rounded-2xl border border-vx-accent/40 bg-vx-accent/10 p-4">
                <p className="font-bold text-vx-fg">Two variations · {quote.total_credits} Credits total</p>
                <p className="mt-1 text-sm text-vx-fg-muted">{quote.credits_per_candidate} each · balance {quote.balance} → {quote.balance_after} · measured source {Number(quote.source_duration_seconds).toFixed(1)}s</p>
                <button type="button" onClick={guard({ kind: 'song', balance: quote.balance, price: quote.total_credits, insufficient: !quote.affordable }, confirm)} disabled={busy} className="mt-4 min-h-11 w-full rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink disabled:opacity-40">{busy ? 'Confirming once…' : `Confirm and create · ${quote.total_credits} Credits`}</button>
              </div>
            )}
          </fieldset></form>
        ) : (
          <section aria-live="polite" className="mt-6">
            <p className="font-bold text-vx-fg">{terminal ? 'Cover pair finished' : 'Creating two cover variations…'}</p>
            <ul className="mt-4 space-y-3">{candidates.map((candidate) => <li key={candidate.job_id || candidate.ordinal} className="rounded-2xl border border-vx-border bg-vx-base p-4"><div className="flex items-center justify-between gap-3"><strong>Variation {candidate.label || candidate.ordinal}</strong><span className="text-sm capitalize text-vx-fg-muted">{candidate.state}</span></div>{candidate.audio_url ? <MusicPrivateAudio controls preload="none" src={candidate.audio_url} aria-label={`Play cover variation ${candidate.label || candidate.ordinal}`} className="mt-3 w-full" /> : null}</li>)}</ul>
            {terminal ? <button type="button" onClick={finish} className="mt-5 min-h-11 w-full rounded-full border border-vx-border px-5 font-bold">Return to version history</button> : null}
          </section>
        )}
        {error ? <p role="alert" className="mt-4 rounded-xl border border-vx-danger/40 bg-vx-danger/10 p-3 text-sm text-vx-danger">{error}</p> : null}
      </section>
    </div>
  );
}
