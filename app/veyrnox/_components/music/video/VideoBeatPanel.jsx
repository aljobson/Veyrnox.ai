'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { privateMusicAssetPath } from '../../../_lib/useMusicAudioSrc';
import { analyzeBeats, chooseCuts } from '../../../_lib/music/video/beats.mjs';
import { alignCaptions } from '../../../_lib/music/video/captions.mjs';
import { CAPTION_STYLES } from '../../../_lib/music/video/cutsCaptions.mjs';
import { lyricLines, shotCount } from '../../../_lib/music/video/storyboard.mjs';
import { lyricTimingOffer, partWords } from '../../../_lib/music/video/lyricTiming.mjs';
import { SPEECH_PATH, pollSpeech, startSpeech } from '../../../_lib/speechCutClient.js';
import { fetchMediaBytes } from '../../../_lib/mediaFetch.js';
import { Icon } from '../../Icon';
import { useVideoText } from './VideoParts';

// Beat-synced cuts and lyric captions (musicVideoBeats, ADR-0381 amendments). Cuts run in this browser and cost nothing.
// Lyric timing is the paid speech analysis of the whole song: offered with its price, charged only on the person's
// press, once per song (a song already timed is reused free).
const CHIP = 'vx-press inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-sm font-bold text-vx-fg-body has-checked:border-vx-accent has-checked:text-vx-accent focus-within:outline-2 focus-within:outline-vx-accent';

async function partAudio(audioUrl, startMs, lengthSeconds, sampleRate) {
  const path = privateMusicAssetPath(audioUrl);
  const url = path ? (await gatewayFetch(path))?.url : audioUrl;
  if (typeof url !== 'string') throw new Error('no audio');
  const response = await fetchMediaBytes(url);
  if (!response.ok) throw new Error('no audio');
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const decoded = await new Offline(1, 1, sampleRate).decodeAudioData(await response.arrayBuffer());
  const frames = Math.round(lengthSeconds * sampleRate);
  const render = new Offline(1, frames, sampleRate);
  const source = render.createBufferSource();
  source.buffer = decoded;
  source.connect(render.destination);
  source.start(0, startMs / 1000, lengthSeconds);
  return (await render.startRendering()).getChannelData(0);
}

/** The part's beat grid, analysed in this browser. */
function usePartBeats(song, part) {
  const key = `${song.audioUrl}|${part.startMs}|${part.lengthSeconds}`;
  const [beats, setBeats] = useState({ key: null, value: null, state: 'idle' });
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      setBeats({ key, value: null, state: 'working' });
      partAudio(song.audioUrl, part.startMs, part.lengthSeconds, 22050)
        .then((samples) => { if (live) { const value = analyzeBeats(samples, 22050); setBeats({ key, value, state: value ? 'ready' : 'none' }); } })
        .catch(() => { if (live) setBeats({ key, value: null, state: 'failed' }); });
    }, 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [key, song.audioUrl, part.startMs, part.lengthSeconds]);
  return beats.key === key ? beats : { state: 'working' };
}

/**
 * The song's lyric timing. 'pricing' asks the preflight; an offer waits for the press unless it is free (already
 * timed); 'working' runs and polls one keyed charge; 'ready' holds the analysis. Nothing is charged without run().
 */
function useLyricTiming(song, wanted) {
  const [timing, setTiming] = useState({ state: 'idle' });
  const controller = useRef(null);
  const run = useCallback(async (credits) => {
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    const key = `mvlyrics-${song.jobId.replaceAll('-', '')}-${Date.now().toString(36)}`;
    setTiming((was) => ({ ...was, state: 'working' }));
    try {
      const started = await startSpeech(gatewayFetch, { jobId: song.jobId, duration: song.durationMs / 1000, key, credits, bestCut: true });
      const done = started.status === 'queued' ? await pollSpeech(gatewayFetch, key, { signal: abort.signal }) : started;
      if (abort.signal.aborted) return;
      if (done.status !== 'completed' || done.speech === false || !done.analysis) { setTiming({ state: 'failed', refunded: done.status === 'failed' }); return; }
      setTiming({ state: 'ready', analysis: done.analysis });
    } catch (error) {
      if (!abort.signal.aborted) setTiming({ state: 'failed', refunded: error?.body?.refunded === true });
    }
  }, [song.jobId, song.durationMs]);
  useEffect(() => {
    if (!wanted || !song.jobId) return undefined;
    let live = true;
    setTiming({ state: 'pricing' });
    gatewayFetch(`${SPEECH_PATH}/preflight`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sources: [{ type: 'job', jobId: song.jobId }] }) })
      .then((body) => {
        if (!live) return;
        const offer = lyricTimingOffer(body);
        if (!offer) { setTiming({ state: 'unavailable' }); return; }
        setTiming({ state: 'offer', offer });
        if (offer.cached) run(0);
      })
      .catch(() => { if (live) setTiming({ state: 'unavailable' }); });
    return () => { live = false; controller.current?.abort(); };
  }, [wanted, song.jobId, run]);
  return { ...timing, run };
}

/**
 * @param {{ song: {audioUrl: string, lyrics?: string|null}, part: {startMs: number, lengthSeconds: number}, shotSeconds: number,
 *   value: {cutsMs: number[]|null, captions: object[]|null, captionStyle: string|null},
 *   onChange: (value: {cutsMs: number[]|null, captions: object[]|null, captionStyle: string|null}) => void,
 *   choice: {cutsOn: boolean, wordsOn: boolean, style: string}, onChoice: (choice: {cutsOn: boolean, wordsOn: boolean, style: string}) => void,
 *   onShorten: (lengthSeconds: number) => void, speech?: boolean, oneScreen?: boolean }} props
 */
