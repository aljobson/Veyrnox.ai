'use client';

import { useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { privateMusicAssetPath } from '../../../_lib/useMusicAudioSrc';
import { analyzeBeats, chooseCuts } from '../../../_lib/music/video/beats.mjs';
import { alignCaptions, cueWords, recognitionSamples } from '../../../_lib/music/video/captions.mjs';
import { CAPTION_STYLES } from '../../../_lib/music/video/cutsCaptions.mjs';
import { lyricLines } from '../../../_lib/music/video/storyboard.mjs';
import { localSpeechAvailable, recognizeSpeechPCM } from '../../../_lib/editorSpeechRecognition.mjs';
import { SPEECH_LIMITS } from '../../../_lib/editorSpeechAudio.mjs';
import { MusicCreateIcon } from '../MusicCreateIcon';
import { useVideoText } from './VideoParts';

// Beat-synced cuts and lyric captions (musicVideoBeats, ADR-0381 amendment). Everything here runs in this browser
// on the chosen part: no model is paid for and nothing is sent until the quote. The price does not depend on it.
const SHOT_SECONDS = 8;
const CHIP = 'vx-press inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-sm font-bold text-vx-fg-body has-checked:border-vx-accent has-checked:text-vx-accent focus-within:outline-2 focus-within:outline-vx-accent';

async function partAudio(audioUrl, startMs, lengthSeconds, sampleRate) {
  const path = privateMusicAssetPath(audioUrl);
  const url = path ? (await gatewayFetch(path))?.url : audioUrl;
  if (typeof url !== 'string') throw new Error('no audio');
  const response = await fetch(url);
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

/** One part's analysis: the beat grid always, the lyric words only when asked for (it downloads a speech model). */
function usePartAnalysis(song, part, wantWords) {
  const key = `${song.audioUrl}|${part.startMs}|${part.lengthSeconds}`;
  const [beats, setBeats] = useState({ key: null, value: null, state: 'idle' });
  const [words, setWords] = useState({ key: null, value: null, state: 'idle' });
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
  // The words state is not a dependency: setting it to 'working' must not re-run this effect and abort the
  // recognition it just started (found in the browser check, 2026-12-06).
  useEffect(() => {
    if (!wantWords) return undefined;
    const controller = new AbortController();
    const live = () => !controller.signal.aborted;
    const timer = window.setTimeout(() => {
      setWords({ key, value: null, state: 'working' });
      partAudio(song.audioUrl, part.startMs, part.lengthSeconds, SPEECH_LIMITS.sampleRate)
        .then((samples) => recognizeSpeechPCM(recognitionSamples(samples, SPEECH_LIMITS.sampleRate), { signal: controller.signal }))
        .then((cues) => { if (live()) setWords({ key, value: cueWords(cues), state: 'ready' }); })
        .catch(() => { if (live()) setWords({ key, value: null, state: 'failed' }); });
    }, 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [wantWords, key, song.audioUrl, part.startMs, part.lengthSeconds]);
  return { beats: beats.key === key ? beats : { state: 'working' }, words: words.key === key ? words : { state: wantWords ? 'working' : 'idle' } };
}

/**
 * @param {{ song: {audioUrl: string, lyrics?: string|null}, part: {startMs: number, lengthSeconds: number},
 *   value: {cutsMs: number[]|null, captions: object[]|null, captionStyle: string|null},
 *   onChange: (value: {cutsMs: number[]|null, captions: object[]|null, captionStyle: string|null}) => void,
 *   choice: {cutsOn: boolean, wordsOn: boolean, style: string}, onChoice: (choice: {cutsOn: boolean, wordsOn: boolean, style: string}) => void,
 *   onShorten: (lengthSeconds: number) => void, speech?: boolean }} props
 */
export function VideoBeatPanel({ song, part, speech: served = false, value, onChange, choice, onChoice, onShorten }) {
  const { t } = useVideoText();
  // The on/off choices live with the page: this panel remounts for every part, and while a new part is analysed the
  // form briefly holds no captions, which must not read as the person turning lyrics off.
  const { cutsOn, wordsOn, style } = choice;
  const setCutsOn = (on) => onChoice({ ...choice, cutsOn: on });
  const setWordsOn = (on) => onChoice({ ...choice, wordsOn: on });
  const setStyle = (s) => onChoice({ ...choice, style: s });
  const lines = lyricLines(song.lyrics);
  // `served`: the speech worker is served (EDITOR_LOCAL_INFERENCE_ENABLED) and captions are offered (musicVideoCaptions).
  // Without both the lyrics half is not shown and nothing is recognised.
  const speech = served && localSpeechAvailable();
  const { beats, words } = usePartAnalysis(song, part, wordsOn && lines.length > 0 && speech);
  const lengthMs = part.lengthSeconds * 1000;
  const shots = Math.ceil(part.lengthSeconds / SHOT_SECONDS);
  const noSlack = shots > 1 && part.lengthSeconds % SHOT_SECONDS === 0;
  const cuts = cutsOn && beats.state === 'ready' ? chooseCuts({ ...beats.value, lengthMs, shots }) : null;
  const aligned = wordsOn && words.state === 'ready' ? alignCaptions(lines, words.value, lengthMs) : null;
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
    : words.state === 'working' ? t('app.music.video.captions.working')
    : words.state === 'failed' ? t('app.music.video.captions.failed')
    : !aligned ? t('app.music.video.captions.none')
    : t('app.music.video.captions.placed', { count: aligned.placed });

  return (
    <div data-testid="music-video-beats" className="mt-4 grid gap-3 border-t border-vx-border pt-3 sm:grid-cols-2">
      <div>
        <label className={CHIP}>
          <MusicCreateIcon name="spark" className="h-4 w-4" />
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
          <MusicCreateIcon name="captions" className="h-4 w-4" />
          <span>{t('app.music.video.captions.title')}</span>
          <input type="checkbox" checked={wordsOn} disabled={!lines.length || !speech} onChange={(event) => setWordsOn(event.target.checked)} className="sr-only" />
        </label>
        <p className="mt-2 text-xs text-vx-fg-muted">{t('app.music.video.captions.help')}</p>
        {wordsNote ? <p role="status" className="mt-1 text-xs text-vx-fg-body">{wordsNote}</p> : null}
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
