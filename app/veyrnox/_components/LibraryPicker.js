'use client';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { gatewayFetch } from '../_lib/gateway';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';
import { jobsPagePath } from '../../../lib/jobListCursor';
import { Modal } from './Modal';
import { Icon } from './Icon';

// "From library": a recent finished image (or, with kind="video", video) of the
// caller's own, used without downloading and re-uploading it. The studio and
// chat send a job id as `source_assets`; the Cinema creator workspace sends it
// to /cinema/uploads/from-library. The gateway checks ownership (get_user_asset)
// and the bytes on its side, as it does an upload (lib/resolveSource.js).

// Each preview costs one asset-link request (120 a minute, 0110).
const SHOWN = 12;
const REQUEST_LIMIT_MS = 15_000;
const KINDS = ({
  image: { prefix: 'image/', noun: 'image', plural: 'images' },
  video: { prefix: 'video/', noun: 'video', plural: 'videos' },
  audio: { prefix: 'audio/', noun: 'audio', plural: 'audioFiles' },
});

// One slow answer must not hold the whole list, so each request has a limit.
async function limitedFetch(path) {
  const stop = new AbortController();
  let timer;
  try {
    return await Promise.race([
      gatewayFetch(path, { signal: stop.signal }),
      new Promise((_, reject) => {
        timer = setTimeout(() => { reject(Object.assign(new Error('library_timeout'), { timedOut: true })); stop.abort(); }, REQUEST_LIMIT_MS);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

export function LibraryPicker({ onPick, onClose, kind = 'image', sourceLabel, mimeTypes }) {
  const { t } = useI18n();
  const [items, setItems] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const loadRef = useRef(null);
  const closeRef = useRef(null);
  const actor = useSyncExternalStore(onSessionChange, getStoredUserId, () => null);
  const { prefix, noun: nounKey, plural: pluralKey } = KINDS[kind] || KINDS.image;
  const noun = tOr(t, `public.library.${nounKey}`, nounKey);
  const plural = pluralKey === 'audioFiles' ? t("public.LibraryPicker.audioFiles") : tOr(t, `public.library.${pluralKey}`, pluralKey);
  const allowed = Array.isArray(mimeTypes) ? mimeTypes.join(',') : '';

  useEffect(() => {
    let cancelled = false;
    let busy = false, started = false, cursor = null;
    const queue = [];
    setItems(null); setHasMore(false); setError(false); setLoading(false);
    const wanted = KINDS[kind] ? kind : 'image';
    const load = async () => {
      if (busy || cancelled) return;
      if (!actor) { setError(true); return; }
      busy = true; setLoading(true); setError(false);
      try {
        if (!started || (!queue.length && cursor)) {
          const page = await limitedFetch(started ? jobsPagePath(cursor, 48) : '/jobs?limit=48');
          if (cancelled) return;
          if (!Array.isArray(page.jobs) || (cursor && page.next && jobsPagePath(cursor) === jobsPagePath(page.next))) throw new Error('invalid_page');
          queue.push(...page.jobs.filter((j) => j.state === 'succeeded' && j.has_asset && !j.held
            && (!j.output_kind || j.output_kind === wanted)));
          cursor = page.next || null; started = true;
        }
        let found = 0;
        let checked = 0;
        while (queue.length && found < SHOWN && checked++ < SHOWN * 2 && !cancelled) {
          const j = queue.shift();
          try {
            const a = await limitedFetch(`/jobs/${j.job_id}/asset`);
            if (cancelled) return;
            const mimeType = String(a.mime_type);
            if (mimeType.startsWith(prefix) && (!allowed || allowed.split(',').includes(mimeType))) {
              found += 1;
              const item = { id: j.job_id, url: a.url, mimeType, label: j.label || t('public.library.label', { type: noun }) };
              setItems((prev) => [...new Map([...(prev || []), item].map((row) => [row.id, row])).values()]);
            }
          } catch (e) {
            // Too slow: show Retry, and ask for this one last next time.
            if (e?.timedOut) { queue.push(j); throw e; }
            /* expired or unreadable: leave it out */
          }
        }
        if (!cancelled) {
          setItems((prev) => prev || []);
          setHasMore(queue.length > 0 || !!cursor);
        }
      } catch {
        if (!cancelled) setError(true);
      } finally {
        busy = false;
        if (!cancelled) setLoading(false);
      }
    };
    loadRef.current = load; load();
    return () => { cancelled = true; loadRef.current = null; };
  }, [kind, prefix, noun, allowed, actor, t]);

  return (
    <Modal onCancel={onClose} initialFocusRef={closeRef} aria-label={t('public.library.choose', { type: sourceLabel ? t.label(sourceLabel) : noun })}
      className="items-center justify-center p-4">
      <div className="w-full max-w-[720px] max-h-[80dvh] overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-5"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-vx-mono text-[11px] tracking-[0.14em] text-vx-fg-muted">{sourceLabel ? t('public.library.from', { type: t.label(sourceLabel) }) : t("public.LibraryPicker.fromYourLibrary")}</h2>
          <button type="button" ref={closeRef} onClick={onClose} aria-label={t("authGate.close")}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-vx-fg-muted hover:text-vx-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="close" /></button>
        </div>
        {error && <p role="alert" className="mt-4 text-sm text-vx-danger">{t("public.LibraryPicker.yourLibraryCouldNotBeLoaded")}</p>}
        {!error && (items == null || (loading && !hasMore)) && <p role="status" className="mt-4 text-sm text-vx-fg-muted">{t('public.library.loading', { type: plural })}</p>}
        {items && items.length === 0 && <p className="mt-4 text-sm text-vx-fg-muted">{hasMore ? t('public.library.noMatch', { type: plural }) : t('public.library.empty', { type: plural })}</p>}
        {items && items.length > 0 && (
          <div className="mt-4 grid grid-cols-3 sm:grid-cols-4 gap-2">
            {items.map((it) => (
              <button key={it.id} type="button" onClick={() => onPick(it)} title={it.label} aria-label={it.label}
                className="aspect-square overflow-hidden rounded-lg border border-vx-border hover:border-vx-accent focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent">
                {kind === 'video'
                  ? <video src={it.url} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} className="h-full w-full object-cover" />
                  : kind === 'audio' ? <span className="p-2 text-xs"><Icon name="music" size={14} className="me-1 inline-block align-[-2px]" />{it.label}</span> : <img loading="lazy" decoding="async" src={it.url} alt="" className="h-full w-full object-cover" />}
              </button>
            ))}
          </div>
        )}
        {(hasMore || error) && <button type="button" disabled={loading} aria-busy={loading} onClick={() => loadRef.current?.()}
          className="mt-4 rounded-full border border-vx-border px-4 py-2 text-sm font-bold text-vx-fg hover:border-vx-accent disabled:opacity-50">
          {loading ? t("public.LibraryPicker.loadingOlder") : error ? t("public.LibraryPicker.retryLibrary") : t('public.library.older', { type: plural })}
        </button>}
      </div>
    </Modal>
  );
}