export function VideoBeatPanel({ song, part, shotSeconds, speech: served = false, value, onChange, choice, onChoice, onShorten, oneScreen = false }) {
  const { t } = useVideoText();
  // The on/off choices live with the page: this panel remounts for every part, and while a new part is analysed the
  // form briefly holds no captions, which must not read as the person turning lyrics off.
  const { cutsOn, wordsOn, style } = choice;
  const setCutsOn = (on) => onChoice({ ...choice, cutsOn: on });
  const setWordsOn = (on) => onChoice({ ...choice, wordsOn: on });
  const setStyle = (s) => onChoice({ ...choice, style: s });
  const lines = lyricLines(song.lyrics);
  // `served`: captions are offered (musicVideoCaptions). Without it the lyrics half is not shown and nothing is asked.
  const speech = served && Boolean(song.jobId);
  const beats = usePartBeats(song, part);
  const timing = useLyricTiming(song, wordsOn && lines.length > 0 && speech);
  const lengthMs = part.lengthSeconds * 1000;
  const shots = shotCount(part.lengthSeconds, shotSeconds);
  const noSlack = shots > 1 && part.lengthSeconds % shotSeconds === 0;
  const cuts = cutsOn && beats.state === 'ready' ? chooseCuts({ ...beats.value, lengthMs, shots, shotMs: shotSeconds * 1000 }) : null;
  const aligned = wordsOn && timing.state === 'ready' ? alignCaptions(lines, partWords(timing.analysis, part.startMs, lengthMs), lengthMs) : null;
  const next = { cutsMs: cuts, captions: aligned?.captions || null, captionStyle: aligned ? style : null };
  const sent = useRef(JSON.stringify(value));
  // The analysis finishes outside React; the form learns the result once per change, never on every render.
  useEffect(() => {
    const text = JSON.stringify(next);
    if (text !== sent.current) { sent.current = text; onChange(next); }
  });

  const cutsNote = shots < 2 ? null
    : noSlack ? t('app.music.video.beats.noSlack')
    : beats.state === 'working' ? t('app.music.video.beats.working')
    : beats.state === 'failed' ? t('app.music.video.beats.failed')
    : beats.state === 'none' || (cutsOn && !cuts) ? t('app.music.video.beats.none') : null;
  const wordsNote = !lines.length ? t('app.music.video.captions.noLyrics')
    : !speech ? t('app.music.video.captions.unsupported')
    : !wordsOn ? null
    : timing.state === 'pricing' ? t('app.music.video.captions.pricing')
    : timing.state === 'unavailable' ? t('app.music.video.captions.unavailable')
    : timing.state === 'offer' && !timing.offer.cached ? null
    : timing.state === 'working' || timing.state === 'offer' ? t('app.music.video.captions.working')
    : timing.state === 'failed' ? t(timing.refunded ? 'app.music.video.captions.refunded' : 'app.music.video.captions.failed')
    : !aligned ? t('app.music.video.captions.none')
    : t('app.music.video.captions.placed', { count: aligned.placed });

  return (
    <div data-testid="music-video-beats" className={`mt-4 grid gap-3 border-t border-vx-border pt-3 ${oneScreen ? '@md:grid-cols-2' : 'sm:grid-cols-2'}`}>
      <div>
        <label className={CHIP}>
          <Icon name="sparkle" size={20} />
          <span>{t('app.music.video.beats.title')}</span>
          <input type="checkbox" checked={cutsOn} disabled={shots < 2} onChange={(event) => setCutsOn(event.target.checked)} className="sr-only" />
        </label>
        <p className="mt-2 text-xs text-vx-fg-muted">{t('app.music.video.beats.help')}</p>
        {cutsNote ? <p role="status" className="mt-1 text-xs text-vx-fg-body">{cutsNote}</p> : null}
        {noSlack && cutsOn ? (
          <button type="button" onClick={() => onShorten(part.lengthSeconds - 1)} className="mt-2 inline-flex min-h-9 items-center rounded-lg border border-vx-border px-3 text-xs font-bold text-vx-fg-body hover:border-vx-accent hover:text-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent">
            {t('app.music.video.beats.shorten', { count: part.lengthSeconds - 1 })}
          </button>
        ) : null}
      </div>
      {served ? <div>
        <label className={CHIP}>
          <Icon name="captions" size={20} />
          <span>{t('app.music.video.captions.title')}</span>
          <input type="checkbox" checked={wordsOn} disabled={!lines.length || !speech} onChange={(event) => setWordsOn(event.target.checked)} className="sr-only" />
        </label>
        <p className="mt-2 text-xs text-vx-fg-muted">{t('app.music.video.captions.help')}</p>
        {wordsNote ? <p role="status" className="mt-1 text-xs text-vx-fg-body">{wordsNote}</p> : null}
        {wordsOn && timing.state === 'offer' && !timing.offer.cached ? (
          <button type="button" data-testid="music-video-lyric-timing" onClick={() => timing.run(timing.offer.credits)} className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-vx-accent px-3 text-sm font-bold text-vx-accent hover:bg-vx-accent/10 focus-visible:outline-2 focus-visible:outline-vx-accent">
            {t('app.music.video.captions.time', { credits: timing.offer.credits })}
          </button>
        ) : null}
        {wordsOn && aligned ? (
          <fieldset className="mt-2 flex flex-wrap items-center gap-2">
            <legend className="sr-only">{t('app.music.video.captions.style')}</legend>
            {CAPTION_STYLES.map((s) => (
              <label key={s} className={`${CHIP} min-h-9 text-xs`}>
                <input type="radio" name="video-caption-style" value={s} checked={style === s} onChange={() => setStyle(s)} className="sr-only" />
                {t(`app.music.video.captions.style.${s}`)}
              </label>
            ))}
          </fieldset>
        ) : null}
      </div> : null}
    </div>
  );
}
