'use client';
import { localeTag } from '../../../../../lib/i18n/locales.mjs';
import { rich } from '../../../../../lib/i18n/rich';
import { tOr } from '../../../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../../../components/I18nProvider.jsx';

import Link from 'next/link';
import Script from 'next/script';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '../../../_components/Button';
import { getSession, onSessionChange } from '../../../../lib/authClient';
import { gatewayFetch } from '../../../_lib/gateway';
import { createWatchCoverage } from '../../../../../lib/cinema/watchCoverage';
import { createPlaybackMeter } from '../../../../../lib/cinema/playbackMeter';
import { editorialEpisodeContext, youtubeEmbedUrl } from '../../editorialSeries';

const identity = () => getSession()?.user?.id || '';
const noIdentity = () => '';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CUSTOMER_CODE = /^[a-z0-9]{1,64}$/;
const HEARTBEAT_SECONDS = 30;
// A playback token lives 15 minutes; ask for the next one before it lapses.
const RENEW_BEFORE_MS = 3 * 60 * 1000;

/**
 * Plays one title through Cloudflare Stream's player. The page mints a signed
 * playback token from /api/v1/cinema/play (only an entitled viewer gets one),
 * renews it during active playback, and meters visible playback with Stream
 * media events rather than the time the watch page is open. The server records
 * those for Cinema Pass viewing and, with the monthly ceiling on, free titles.
 */
function localizedYoutubeSource(url, locale) {
  if (!url) return null;
  const source = new URL(url);
  source.searchParams.set('hl', localeTag(locale, 'en'));
  return source.toString();
}

