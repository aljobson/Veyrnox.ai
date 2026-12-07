'use client';

import Link from 'next/link';
import { startingSong, refusedStartingSong } from '../../../_lib/music/video/startingSong.mjs';
import { recentSongs } from '../../../_lib/music/recentSongs.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { CHARACTER_MAX, LOOKS, LOOK_INPUT_MAX, LOOK_MAX, MUSIC_VIDEO_IDEAS, MUSIC_VIDEO_MODES, SHOT_MAX, buildProductionLook, buildStoryboard, partBounds, refitStoryboard, songSinger, textProblem } from '../../../_lib/music/video/storyboard.mjs';
import { clearVideoDraft, pressedWith, readVideoDraft, saveVideoDraft } from './VideoDraft';
import { VideoBody } from './VideoDetail';
import { VideoPending } from './VideoPending';
import { CARD, SECONDARY, VideoSignIn, VideoTextField, useVideoText } from './VideoParts';
import { VideoReceipt } from './VideoReceipt';
import { VideoSongStep } from './VideoSongStep';
import { VideoBeatPanel } from './VideoBeatPanel';
import { useMusicVideoAccount } from './useMusicVideoAccount';
import { useVideoPress, videoPressStore } from './useVideoPress';
import { MusicCreateIcon } from '../MusicCreateIcon';
import { songJobId } from '../../../_lib/music/video/lyricTiming.mjs';
import { MUSIC_VIDEO_TEMPLATES, templateById } from '../../../_lib/music/video/templates.mjs';

