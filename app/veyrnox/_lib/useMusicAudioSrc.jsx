'use client';

import { forwardRef, useCallback, useEffect, useId, useRef, useState } from 'react';
import { AudioBar } from '../_components/AudioBar';
import { stripHeightClasses } from './audioBarRules.mjs';
import { gatewayFetch } from './gateway';
import { claimAudioFocus, releaseAudioFocus } from './audioFocus';

// A private Music version's audio_url is the account-checked JSON route
// /api/v1/jobs/:id/asset. That route needs the Bearer token, which an <audio>
// element cannot send, and it answers with { url } rather than audio, so using it
// as a src never played. This asks the route for the short-lived signed URL and
// hands that to the player instead. A song's second take is served the same way.

const PRIVATE_ASSET = /^\/api\/v1(\/jobs\/[0-9a-f-]{36}\/asset|\/music\/songs\/[0-9a-f-]{36}\/takes\/second|\/music\/videos\/song\?source_id=[0-9a-f-]{36})$/i;

/** The gateway path to sign for a private Music audio_url, or null when it is already playable. */
export function privateMusicAssetPath(audioUrl) {
  const match = typeof audioUrl === 'string' ? PRIVATE_ASSET.exec(audioUrl) : null;
  return match ? match[1] : null;
}

// A signed URL lasts 15 minutes. Keep a short-lived in-memory cache (10 min)
// and deduplicate concurrent requests for the same path so list views do not
// trigger rate-limiting bursts. When the player reports an error (for example
// an expired link after the page sat open), sign again, at most once every 30s.
const RESIGN_AFTER_MS = 30_000;
const CACHE_TTL_MS = 10 * 60_000;
const signedCache = new Map();
const inFlight = new Map();

function readCachedUrl(path) {
  const entry = signedCache.get(path);
  if (!entry) return undefined;
  if (Date.now() - entry.at >= CACHE_TTL_MS) { signedCache.delete(path); return undefined; }
  return entry.url;
}

function fetchSignedUrl(path, force = false) {
  if (force) signedCache.delete(path);
  const cached = !force && readCachedUrl(path);
  if (cached) return Promise.resolve(cached);
  if (!force && inFlight.has(path)) return inFlight.get(path);
  const promise = gatewayFetch(path)
    .then((asset) => {
      const url = typeof asset?.url === 'string' ? asset.url : undefined;
      if (url) signedCache.set(path, { url, at: Date.now() });
      return url;
    })
    .finally(() => { if (inFlight.get(path) === promise) inFlight.delete(path); });
  inFlight.set(path, promise);
  return promise;
}

/** @param {string | null | undefined} audioUrl  @param {{ lazy?: boolean }} [options]  @returns {{ url: string | undefined, refresh: () => void, failed: boolean, activate: () => void }} */
export function useMusicAudioSrc(audioUrl, { lazy = false } = {}) {
  const path = privateMusicAssetPath(audioUrl);
  const cached = path ? readCachedUrl(path) : undefined;
  const [activatedFor, setActivatedFor] = useState(null);
  const [signed, setSigned] = useState(() => (path && cached ? { path, url: cached, at: Date.now() } : { path: null, url: undefined, at: 0 }));
  const [attempt, setAttempt] = useState(0);
  const shouldFetch = Boolean(path) && (!lazy || activatedFor === path || Boolean(cached) || attempt > 0);
  useEffect(() => {
    if (!shouldFetch || !path) return undefined;
    let live = true;
    fetchSignedUrl(path, attempt > 0)
      .then((url) => { if (live) setSigned({ path, url, at: Date.now() }); })
      .catch(() => { if (live) setSigned({ path, url: undefined, at: Date.now() }); });
    return () => { live = false; };
  }, [path, attempt, shouldFetch]);
  const activate = useCallback(() => { if (path) setActivatedFor(path); }, [path]);
  const refresh = () => { if (path && Date.now() - signed.at >= RESIGN_AFTER_MS) { signedCache.delete(path); setActivatedFor(path); setAttempt((n) => n + 1); } };
  const resolvedUrl = signed.path === path ? signed.url : cached;
  const failed = Boolean(path) && signed.path === path && !signed.url;
  if (!audioUrl) return { url: undefined, refresh, failed, activate };
  if (!path) return { url: audioUrl, refresh, failed, activate };
  return { url: resolvedUrl, refresh, failed, activate };
}

/** An <audio> for a Music audio_url; keeps a #t= media fragment on the signed URL. With `controls` it draws the shared audio bar instead of the browser's own controls. */
export const MusicPrivateAudio = forwardRef(function MusicPrivateAudio({ src, onSignError, onError, onPlay, onPause, onEnded, controls, controlsList: _controlsList, className, ...props }, forwardedRef) {
  const id = useId();
  const localRef = useRef(null);
  const wrapper = useRef(null);
  const playOnReady = useRef(false);
  const [node, setNode] = useState(null);
  const [base, fragment] = typeof src === 'string' ? [src.split('#')[0], src.includes('#') ? src.slice(src.indexOf('#')) : ''] : [src, ''];
  const lazy = Boolean(controls && props.preload === 'none' && !props.autoPlay);
  const { url, refresh, failed, activate } = useMusicAudioSrc(base, { lazy });
  const signError = useRef(onSignError);
  useEffect(() => { signError.current = onSignError; });
  useEffect(() => { if (failed) { playOnReady.current = false; signError.current?.(); } }, [failed]);
  useEffect(() => {
    if (url && playOnReady.current && localRef.current) {
      playOnReady.current = false;
      Promise.resolve(localRef.current.play?.()).catch(() => {});
    }
  }, [url]);
  useEffect(() => () => releaseAudioFocus(id), [id]);
  const ref = useCallback((element) => {
    localRef.current = element;
    if (controls) {
      setNode(element);
      // The bar replaces the native controls, so focus() on the element goes to its play button.
      if (element) element.focus = (options) => wrapper.current?.querySelector('button')?.focus(options);
    }
    if (typeof forwardedRef === 'function') forwardedRef(element);
    else if (forwardedRef) forwardedRef.current = element;
  }, [forwardedRef, controls]);
  const needsLazySign = Boolean(lazy && privateMusicAssetPath(base) && !url);
  const onPlayIntent = needsLazySign ? () => { playOnReady.current = true; activate(); } : undefined;
  const audio = <audio {...props} ref={ref} className={controls ? undefined : className} src={url ? `${url}${fragment}` : undefined}
    onPlay={(event) => { claimAudioFocus(id, () => localRef.current?.pause()); onPlay?.(event); }}
    onPause={(event) => { releaseAudioFocus(id); onPause?.(event); }}
    onEnded={(event) => { releaseAudioFocus(id); onEnded?.(event); }}
    onError={(event) => { refresh(); onError?.(event); }} />;
  if (!controls) return audio;
  return <div ref={wrapper} className={stripHeightClasses(className)} data-vx-audio="">{audio}<AudioBar audio={node} variant="inline" onPlayIntent={onPlayIntent} /></div>;
});