export function Player({ id, titleId = null, seriesSlug = null }) {
  const { t, href: localize, locale } = useI18n();

  const episodeContext = editorialEpisodeContext(seriesSlug, id);
  const series = episodeContext?.series || null;
  const episode = episodeContext?.episode || null;
  const nextEpisode = episodeContext?.nextEpisode || null;
  const externalUrl = youtubeEmbedUrl(episode?.playback);
  // YouTube's documented hl parameter selects controls, not catalog/caption text.
  const externalSrc = localizedYoutubeSource(externalUrl, locale);
  const account = useSyncExternalStore(onSessionChange, identity, noIdentity);
  const [state, setState] = useState('loading');
  const [src, setSrc] = useState('');
  const [reason, setReason] = useState('');
  const frame = useRef(null);
  const stream = useRef(null);
  const renewal = useRef(null);
  const resume = useRef(null);
  const watchSession = useRef(null);
  const [scriptNonce, setScriptNonce] = useState('');
  const [sdkReady, setSdkReady] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    // Client navigation has a new server nonce but retains the current document
    // policy. Use the nonce already attached to its trusted framework scripts.
    setScriptNonce(document.querySelector('script[nonce]')?.nonce || '');
  }, []);

  useEffect(() => {
    let active = true;
    watchSession.current=null;
    setSrc(''); setReason(''); setState('loading');
    if (externalSrc) { setState('external'); return undefined; }
    if (!UUID.test(id)) { setState('missing'); return undefined; }
    if (!account) { setState('signin'); return undefined; }
    if (!sdkReady) return undefined;
    let minting = false;
    let expires = 0;
    const mint = async () => {
      if (minting) return;
      minting = true;
      try {
        const r = await gatewayFetch('/cinema/play', { method: 'POST', body: JSON.stringify({ content_id: id }) });
        if (!active) return;
        if (!CUSTOMER_CODE.test(r.customer_code || '') || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(r.token || '')) { setState('error'); return; }
        watchSession.current = UUID.test(r.watch_session_id || '') ? r.watch_session_id : null;
        expires = Date.parse(r.expires_at);
        if (!Number.isFinite(expires)) { setState('error'); return; }
        if (stream.current) resume.current = { time: stream.current.currentTime, playing: !stream.current.paused && !stream.current.ended };
        // Only Stream's own host, built from the server's customer code and token, ever reaches the frame.
        setSrc(`https://customer-${r.customer_code}.cloudflarestream.com/${r.token}/iframe?preload=true`);
        setState('playing');
      } catch (err) {
        if (!active) return;
        setReason(err?.code === 'locked' ? (['free_ceiling', 'pass_ceiling'].includes(err?.body?.reason) ? err.body.reason : 'locked') : err?.code === 'not_ready' ? 'not_ready' : err?.code === 'content_not_found' ? 'missing' : err?.status === 503 ? 'closed' : 'error');
        setState('blocked');
      } finally { minting = false; }
    };
    mint();
    renewal.current = () => { if (Date.now() >= expires - RENEW_BEFORE_MS) void mint(); };
    return () => { active = false; renewal.current = null; resume.current = null; };
  }, [id, account, sdkReady, externalSrc, retry]);

  useEffect(() => {
    if (state !== 'playing' || !src || !sdkReady || !frame.current) return undefined;
    let active = true;
    const player = window.Stream(frame.current);
    stream.current = player;
    const meter = createPlaybackMeter();
    const coverage = createWatchCoverage();
    let audienceSending = false, pendingAudience = null;
    const sample = () => coverage.sample(player.currentTime, meter.isPlaying() && !player.paused && !player.ended && !player.seeking);
    const flushAudience = () => {
      if (!active || audienceSending || !watchSession.current) return;
      sample();
      if (!pendingAudience) { const data=coverage.take(); if(data) pendingAudience={key:crypto.randomUUID(),body:JSON.stringify({action:'watch',session_id:watchSession.current,...data})}; }
      if(!pendingAudience)return;
      const attempt=pendingAudience;audienceSending=true;
      gatewayFetch('/cinema/audience',{method:'POST',body:attempt.body,headers:{'idempotency-key':attempt.key}})
        .then(()=>{if(pendingAudience===attempt)pendingAudience=null;})
        .catch(e=>{if([400,402,403,404,409].includes(e?.status)&&pendingAudience===attempt)pendingAudience=null;})
        .finally(()=>{audienceSending=false;});
    };
    meter.setVisible(document.visibilityState === 'visible');
    let sending = false;
    const flush = () => {
      flushAudience();
      if (!active || sending) return;
      const seconds = meter.takeSeconds();
      if (!seconds) return;
      sending = true;
      gatewayFetch('/cinema/play/heartbeat', { method: 'POST', body: JSON.stringify({ content_id: id, seconds }) })
        .then((h) => { if (active && ['pass_ceiling', 'free_ceiling'].includes(h.reason)) { setReason(h.reason); setState('blocked'); } })
        .catch(() => { /* a missed heartbeat is not an error the viewer can act on */ })
        .finally(() => { sending = false; });
    };
    const started = () => {
      if (document.visibilityState !== 'visible') { player.pause(); return; }
      meter.setPlaying(true); renewal.current?.();
    };
    const stopped = () => { sample(); coverage.reset(); meter.setPlaying(false); flush(); };
    const visibility = () => {
      const visible = document.visibilityState === 'visible';
      meter.setVisible(visible);
      // Hidden playback still costs Stream delivery even without a heartbeat.
      if (!visible) { player.pause(); flush(); }
    };
    const loaded = () => {
      const prior = resume.current;
      resume.current = null;
      if (!prior) return;
      player.currentTime = prior.time;
      if (prior.playing) void player.play().catch(() => { /* the viewer can press Play */ });
    };
    player.addEventListener('play', () => { if (document.visibilityState === 'visible') renewal.current?.(); });
    player.addEventListener('playing', started);
    for (const event of ['pause', 'ended', 'waiting', 'seeking', 'error', 'abort', 'emptied']) player.addEventListener(event, stopped);
    player.addEventListener('loadedmetadata', loaded);
    player.addEventListener('timeupdate', sample);
    document.addEventListener('visibilitychange', visibility);
    const timer = setInterval(() => {
      if (player.paused || player.ended || player.seeking) meter.setPlaying(false);
      flush();
      if (meter.isPlaying()) renewal.current?.();
    }, HEARTBEAT_SECONDS * 1000);
    return () => {
      // Do not leave a watch-page interval behind on block, account switch or navigation.
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
      player.destroy();
      if (stream.current === player) stream.current = null;
    };
  }, [id, account, src, state, sdkReady]);

  const back = <p className="mt-6 text-sm">{series ? <><Link href={localize(`/social-cinema/series/${series.slug}`)} className="underline">{t('cinema.backTitle', { title: series.title })}</Link> · </> : UUID.test(titleId || '') && <><Link href={localize(`/social-cinema/title/${titleId}`)} className="underline">{t("cinema.player.backToTheTitle")}</Link> · </>}<Link href={localize("/social-cinema")} className="underline">{t("label.Social Cinema")}</Link></p>;
  const copy = { locked: t("cinema.player.thisEpisodeIsLockedUnlockIt"), not_ready: t("cinema.player.thisVideoIsStillBeingPrepared"), missing: t("cinema.titlePage.thisTitleIsNotAvailable"), closed: t("cinema.discovery.socialCinemaViewingIsNotOpen"), pass_ceiling: t("cinema.player.yourCinemaPassHasReachedIts"), free_ceiling: t("cinema.player.youHaveReachedTheFreeViewing"), error: t("cinema.player.playbackIsUnavailableRightNowTry") };

  return <>{!externalSrc && scriptNonce && account && <Script src="https://embed.cloudflarestream.com/embed/sdk.latest.js" nonce={scriptNonce || undefined} onReady={() => setSdkReady(typeof window.Stream === 'function')} onError={() => setState('error')} />}
  <div className="mx-auto max-w-[1300px] px-4 py-8 pb-40 sm:px-6 sm:pb-32"><div className="max-w-[952px]">
    {episode && <header className="mb-6"><p className="font-vx-mono text-xs tracking-widest text-vx-accent uppercase">{series.title} · {t('cinema.title.position', { season: series.season, episode: episode.position })}</p><h1 className="mt-2 text-2xl font-extrabold wrap-break-word">{episode.title}</h1></header>}
    {state === 'external' ? <div className="aspect-video w-full overflow-hidden rounded-2xl border border-vx-border bg-black">
      <iframe title={t('cinema.player.youtube', { title: episode.title })} src={externalSrc} allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen className="h-full w-full" />
    </div> : state === 'playing' ? <div className="aspect-[9/16] w-full max-w-[420px] overflow-hidden rounded-2xl border border-vx-border bg-black mx-auto sm:aspect-video sm:max-w-none">
      <iframe ref={frame} title={t("cinema.player.nowPlaying")} src={src} allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture" allowFullScreen className="h-full w-full" />
    </div> : state === 'loading' ? <p role="status" className="text-vx-fg-muted">{t("cinema.player.preparingPlayback")}</p>
      : state === 'signin' ? <div><p className="mb-4 text-vx-fg-body">{t("cinema.player.signInToWatch")}</p><Button onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>{t("oauth.signIn")}</Button></div>
        : state === 'blocked' && reason === 'error' ? <div><p role="status">{copy.error}</p><Button className="mt-4" onClick={() => setRetry((value) => value + 1)}>{tOr(t, 'cinema.player.retryPlayback', 'Retry playback')}</Button></div>
          : <p role="status">{copy[state === 'blocked' ? reason : state] || copy.error}</p>}
    {state === 'external' && <p className="mt-3 text-xs text-vx-fg-muted">{rich(t('cinema.player.rights'), { creator: <a href={localize(series.creator.url)} target="_blank" rel="noreferrer" className="underline">{series.creator.name}</a> })}</p>}
    {nextEpisode && <Link href={localize(`/social-cinema/watch/${nextEpisode.id}?series=${series.slug}`)} className="mt-6 inline-flex rounded-full bg-vx-accent px-5 py-3 text-sm font-bold text-vx-accent-ink">{t('cinema.player.next', { title: nextEpisode.title })}</Link>}
    {back}
  </div></div></>;
}
