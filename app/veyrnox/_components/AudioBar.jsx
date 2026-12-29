'use client';

import { forwardRef, useCallback, useEffect, useId, useRef, useState } from 'react';
import { claimAudioFocus, releaseAudioFocus } from '../_lib/audioFocus';
import { DEFAULT_LABELS, ICON, SEEK_CLASS, SKIP_SECONDS, TEN_GLYPH, elapsedClock, formatClock, remainingClock, seekFill, seekTo, skipBy, stripHeightClasses, toggleLoop, toggleMute, togglePlay } from '../_lib/audioBarRules.mjs';

// The one look for every audio player in the app: a dark rounded bar with Rewind 10 seconds, a round play button and
// Forward 10 seconds (the Apple Music transport order), a thin
// white progress line with the elapsed time and total length on the left and the time left on the right, and a volume
// button. It draws controls for an <audio> element it is handed and never owns playback itself, so a
// page that already runs its own element (the queue, the mini player, a Library card) keeps its rules.

function Icon({ name, className = 'h-5 w-5', ten = false }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`${className} shrink-0 fill-current`}>
      <path d={ICON[name]} />
      {/* The "10" inside the skip arrows is drawn, not typed, so it never leaks into the page's text. */}
      {ten ? <path d={TEN_GLYPH} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /> : null}
    </svg>
  );
}

/** What an <audio> element is doing, kept in step with its events. */
function useAudioState(audio) {
  const [state, setState] = useState({ time: 0, duration: 0, playing: false, volume: 1, muted: false, loop: false });
  useEffect(() => {
    if (!audio) return undefined;
    const read = () => setState({
      time: audio.currentTime || 0,
      duration: Number.isFinite(audio.duration) ? audio.duration : 0,
      playing: !audio.paused && !audio.ended,
      volume: audio.volume,
      muted: audio.muted,
      loop: audio.loop,
    });
    const events = ['timeupdate', 'durationchange', 'loadedmetadata', 'play', 'playing', 'pause', 'ended', 'volumechange', 'emptied', 'seeked'];
    events.forEach((name) => audio.addEventListener(name, read));
    read();
    return () => events.forEach((name) => audio.removeEventListener(name, read));
  }, [audio]);
  return state;
}

function RoundButton({ label, onClick, disabled, pressed, children, className = '' }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} aria-pressed={pressed}
      className={`vx-press grid shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-vx-accent disabled:opacity-40 ${className}`}>
      {children}
    </button>
  );
}

function Seek({ audio, state, label }) {
  const fill = seekFill(state.time, state.duration);
  return (
    <input type="range" min={0} max={state.duration || 0} step={0.1} value={Math.min(state.time, state.duration || 0)}
      disabled={!state.duration} aria-label={label} aria-valuetext={`${formatClock(state.time)} / ${formatClock(state.duration)}`}
      onChange={(event) => seekTo(audio, Number(event.target.value))}
      style={{ '--seek': `linear-gradient(to right, rgb(var(--vx-fg)) ${fill}%, rgb(var(--vx-fg) / 0.25) ${fill}%)` }}
      className={SEEK_CLASS} />
  );
}

/**
 * The controls for an <audio> element. `inline` is the compact bar that sits inside a card; `bar` is the
 * full player (cover, title, transport, volume, progress) used for the persistent bottom player.
 * @param {{ audio: HTMLAudioElement | null, variant?: 'inline' | 'bar', title?: string, subtitle?: string, coverUrl?: string,
 *   labels?: Partial<typeof DEFAULT_LABELS>, onPrevious?: () => void, onNext?: () => void, onClose?: () => void,
 *   hasPrevious?: boolean, hasNext?: boolean, className?: string }} props
 */