const FIRST_PART = { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' };
const NO_BEATS = Object.freeze({ cutsMs: null, captions: null, captionStyle: null });

function Panel({ title, icon, children, className = '' }) {
  return (
    <section className={`${CARD} bg-vx-panel/90 p-4 sm:p-5 ${className}`}>
      <h2 className="flex items-center gap-3 font-vx text-lg font-black sm:text-xl"><span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-vx-accent/15 text-vx-accent"><MusicCreateIcon name={icon} className="h-5 w-5" /></span>{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function useVideoForm({ account, initialSong }) {
  const { t } = useVideoText();
  const [song, setSong] = useState(null);
  const [initialSongList, setInitialSongList] = useState(null);
  const [part, setPart] = useState(FIRST_PART);
  const [lookId, setLookId] = useState(null);
  const [templateId, setTemplateId] = useState(null);
  const [look, setLook] = useState('');
  const [mvMode, setMvMode] = useState('story');
  const [character, setCharacter] = useState('');
  const [lyricGuide, setLyricGuide] = useState(true);
  const [board, setBoard] = useState(null);
  const [beat, setBeat] = useState(NO_BEATS);
  const [picking, setPicking] = useState(null);
  const [songError, setSongError] = useState(null);
  const [last, setLast] = useState(null);
  const asked = useRef(0);
  const edited = useRef(false);
  const edit = (action) => (...args) => { edited.current = true; return action(...args); };

  const refit = useCallback((nextSong, nextPart, current, useLyrics = true, nextMode = 'story', template = null) => refitStoryboard(current,
    buildStoryboard(t, { lyrics: useLyrics ? nextSong.lyrics : null, part: { ...nextPart, durationMs: nextSong.durationMs }, mode: nextMode, templateId: template })), [t]);

  // The server decides whether a song can be used and how long it is.
  const choose = useCallback(async (picked, automatic = false, personEdit = true) => {
    const kept = readVideoDraft(account);
    const draft = kept?.song.versionId === picked.version_id ? kept : null;
    setLast(picked);
    const mine = (asked.current += 1);
    setPicking(picked.version_id); setSongError(null);
    try {
      const body = await gatewayFetch(`/music/videos/song?version_id=${encodeURIComponent(picked.version_id)}`);
      if (asked.current !== mine) return;
      const wanted = draft?.part || FIRST_PART;
      const bounds = partBounds(body.duration_ms, wanted.startMs, wanted.lengthSeconds);
      if (!bounds) { if (!automatic) setSongError({ code: 'song_too_short' }); return; }
      const next = { versionId: picked.version_id, title: picked.title, audioUrl: picked.audio_url, jobId: songJobId(picked), durationMs: body.duration_ms, lyrics: body.lyrics,
        singer: songSinger(picked.about) ?? picked.singer ?? null };
      const nextPart = { startMs: bounds.startMs, lengthSeconds: bounds.lengthSeconds, aspect: wanted.aspect,
        resolution: ['720p', '1080p'].includes(wanted.resolution) ? wanted.resolution : '720p' };
      const nextLyricGuide = draft?.lyricGuide !== false;
      edited.current = personEdit;
      setSong(next); setPart(nextPart); setLookId(draft?.lookId ?? null); setLook(draft?.look ?? '');
      const nextMode = draft?.mvMode ?? 'story';
      setMvMode(nextMode); setCharacter(draft?.character ?? ''); setLyricGuide(nextLyricGuide);
      const nextTemplate = templateById(draft?.templateId)?.id ?? null;
      setTemplateId(nextTemplate);
      setBoard(refit(next, nextPart, draft?.board ?? null, nextLyricGuide, nextMode, nextTemplate));
      // A saved draft's cuts and captions belong to its part; a part the song no longer allows starts without them.
      const samePart = draft && bounds.startMs === wanted.startMs && bounds.lengthSeconds === wanted.lengthSeconds;
      setBeat(samePart ? { cutsMs: draft.cutsMs, captions: draft.captions, captionStyle: draft.captionStyle } : NO_BEATS);
    } catch (error) { if (asked.current === mine && !(automatic && refusedStartingSong(error))) setSongError(error); }
    finally { if (asked.current === mine) setPicking(null); }
  }, [account, refit]);

  useEffect(() => {
    let live = true;
    edited.current = false;
    // A form that was bought is finished: the page starts empty.
    if (videoPressStore(account).bought(readVideoDraft(account)?.pressed)) clearVideoDraft(account);
    const draft = readVideoDraft(account);
    const start = async () => {
      if (initialSong) {
        try {
          const body = await gatewayFetch(`/music/songs/${encodeURIComponent(initialSong)}`);
          if (live) await choose({ version_id: body.version_id, title: body.title, audio_url: body.audio_url, about: body.about }, false, false);
        } catch (error) { if (live) setSongError(error); }
      } else {
        try {
          const body = await gatewayFetch('/music/songs?limit=50');
          if (!live) return;
          const songs = recentSongs(body, []);
          setInitialSongList({ songs, error: null });
          const selected = startingSong({ songs, draft });
          if (selected) await choose(selected.resumeDraft
            ? { version_id: selected.song.versionId, title: selected.song.title, audio_url: selected.song.audioUrl, singer: selected.song.singer }
            : selected.song, !selected.resumeDraft, false);
        } catch (error) {
          if (!live) return;
          setInitialSongList({ songs: [], error });
          const selected = startingSong({ songs: [], draft });
          if (selected) await choose({ version_id: selected.song.versionId, title: selected.song.title, audio_url: selected.song.audioUrl, singer: selected.song.singer }, false, false);
        }
      }
    };
    const timer = window.setTimeout(start, 0);
    return () => { live = false; asked.current += 1; window.clearTimeout(timer); };
    // Once per account and link: a later language change must not reload the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, initialSong]);

  useEffect(() => {
    if (edited.current && song && board) saveVideoDraft(account, { song: { versionId: song.versionId, title: song.title, audioUrl: song.audioUrl, singer: song.singer }, part, lookId, templateId, look, mvMode, character, lyricGuide, board, ...beat });
  }, [account, song, part, lookId, templateId, look, mvMode, character, lyricGuide, board, beat]);

  const changePart = (patch) => {
    const merged = { ...part, ...patch };
    const bounds = partBounds(song.durationMs, merged.startMs, merged.lengthSeconds);
    const next = { ...merged, startMs: bounds.startMs, lengthSeconds: bounds.lengthSeconds };
    setPart(next); setBeat(NO_BEATS); setBoard((current) => refit(song, next, current, lyricGuide, mvMode, templateId));
  };
  const chooseLook = (id) => { setLookId(id); setLook(t(`app.music.video.look.${id}.text`)); };
  const changeMode = (value) => { setMvMode(value); setBoard((current) => (song && current ? refit(song, part, current, lyricGuide, value, templateId) : current)); };
  const chooseIdea = (idea) => { changeMode(idea.mode); chooseLook(idea.lookId); };
  // A template replaces the mode, the look and every shot box (edited ones too): it is a fresh start, not a filter.
  const chooseTemplate = (tpl) => {
    setTemplateId(tpl.id); setMvMode(tpl.mode); setLookId(null); setLook(t(`app.music.video.template.${tpl.id}.look`));
    setBoard(refit(song, part, null, lyricGuide, tpl.mode, tpl.id));
  };
  const changeLyricGuide = (value) => { setLyricGuide(value); setBoard((current) => refit(song, part, current, value, mvMode, templateId)); };
  const editShot = (index, text) => setBoard((current) => ({ shots: current.shots.map((s, i) => (i === index ? text : s)), edited: current.edited.map((e, i) => (i === index ? true : e)) }));
  return {
    initialSongList: initialSong ? undefined : initialSongList, song, part, lookId, templateId, look, mvMode, character, lyricGuide, board, beat, setBeat, picking, songError, choose,
    retrySong: last && songError && ![404, 422].includes(songError.status) && songError.code !== 'song_too_short' ? () => choose(last) : undefined,
    markPressed: (quoteId) => saveVideoDraft(account, { song: { versionId: song.versionId, title: song.title, audioUrl: song.audioUrl, singer: song.singer }, part, lookId, templateId, look, mvMode, character, lyricGuide, board, ...beat, pressed: quoteId }, { markPressed: true }),
    edit, changePart: edit(changePart), chooseLook: edit(chooseLook), chooseIdea: edit(chooseIdea), chooseTemplate: edit(chooseTemplate), editShot: edit(editShot), setLook: edit(setLook), changeMode: edit(changeMode), setCharacter: edit(setCharacter), changeLyricGuide: edit(changeLyricGuide),
    changeSong: () => { edited.current = false; setInitialSongList(undefined); asked.current += 1; setPicking(null); setSong(null); setSongError(null); },
    resetBoard: edit(() => setBoard(refit(song, part, null, lyricGuide, mvMode, templateId))),
  };
}

function beatBody({ cutsMs, captions, captionStyle }) {
  return { ...(cutsMs ? { cuts_ms: cutsMs } : {}), ...(captions ? { captions, caption_style: captionStyle } : {}) };
}

function problemText(t, problem) { return problem ? t(`app.music.video.problem.${problem}`) : null; }

function VideoForm({ account, initialSong, beats, speech, onStarted }) {
  const { t, number } = useVideoText();
  const form = useVideoForm({ account, initialSong });
  const { song, part, lookId, look, mvMode, character, lyricGuide, board } = form;
  // Read from the saved draft once; later part changes keep the person's choices (see VideoBeatPanel).
  const [beatChoice, setBeatChoice] = useState(() => ({
    cutsOn: form.beat.cutsMs !== null || form.beat.captions === null,
    wordsOn: form.beat.captions !== null,
    style: form.beat.captionStyle || 'bottom',
  }));
  // A template also sets the beat-cut and caption choices. Captions only ask the price: nothing is charged here.
  const applyTemplate = (tpl) => {
    form.chooseTemplate(tpl);
    setBeatChoice((was) => ({ ...was, cutsOn: tpl.cuts, wordsOn: tpl.captions !== null, style: tpl.captions || was.style }));
  };
  // With musicVideoBeats off nothing new is sent, so the quote is exactly today's.
  const beat = beats ? form.beat : NO_BEATS;
  const [quoted, setQuoted] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState(null);
  const [refused, setRefused] = useState(null);
  const [touched, setTouched] = useState({});
  const asked = useRef(0);
  const sceneDetails = useRef(null);
  const press = useVideoPress({ account, onAccepted: (id) => { onStarted(id); return true; } });

  const productionLook = buildProductionLook({ mode: mvMode, character, look, singer: song?.singer });
  const body = song && board ? JSON.stringify({ version_id: song.versionId, start_ms: part.startMs, length_seconds: part.lengthSeconds, aspect: part.aspect, resolution: part.resolution, look: productionLook, shots: board.shots, ...beatBody(beat) }) : null;
  // A quote belongs to exactly the form it was asked for.
  const quote = quoted && quoted.body === body ? quoted.quote : null;
  const fresh = refused && refused.body === body && !press.held ? refused : null;
  const lookProblem = textProblem(look, LOOK_INPUT_MAX);
  const characterProblem = character ? textProblem(character, CHARACTER_MAX) : null;
  const productionLookProblem = textProblem(productionLook, LOOK_MAX);
  const shotProblems = (board?.shots || []).map((shot) => textProblem(shot, SHOT_MAX));
  const hiddenProblem = Boolean(characterProblem || shotProblems.some(Boolean));
  const complete = Boolean(body) && !lookProblem && !characterProblem && !productionLookProblem && shotProblems.every((p) => !p);
  const clearPressError = press.clearError;
  useEffect(() => { asked.current += 1; setQuoting(false); setQuoteError(null); clearPressError(); }, [body, clearPressError]);
  useEffect(() => {
    if (hiddenProblem && sceneDetails.current) sceneDetails.current.open = true;
  }, [hiddenProblem]);
  useEffect(() => {
    if (!fresh) return undefined;
    if (sceneDetails.current) sceneDetails.current.open = true;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(fresh.at === 'look' ? 'video-look' : `video-shot-${fresh.at + 1}`)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fresh]);

  const askQuote = async () => {
    if (press.held) return;
    const mine = (asked.current += 1);
    setQuoting(true); setQuoteError(null); setQuoted(null); setRefused(null); press.clearError();
    try {
      const answer = await gatewayFetch('/music/videos/quote', { method: 'POST', body });
      if (asked.current === mine) setQuoted({ body, quote: answer });
    } catch (error) {
      if (asked.current !== mine) return;
      setQuoteError(error);
      if (error.code === 'text_refused') {
        const at = error.body?.field === 'look' ? 'look' : error.body?.ordinal - 1;
        setRefused({ body, at });
      }
    } finally { if (asked.current === mine) setQuoting(false); }
  };

  const modeIcons = { story: 'shots', 'sing-story': 'spark', sing: 'character', scenery: 'discover' };
  const boughtAs = body ? press.bought(pressedWith(account, { song, part, look, mvMode, character, lyricGuide, board, ...form.beat })) : null;

  return (
    <div className="mt-5 space-y-4">
      <VideoPending press={press} />

      <section data-testid="music-video-composer" aria-label={t('app.music.video.new.title')} className="overflow-hidden rounded-[1.75rem] border border-vx-border bg-[radial-gradient(circle_at_8%_100%,rgba(44,226,197,0.12),transparent_38%),radial-gradient(circle_at_100%_100%,rgba(88,105,255,0.16),transparent_42%),rgba(20,24,29,0.94)] p-3 shadow-2xl shadow-black/20 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 pb-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { if (song) form.changeSong(); else document.getElementById('video-song-search')?.focus(); }} className={SECONDARY}>
              <MusicCreateIcon name="song" className="mr-2 h-4 w-4 text-vx-accent" />
              {song ? t('app.music.video.song.change') : t('app.music.video.step.song')}
            </button>
            <Link href="/app/music/create" className={SECONDARY}><MusicCreateIcon name="spark" className="mr-2 h-4 w-4" />{t('app.music.video.song.create')}</Link>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-vx-border bg-vx-base/70 px-3 py-1.5 font-vx-mono text-[10px] font-bold uppercase tracking-[0.14em] text-vx-fg-muted"><span className="h-1.5 w-1.5 rounded-full bg-vx-accent" />Paid creation</span>
        </div>

        <div className="rounded-2xl border border-vx-border bg-vx-panel/80 p-3 sm:p-4">
          <VideoSongStep compact initialSongList={form.initialSongList} song={song} part={part} picking={form.picking} error={form.songError} onRetry={form.retrySong} onPick={form.choose} onChange={form.changeSong} onPart={form.changePart} />

          {song ? (
            <>
              {beats ? <VideoBeatPanel key={`${song.versionId}:${part.startMs}:${part.lengthSeconds}`} song={song} part={part} speech={speech} value={form.beat} onChange={form.setBeat} choice={beatChoice} onChoice={form.edit(setBeatChoice)} onShorten={(lengthSeconds) => form.changePart({ lengthSeconds })} /> : null}
              <div data-testid="music-video-direction" className="mt-3 rounded-2xl border border-vx-border bg-vx-base/70 p-3 sm:p-4">
                <VideoTextField id="video-look" rows={7} label={t('app.music.video.look.label')} help={t('app.music.video.look.help')} placeholder={t('app.music.video.look.help')} value={look} max={LOOK_INPUT_MAX} onChange={form.setLook} onBlur={() => setTouched((x) => ({ ...x, look: true }))}
                  problem={fresh?.at === 'look' ? t('app.music.video.problem.refused') : problemText(t, touched.look || look ? lookProblem : null)} />

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-vx-border pt-3" aria-label={t('app.music.video.output.title')}>
                  <label className="vx-press inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-sm font-bold text-vx-fg-body focus-within:border-vx-accent focus-within:outline-2 focus-within:outline-vx-accent">
                    <MusicCreateIcon name="aspect" className="h-4 w-4" />
                    <span className="sr-only">{t('app.music.video.part.shape')}</span>
                    <select aria-label={t('app.music.video.part.shape')} value={part.aspect} onChange={(event) => form.changePart({ aspect: event.target.value })} className="cursor-pointer bg-transparent font-bold outline-none">
                      <option value="9:16">9:16</option><option value="16:9">16:9</option>
                    </select>
                  </label>
                  <label className="vx-press inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-sm font-bold text-vx-fg-body focus-within:border-vx-accent focus-within:outline-2 focus-within:outline-vx-accent">
                    <MusicCreateIcon name="quality" className="h-4 w-4" />
                    <span className="sr-only">{t('app.music.video.output.quality')}</span>
                    <select aria-label={t('app.music.video.output.quality')} value={part.resolution} onChange={(event) => form.changePart({ resolution: event.target.value })} className="cursor-pointer bg-transparent font-bold outline-none">
                      <option value="720p">720p</option><option value="1080p">1080p</option>
                    </select>
                  </label>
                  <label className="vx-press inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-sm font-bold text-vx-fg-body has-checked:border-vx-accent has-checked:text-vx-accent focus-within:outline-2 focus-within:outline-vx-accent">
                    <MusicCreateIcon name="captions" className="h-4 w-4" />
                    <span>{t('app.music.video.lyrics.title')}</span>
                    <input type="checkbox" checked={lyricGuide} onChange={(event) => form.changeLyricGuide(event.target.checked)} className="sr-only" />
                  </label>
                  <span className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-sm font-bold text-vx-fg-body"><MusicCreateIcon name="spark" className="h-4 w-4" />{t('app.music.video.output.noWatermark')}</span>
                </div>

                <div className="mt-3 border-t border-vx-border pt-3">
                  <p className="mb-2 font-vx-mono text-[10px] font-bold uppercase tracking-[0.16em] text-vx-fg-muted">{t('app.music.video.mode.title')}</p>
                  <div data-testid="music-video-mode-rail" role="group" aria-label={t('app.music.video.mode.title')} className="flex gap-2 overflow-x-auto pb-1">
                    {MUSIC_VIDEO_MODES.map((id) => (
                      <button key={id} type="button" aria-pressed={mvMode === id} onClick={() => form.changeMode(id)}
                        className="vx-press inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-xs font-bold text-vx-fg-body aria-pressed:border-vx-accent aria-pressed:bg-vx-accent/10 aria-pressed:text-vx-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
                        <MusicCreateIcon name={modeIcons[id]} className="h-4 w-4" />{t(`app.music.video.mode.${id}`)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-vx-border bg-vx-base/45 p-3">
                <div className="flex flex-wrap gap-2 text-xs font-bold text-vx-fg-muted">
                  <span className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-vx-border px-3 text-vx-accent"><MusicCreateIcon name="spark" className="h-4 w-4" />Auto storyboard</span>
                  <span className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-vx-border px-3"><MusicCreateIcon name="privacy" className="h-4 w-4" />Private</span>
                </div>
                <VideoReceipt compact quote={quote} quoting={quoting} quoteError={quoteError} press={press} canQuote={complete} boughtAs={boughtAs} onQuote={askQuote} onPress={() => { form.markPressed(quote.quote_id); press.press(quote); }} pressLabel={t('app.music.video.receipt.make')} />
              </div>
              {!complete ? <p className="mt-3 px-1 text-xs text-vx-fg-muted">{t('app.music.video.receipt.incomplete')}</p> : null}
            </>
          ) : null}
        </div>
      </section>

      {song ? (
        <details ref={sceneDetails} className="group rounded-2xl border border-vx-border bg-vx-panel/65">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-bold text-vx-fg-body marker:content-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
            <span className="inline-flex items-center gap-2"><MusicCreateIcon name="shots" className="h-4 w-4 text-vx-accent" />Fine-tune scenes</span>
            <span aria-hidden="true" className="text-vx-fg-muted transition-transform group-open:rotate-45">+</span>
          </summary>
          <div className="grid gap-4 border-t border-vx-border p-4 xl:grid-cols-12">
            <div className="space-y-4 xl:col-span-5">
              <Panel title={t('app.music.video.step.look')} icon="spark">
                <div data-testid="music-video-templates" className="mb-4 rounded-2xl border border-vx-border bg-vx-base/45 p-4">
                  <p className="text-sm font-bold text-vx-fg">{t('app.music.video.templates.title')}</p>
                  <p className="mt-1 text-xs leading-5 text-vx-fg-muted">{t('app.music.video.templates.help')}</p>
                  <div role="group" aria-label={t('app.music.video.templates.title')} className="mt-3 grid gap-2 sm:grid-cols-2">
                    {MUSIC_VIDEO_TEMPLATES.map((tpl) => (
                      <button key={tpl.id} type="button" aria-pressed={form.templateId === tpl.id} onClick={() => applyTemplate(tpl)}
                        className="vx-press min-h-14 rounded-xl border border-vx-border px-3 py-2 text-start hover:border-vx-accent aria-pressed:border-vx-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
                        <span className="block text-sm font-bold text-vx-fg">{t(`app.music.video.template.${tpl.id}.name`)}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-vx-fg-muted">{t(`app.music.video.template.${tpl.id}.blurb`)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl border border-vx-border bg-vx-base/45 p-4">
                  <p className="text-sm font-bold text-vx-fg">{t('app.music.video.ideas.title')}</p>
                  <p className="mt-1 text-xs leading-5 text-vx-fg-muted">{t('app.music.video.ideas.help')}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {MUSIC_VIDEO_IDEAS.map((idea) => (
                      <button key={idea.id} type="button" onClick={() => form.chooseIdea(idea)} className="vx-press min-h-10 rounded-xl border border-vx-border px-3 text-xs font-bold text-vx-fg-body hover:border-vx-accent hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">{t(`app.music.video.idea.${idea.id}`)}</button>
                    ))}
                  </div>
                </div>
                <p className="mt-5 text-sm font-bold text-vx-fg">{t('app.music.video.style.title')}</p>
                <div role="group" aria-label={t('app.music.video.style.title')} className="mt-2 flex flex-wrap gap-2">
                  {LOOKS.map((id) => (
                    <button key={id} type="button" aria-pressed={lookId === id && look === t(`app.music.video.look.${id}.text`)} onClick={() => form.chooseLook(id)}
                      className="vx-press min-h-10 rounded-xl border border-vx-border-boost px-3 text-sm font-bold aria-pressed:border-vx-accent aria-pressed:bg-vx-accent/12 aria-pressed:text-vx-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">{t(`app.music.video.look.${id}.name`)}</button>
                  ))}
                </div>
                <div className="mt-5">
                  <VideoTextField id="video-character" label={t('app.music.video.character.label')} help={t('app.music.video.character.help')} value={character} max={CHARACTER_MAX} onChange={form.setCharacter} onBlur={() => setTouched((x) => ({ ...x, character: true }))}
                    problem={problemText(t, touched.character || character ? characterProblem : null)} />
                </div>
                <p className="mt-5 border-l-2 border-vx-accent pl-3 text-xs leading-5 text-vx-fg-muted">{t('app.music.video.private')}</p>
              </Panel>

            </div>

            <Panel title={t('app.music.video.step.storyboard')} icon="shots" className="xl:col-span-7">
              <p className="text-sm leading-6 text-vx-fg-body">{t('app.music.video.storyboard.help')}</p>
              <div className="mt-4 grid gap-5 md:grid-cols-2">
                {(board?.shots || []).map((text, i) => (
                  <VideoTextField key={i} id={`video-shot-${i + 1}`} rows={5} label={t('app.music.video.shot', { n: number(i + 1) })} value={text} max={SHOT_MAX} onChange={(value) => form.editShot(i, value)}
                    problem={fresh?.at === i ? t('app.music.video.problem.refused') : problemText(t, shotProblems[i])} />
                ))}
              </div>
              <button type="button" onClick={form.resetBoard} disabled={!board?.edited.some(Boolean)} className={`${SECONDARY} mt-5`}>{t('app.music.video.storyboard.reset')}</button>
            </Panel>
          </div>
        </details>
      ) : null}
    </div>
  );
}

export function VideoNew({ initialSong = null, beats = false, speech = false }) {
  const { t } = useVideoText();
  const account = useMusicVideoAccount();
  // The video just bought stays on this page: its progress replaces the form, so nobody is sent away.
  // It belongs to the account that bought it, so a session switched in another tab never shows it to someone else.
  const [started, setStarted] = useState(null);
  const startedId = account && started?.account === account ? started.id : null;
  const heading = useRef(null);
  const start = useCallback((id) => { setStarted({ account, id }); window.scrollTo({ top: 0 }); }, [account]);
  // The form that held focus is gone: focus moves to the page title, which every state keeps.
  useEffect(() => { if (startedId) heading.current?.focus(); }, [startedId]);
  return (
    <div data-testid="music-video-workbench" className="mx-auto max-w-[1480px] px-3 py-3 sm:px-5 sm:py-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-vx-mono text-[11px] font-bold uppercase tracking-[0.18em] text-vx-accent">{t('app.music.video.title')}</p>
          <h1 ref={heading} tabIndex={-1} className="mt-1 outline-none focus:outline-none font-vx text-2xl font-black tracking-tight sm:text-3xl">{t('app.music.video.new.title')}</h1>
          <p className="mt-2 max-w-3xl text-sm text-vx-fg-body">{t('app.music.video.new.intro')}</p>
        </div>
        <Link href="/app/music/videos" aria-label={t('app.music.video.back')} title={t('app.music.video.back')} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-vx-border bg-vx-panel text-vx-fg-muted hover:border-vx-accent hover:text-vx-accent"><MusicCreateIcon name="library" className="h-4 w-4" /></Link>
      </div>
      {account && startedId ? (
        <>
          <button type="button" onClick={() => setStarted(null)} className={`${SECONDARY} mt-6`}>{t('app.music.video.new.title')}</button>
          <VideoBody key={`${account}:${startedId}`} account={account} id={startedId} enabled />
        </>
      )
        : account ? <VideoForm key={account} account={account} initialSong={initialSong} beats={beats} speech={speech} onStarted={start} />
        : account === null ? <div className="mt-8"><VideoSignIn /></div>
          : <div aria-hidden="true" className="vx-shimmer mt-8 h-96 rounded-2xl bg-vx-panel" />}
    </div>
  );
}
