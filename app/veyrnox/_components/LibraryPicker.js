'use client';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { gatewayFetch } from '../_lib/gateway';
import { VideoPeek } from './VideoPeek';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';
import { waitForStepUp } from '../../lib/mfaStepUpWait';
import { jobsPagePath } from '../../../lib/jobListCursor';
import { kindOfRow } from '../_lib/libraryFilter';
import { overMaxSide } from '../_lib/libraryPickerLimits.mjs';
import { fromFallback } from '../_lib/useCatalog';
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

// The list goes on to older pages by itself when a page has nothing to show, up to this many at once.
const PAGES = 4;
// Files whose format was not recognised are stored without a usable type (packages/adapters/r2Copy.js).
// No tool can use one: the server refuses the stored type before it reads the file (lib/resolveSource.js).
const UNTYPED = ['', 'application/octet-stream'];

// One slow answer must not hold the whole list, so each request has a limit.
async function timedFetch(path) {
  const stop = new AbortController();
  let timer;
  try {
    return await Promise.race([
      // The last argument: do not wait for the two-step code in there, where it would use up the limit.
      gatewayFetch(path, { signal: stop.signal }, false, undefined, true),
      new Promise((_, reject) => {
        timer = setTimeout(() => { reject(Object.assign(new Error('library_timeout'), { timedOut: true })); stop.abort(); }, REQUEST_LIMIT_MS);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

// The time a person takes to enter the two-step code is not the file's fault: wait for it here, then ask once more.
async function limitedFetch(path, closed) {
  try { return await timedFetch(path); } catch (e) {
    if (e?.code !== 'mfa_required') throw e;
    try { await waitForStepUp({ signal: closed }); } catch { throw e; }
    return timedFetch(path);
  }
}

const SIGN_IN = 'signIn';
// Never changed in place: an update copies it (new Set(prev).add(id)).
const NONE_TOO_LARGE = new Set();
const signedOut = (e) => e?.status === 401 || e?.code === 'mfa_required';

export function LibraryPicker({ onPick, onClose, kind = 'image', sourceLabel, mimeTypes, maxSide }) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState(null);
  const tooLargeText = maxSide ? t('public.LibraryPicker.tooLarge', { max: new Intl.NumberFormat(localeTag(locale || 'en')).format(maxSide) }) : '';
  const [error, setError] = useState(null); // 'signIn', 'library' (the list failed) or 'files' (a file failed)
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [leftOut, setLeftOut] = useState(false);
  // Images over the tool's side limit stay in view but cannot be picked, with the reason on the tile (UAT L-2).
  // Declared after the others: tests read the picker's state by hook order.
  const [tooLarge, setTooLarge] = useState(NONE_TOO_LARGE);
  const loadRef = useRef(null);
  const closeRef = useRef(null);
  const moreRef = useRef(null);
  const filesRef = useRef(null);
  const focusNext = useRef(null);
  const actor = useSyncExternalStore(onSessionChange, getStoredUserId, () => null);
  const { prefix, noun: nounKey, plural: pluralKey } = KINDS[kind] || KINDS.image;
  const noun = tOr(t, `public.library.${nounKey}`, nounKey);
  const plural = pluralKey === 'audioFiles' ? t("public.LibraryPicker.audioFiles") : tOr(t, `public.library.${pluralKey}`, pluralKey);
  const allowed = Array.isArray(mimeTypes) ? mimeTypes.join(',') : '';

  useEffect(() => {
    let cancelled = false;
    const closed = new AbortController();
    let busy = false, started = false, cursor = null;
    const queue = [], failedOnce = new Set(), shownIds = new Set();
    setItems(null); setHasMore(false); setError(null); setLoading(false); setLeftOut(false);
    const wanted = KINDS[kind] ? kind : 'image';
    const nextPage = async () => {
      const page = await limitedFetch(started ? jobsPagePath(cursor, 48) : '/jobs?limit=48', closed.signal);
      if (!Array.isArray(page.jobs) || (cursor && page.next && jobsPagePath(cursor) === jobsPagePath(page.next))) throw new Error('invalid_page');
      queue.push(...page.jobs.filter((j) => j.state === 'succeeded' && j.has_asset && !j.held && !j.music_song?.trashed
        && (!j.output_kind || j.output_kind === wanted)));
      cursor = page.next || null; started = true;
    };
    // A failed file is either left out for good, or goes back in the queue and stops the round with Retry.
    const fileFailed = (j, e) => {
      if (signedOut(e)) { queue.unshift(j); throw e; }
      if ([403, 404].includes(e?.status)) return;
      if (!e?.timedOut && !(e?.status >= 500)) { queue.unshift(j); throw e; } // offline or too many requests: not this file's fault
      if (failedOnce.has(j.job_id)) { setLeftOut(true); return; }
      failedOnce.add(j.job_id); queue.push(j); // asked for last next time
      throw e;
    };
    const load = async () => {
      if (busy || cancelled) return;
      if (!actor) { setError(SIGN_IN); return; }
      busy = true; setLoading(true);
      let problem = null, reading = 'library', firstNew = null;
      try {
        let found = 0, checked = 0, pages = 0;
        while (!cancelled && found < SHOWN && checked < SHOWN * 2) {
          if (!queue.length) {
            if (found || pages === PAGES || (started && !cursor)) break;
            pages += 1; reading = 'library';
            await nextPage();
            continue;
          }
          const j = queue.shift();
          checked += 1; reading = 'files';
          let a;
          try { a = await limitedFetch(`/jobs/${j.job_id}/asset`, closed.signal); } catch (e) { if (cancelled) return; fileFailed(j, e); continue; }
          const mimeType = String(a.mime_type ?? '');
          if (cancelled) return;
          if (UNTYPED.includes(mimeType)) {
            const made = kindOfRow(j, fromFallback());
            if (!made || made === wanted) setLeftOut(true);
            continue;
          }
          if (!mimeType.startsWith(prefix) || (allowed && !allowed.split(',').includes(mimeType))) continue;
          found += 1;
          if (!shownIds.has(j.job_id)) { shownIds.add(j.job_id); firstNew ??= j.job_id; }
          const item = { id: j.job_id, url: a.url, mimeType, label: j.label || t('public.library.label', { type: noun }) };
          setItems((prev) => [...new Map([...(prev || []), item].map((row) => [row.id, row])).values()]);
        }
        if (!cancelled) setItems((prev) => prev || []);
      } catch (e) {
        problem = signedOut(e) ? SIGN_IN : reading;
      } finally {
        busy = false;
        if (!cancelled) {
          const more = queue.length > 0 || !!cursor;
          // The button goes away when nothing is left to ask for. The focus moves on with the next draw.
          if (!more && !problem && moreRef.current && document.activeElement === moreRef.current) focusNext.current = { id: firstNew };
          setHasMore(more); setError(problem); setLoading(false);
        }
      }
    };
    loadRef.current = load; load();
    return () => { cancelled = true; closed.abort(); loadRef.current = null; focusNext.current = null; };
  }, [kind, prefix, noun, allowed, actor, t]);

  // Keep the person's place: the first new file, else the last file, else Close.
  useLayoutEffect(() => {
    if (!focusNext.current || loading) return;
    const at = (items || []).findIndex((it) => it.id === focusNext.current.id);
    focusNext.current = null;
    ([...(filesRef.current?.children || [])].at(at) || closeRef.current)?.focus();
  }, [items, loading]);

  return (
    <Modal onCancel={onClose} initialFocusRef={closeRef} aria-label={t('public.library.choose', { type: sourceLabel ? t.label(sourceLabel) : noun })}
      className="items-center justify-center p-4">
      <div className="w-full max-w-[720px] max-h-[80dvh] overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-5"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-vx-fg-muted">{sourceLabel ? t('public.library.from', { type: t.label(sourceLabel) }) : t("public.LibraryPicker.fromYourLibrary")}</h2>
          <button type="button" ref={closeRef} onClick={onClose} aria-label={t("authGate.close")}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-vx-fg-muted hover:text-vx-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="close" /></button>
        </div>
        {items && items.length === 0 && !error && !loading && !leftOut && <p className="mt-4 text-sm text-vx-fg-muted">{hasMore ? t('public.library.noMatch', { type: plural }) : t('public.library.empty', { type: plural })}</p>}
        {items && items.length > 0 && (
          <div ref={filesRef} className="mt-4 grid grid-cols-3 sm:grid-cols-4 gap-2">
            {items.map((it) => {
              const blocked = tooLarge.has(it.id);
              const name = blocked ? `${it.label}. ${tooLargeText}` : it.label;
              return (
              <button key={it.id} type="button" onClick={() => { if (!blocked) onPick(it); }} title={name} aria-label={name} aria-disabled={blocked || undefined}
                data-testid="library-picker-item"
                className="relative aspect-square overflow-hidden rounded-lg border border-vx-border hover:border-vx-accent focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent aria-disabled:cursor-not-allowed aria-disabled:hover:border-vx-border">
                {kind === 'video'
                  ? <VideoPeek src={it.url} className="h-full w-full object-cover" />
                  : kind === 'audio' ? <span className="p-2 text-xs"><Icon name="music" size={14} className="me-1 inline-block align-[-2px]" />{it.label}</span> : <img loading="lazy" decoding="async" src={it.url} alt="" className={`h-full w-full object-cover ${blocked ? 'opacity-40' : ''}`}
                    onLoad={maxSide ? (e) => { if (overMaxSide(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight, maxSide)) setTooLarge((prev) => (prev.has(it.id) ? prev : new Set(prev).add(it.id))); } : undefined} />}
                {blocked && <span aria-hidden="true" data-testid="library-picker-too-large" className="absolute inset-x-0 bottom-0 bg-black/70 p-1 text-[11px] leading-tight text-white">{tooLargeText}</span>}
              </button>
              );
            })}
          </div>
        )}
        {!error && !hasMore && (items == null || loading) && <p role="status" className="mt-4 text-sm text-vx-fg-muted">{t('public.library.loading', { type: plural })}</p>}
        {leftOut && <p role="status" className="mt-4 text-sm text-vx-fg-muted">{t("public.LibraryPicker.someFilesLeftOut")}</p>}
        {error && !loading && <div role="alert" className="mt-4 text-sm text-vx-danger">
          {error === SIGN_IN && <p>{t("public.LibraryPicker.signIn")}</p>}
          {error === 'files' && <p>{t("public.LibraryPicker.someFilesDidNotLoad")}</p>}
          {error === 'library' && <p>{t("public.LibraryPicker.yourLibraryCouldNotBeLoaded")}</p>}
        </div>}
        {actor && (hasMore || error) && <button type="button" ref={moreRef} aria-disabled={loading} aria-busy={loading} onClick={() => loadRef.current?.()}
          className="mt-4 min-h-11 rounded-full border border-vx-border px-4 py-2 text-sm font-bold text-vx-fg hover:border-vx-accent aria-disabled:opacity-50">
          {loading ? t("public.LibraryPicker.loadingOlder") : error ? t("public.LibraryPicker.retryLibrary") : t('public.library.older', { type: plural })}
        </button>}
      </div>
    </Modal>
  );
}