export function AudioBar({ audio, variant = 'inline', title, subtitle, coverUrl, labels, onPrevious, onNext, onClose, hasPrevious = true, hasNext = true, onPlayIntent, className = '' }) {
  const text = { ...DEFAULT_LABELS, ...labels };
  const state = useAudioState(audio);
  const toggle = () => { if (onPlayIntent) { onPlayIntent(); return; } togglePlay(audio); };
  const mute = () => toggleMute(audio);
  const repeat = () => toggleLoop(audio);
  const silent = state.muted || state.volume === 0;
  const remaining = remainingClock(state.time, state.duration);
  const progress = (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="min-w-10 shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-vx-fg-muted">{elapsedClock(state.time, state.duration)}</span>
      <Seek audio={audio} state={state} label={text.seek} />
      {remaining ? <span className="w-12 shrink-0 text-xs tabular-nums text-vx-fg-muted">{remaining}</span> : null}
    </div>
  );
  const playButton = (big) => (
    <RoundButton label={state.playing ? text.pause : text.play} onClick={toggle} disabled={!audio}
      className={`${big ? 'h-12 w-12' : 'h-10 w-10'} bg-vx-fg text-vx-base hover:scale-105`}>
      <Icon name={state.playing ? 'pause' : 'play'} className={big ? 'h-6 w-6' : 'h-5 w-5'} />
    </RoundButton>
  );
  const skipButton = (direction) => (
    <RoundButton label={direction < 0 ? text.rewind : text.forward} onClick={() => skipBy(audio, direction * SKIP_SECONDS)} disabled={!audio}
      className="h-9 w-9 text-vx-fg hover:text-vx-accent">
      <Icon name={direction < 0 ? 'rewind' : 'forward'} className="h-6 w-6" ten={SKIP_SECONDS === 10} />
    </RoundButton>
  );
  const rewindButton = skipButton(-1);
  const forwardButton = skipButton(1);
  // Repeat is drawn once per width so it is always on screen and in the Tab order: beside Close on a phone, first in the transport from sm up.
  const repeatButton = (phone) => (
    <RoundButton label={text.repeat} onClick={repeat} pressed={state.loop} disabled={!audio}
      className={`${phone ? 'sm:hidden' : 'hidden sm:grid'} h-9 w-9 ${state.loop ? 'text-vx-accent' : 'text-vx-fg-muted hover:text-vx-fg'}`}><Icon name="repeat" /></RoundButton>
  );
  const muteButton = (
    <RoundButton label={silent ? text.unmute : text.mute} onClick={mute} pressed={silent} disabled={!audio}
      className="h-9 w-9 text-vx-fg-muted hover:text-vx-fg">
      <Icon name={silent ? 'muted' : 'volume'} />
    </RoundButton>
  );

  if (variant === 'inline') {
    const row = (
      // On a narrow card the progress line drops under the buttons instead of shrinking to nothing.
      <div data-vx-audio-bar="inline" className={`flex w-full flex-wrap items-center gap-x-1 gap-y-1 rounded-[1.5rem] border border-vx-border bg-vx-panel py-1.5 pl-1 pr-2 text-vx-fg sm:gap-x-2 ${title ? '' : className}`}>
        {rewindButton}
        {playButton(false)}
        {forwardButton}
        <div className="ms-1 flex min-w-[15rem] flex-1 items-center gap-1">{progress}{muteButton}</div>
      </div>
    );
    if (!title) return row;
    // The now-playing title sits above the bar when the page passes one.
    return (
      <div className={className}>
        <p className="mb-2 truncate text-sm font-bold text-vx-fg" aria-live="polite">{title}</p>
        {row}
      </div>
    );
  }

  return (
    <div data-vx-audio-bar="bar" className={`flex items-center gap-3 rounded-2xl border border-vx-border bg-vx-panel/95 p-3 text-vx-fg shadow-2xl backdrop-blur sm:gap-4 ${className}`}>
      {coverUrl
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={coverUrl} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover sm:h-14 sm:w-14" />
        : <div aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-vx-accent/45 to-vx-panel-raised sm:h-14 sm:w-14"><Icon name="note" className="h-6 w-6" /></div>}
      <div className="min-w-0 flex-1">
        {/* Small screens: title, Repeat and Close on the first line, the transport centred under them. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="order-1 min-w-0 flex-1" aria-live="polite">
            <p className="truncate text-sm font-bold sm:text-base">{title}</p>
            {subtitle ? <p className="truncate text-xs text-vx-fg-muted sm:text-sm">{subtitle}</p> : null}
          </div>
          <div className="order-3 flex w-full shrink-0 items-center justify-center gap-1 sm:order-2 sm:w-auto sm:gap-2">
            {repeatButton(false)}
            {onPrevious ? <RoundButton label={text.previous} onClick={onPrevious} disabled={!hasPrevious} className="h-9 w-9 hover:text-vx-accent"><Icon name="previous" /></RoundButton> : null}
            {rewindButton}
            {playButton(true)}
            {forwardButton}
            {onNext ? <RoundButton label={text.next} onClick={onNext} disabled={!hasNext} className="h-9 w-9 hover:text-vx-accent"><Icon name="next" /></RoundButton> : null}
          </div>
          <div className="order-2 flex min-w-0 shrink-0 items-center justify-end gap-1 sm:order-3 sm:flex-1 sm:gap-2">
            {repeatButton(true)}
            <span className="hidden sm:inline-flex">{muteButton}</span>
            {onClose ? <RoundButton label={text.close} onClick={onClose} className="h-9 w-9 text-vx-fg-muted hover:text-vx-fg"><Icon name="close" className="h-4 w-4" /></RoundButton> : null}
          </div>
        </div>
        <div className="mt-1">{progress}</div>
      </div>
    </div>
  );
}

/**
 * A drop-in for `<audio controls>`: renders the element without its native controls and draws the bar
 * under it. Every audio prop and event passes through; only one VxAudio plays at a time.
 */
export const VxAudio = forwardRef(function VxAudio({ className = '', title, subtitle, coverUrl, variant = 'inline', labels, onPlay, onPause, onEnded, controls: _controls, controlsList: _controlsList, ...audioProps }, forwardedRef) {
  const id = useId();
  const localRef = useRef(null);
  const [node, setNode] = useState(null);
  useEffect(() => () => releaseAudioFocus(id), [id]);
  const ref = useCallback((element) => {
    localRef.current = element;
    setNode(element);
    if (typeof forwardedRef === 'function') forwardedRef(element);
    else if (forwardedRef) forwardedRef.current = element;
  }, [forwardedRef]);
  return (
    <div className={stripHeightClasses(className)} data-vx-audio="">
      <audio {...audioProps} ref={ref}
        onPlay={(event) => { claimAudioFocus(id, () => localRef.current?.pause()); onPlay?.(event); }}
        onPause={(event) => { releaseAudioFocus(id); onPause?.(event); }}
        onEnded={(event) => { releaseAudioFocus(id); onEnded?.(event); }} />
      <AudioBar audio={node} variant={variant} title={title} subtitle={subtitle} coverUrl={coverUrl} labels={labels} />
    </div>
  );
});
