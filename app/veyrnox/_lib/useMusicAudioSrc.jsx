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

// A signed URL lasts 15 minutes. When the player reports an error (for example an
// expired link after the page sat open), sign again, at most once every 30 seconds.
const RESIGN_AFTER_MS = 30_000;

/** @param {string | null | undefined} audioUrl  @returns {{ url: string | undefined, refresh: () => void, failed: boolean }} */
export function useMusicAudioSrc(audioUrl) {
  const path = privateMusicAssetPath(audioUrl);
  const [signed, setSigned] = useState({ path: null, url: undefined, at: 0 });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    let live = true;
    gatewayFetch(path)
      .then((asset) => { if (live && typeof asset?.url === 'string') setSigned({ path, url: asset.url, at: Date.now() }); })
      .catch(() => { if (live) setSigned({ path, url: undefined, at: Date.now() }); });
    return () => { live = false; };
  }, [path, attempt]);
  const refresh = () => { if (path && Date.now() - signed.at >= RESIGN_AFTER_MS) setAttempt((n) => n + 1); };
  const failed = Boolean(path) && signed.path === path && !signed.url;
  if (!audioUrl) return { url: undefined, refresh, failed };
  if (!path) return { url: audioUrl, refresh, failed };
  return { url: signed.path === path ? signed.url : undefined, refresh, failed };
}

/** An <audio> for a Music audio_url; keeps a #t= media fragment on the signed URL. With `controls` it draws the shared audio bar instead of the browser's own controls. */
export const MusicPrivateAudio = forwardRef(function MusicPrivateAudio({ src, onSignError, onError, onPlay, onPause, onEnded, controls, controlsList: _controlsList, className, ...props }, forwardedRef) {
  const id = useId();
  const localRef = useRef(null);
  const wrapper = useRef(null);
  const [node, setNode] = useState(null);
  const [base, fragment] = typeof src === 'string' ? [src.split('#')[0], src.includes('#') ? src.slice(src.indexOf('#')) : ''] : [src, ''];
  const { url, refresh, failed } = useMusicAudioSrc(base);
  const signError = useRef(onSignError);
  useEffect(() => { signError.current = onSignError; });
  useEffect(() => { if (failed) signError.current?.(); }, [failed]);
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
  const audio = <audio {...props} ref={ref} className={controls ? undefined : className} src={url ? `${url}${fragment}` : undefined}
    onPlay={(event) => { claimAudioFocus(id, () => localRef.current?.pause()); onPlay?.(event); }}
    onPause={(event) => { releaseAudioFocus(id); onPause?.(event); }}
    onEnded={(event) => { releaseAudioFocus(id); onEnded?.(event); }}
    onError={(event) => { refresh(); onError?.(event); }} />;
  if (!controls) return audio;
  return <div ref={wrapper} className={stripHeightClasses(className)} data-vx-audio="">{audio}<AudioBar audio={node} variant="inline" /></div>;
});
