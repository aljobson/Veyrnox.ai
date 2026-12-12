'use client';

import Link from 'next/link';
import { startingSong, refusedStartingSong } from '../../../_lib/music/video/startingSong.mjs';
import { recentSongs } from '../../../_lib/music/recentSongs.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { CHARACTER_MAX, LOOK_INPUT_MAX, LOOK_MAX, SHOT_MAX, buildProductionLook, buildStoryboard, partBounds, refitStoryboard, songSinger, textProblem } from '../../../_lib/music/video/storyboard.mjs';
import { clearVideoDraft, pressedWith, readVideoDraft, saveVideoDraft } from './VideoDraft';
import { VideoBody } from './VideoDetail';
import { VideoPending } from './VideoPending';
import { CARD, SECONDARY, VideoSignIn, VideoTextField, useVideoText } from './VideoParts';
import { VideoReceipt } from './VideoReceipt';
import { VideoSongStep, PartPicker } from './VideoSongStep';
import { useMusicVideoAccount } from './useMusicVideoAccount';
import { useVideoPress, videoPressStore } from './useVideoPress';
import { Icon } from '../../Icon';
import { CreatePageLayout } from '../../create/CreatePageLayout';
import { ControlPopover } from '../../create/ControlPopover';
import { PricedCreateButton } from '../../create/PricedCreateButton';
import { VideoMoreControls } from './VideoMoreControls';
import { useVideoBalance } from './useVideoBalance';
import { songJobId } from '../../../_lib/music/video/lyricTiming.mjs';
import { templateById } from '../../../_lib/music/video/templates.mjs';
import { PromptAssetPicker } from '../../PromptAssetPicker';

const FIRST_PART = { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' };
const NO_BEATS = Object.freeze({ cutsMs: null, captions: null, captionStyle: null });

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

function VideoForm({ account, initialSong, beats, speech, onStarted, headingRef }) {
  const { t } = useVideoText();
  const { balance, captureBalance, seedBalance } = useVideoBalance(account);
  const form = useVideoForm({ account, initialSong });
  const { song, part, look, mvMode, character, lyricGuide, board } = form;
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
  // With musicVideoBeats off nothing new is sent, so the quote is exactly today's. With musicVideoCaptions off a
  // restored draft's captions are dropped too: the server refuses them (feature_unavailable).
  const beat = beats ? (speech ? form.beat : { ...form.beat, captions: null, captionStyle: null }) : NO_BEATS;
  const [quoted, setQuoted] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState(null);
  const [refused, setRefused] = useState(null);
  const [touched, setTouched] = useState({});
  const asked = useRef(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [visualReference, setVisualReference] = useState(null);
  const [visualReferenceError, setVisualReferenceError] = useState('');
  const visualReferenceUrl = useRef('');
  const autoQuoted = useRef(new Set());
  const quoteInFlight = useRef(null);
  const quoteAction = useRef(null);
  const press = useVideoPress({ account, onAccepted: (id) => { onStarted(id); return true; } });

  useEffect(() => () => {
    if (visualReferenceUrl.current) URL.revokeObjectURL(visualReferenceUrl.current);
  }, []);

  function chooseVisualReference(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
      setVisualReferenceError('Choose a JPG, PNG or WebP visual reference.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setVisualReferenceError('Choose a visual reference no larger than 20 MB.');
      return;
    }
    if (visualReferenceUrl.current) URL.revokeObjectURL(visualReferenceUrl.current);
    visualReferenceUrl.current = URL.createObjectURL(file);
    setVisualReference({ file, url: visualReferenceUrl.current });
    setVisualReferenceError('');
  }

  function removeVisualReference() {
    if (visualReferenceUrl.current) URL.revokeObjectURL(visualReferenceUrl.current);
    visualReferenceUrl.current = '';
    setVisualReference(null);
    setVisualReferenceError('');
  }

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
    if (hiddenProblem) setMoreOpen(true);
  }, [hiddenProblem]);
  useEffect(() => {
    if (!fresh) return undefined;
    if (fresh.at !== 'look') setMoreOpen(true);
    else setMoreOpen(false);
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(fresh.at === 'look' ? 'video-look' : fresh.at === 'character' ? 'video-character' : `video-shot-${fresh.at + 1}`)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fresh]);

  const askQuote = async () => {
    if (press.held || !complete || quoteInFlight.current === body) return;
    quoteInFlight.current = body;
    autoQuoted.current.add(body);
    const balanceToken = captureBalance();
    const mine = (asked.current += 1);
    setQuoting(true); setQuoteError(null); setQuoted(null); setRefused(null); clearPressError();
    try {
      const answer = await gatewayFetch('/music/videos/quote', { method: 'POST', body });
      if (asked.current === mine) { setQuoted({ body, quote: answer }); seedBalance(answer.balance, balanceToken); }
    } catch (error) {
      if (asked.current !== mine) return;
      setQuoteError(error);
      if (error.code === 'text_refused') {
        const at = ['look', 'character'].includes(error.body?.field) ? error.body.field : error.body?.ordinal - 1;
        setRefused({ body, at });
      }
    } finally { if (quoteInFlight.current === body) quoteInFlight.current = null; if (asked.current === mine) setQuoting(false); }
  };
  useEffect(() => { quoteAction.current = askQuote; });
  useEffect(() => {
    if (!complete || !body || press.held || press.busy || autoQuoted.current.has(body)) return undefined;
    const timer = setTimeout(() => {
      if (quoteInFlight.current === body || autoQuoted.current.has(body)) return;
      quoteAction.current();
    }, 1200);
    return () => clearTimeout(timer);
  }, [body, complete, press.held, press.busy]);
  useEffect(() => () => { asked.current += 1; }, []);

  const boughtAs = body ? press.bought(pressedWith(account, { song, part, look, mvMode, character, lyricGuide, board, ...form.beat })) : null;

  return (
    <CreatePageLayout title={t('app.music.video.new.title')} balance={balance} headingRef={headingRef} modes={<VideoLibraryLink />} results={<VideoPending press={press} />}>
      <section data-testid="music-video-composer" aria-label={t('app.music.video.new.title')} className={`${CARD} p-4`}>
        <div data-testid="music-video-direction">
          <VideoTextField id="video-look" rows={3} prompt label={t('app.music.video.look.label')} placeholder={t('app.music.video.look.help')} value={look} max={LOOK_INPUT_MAX} onChange={form.setLook} onBlur={() => setTouched(x => ({ ...x, look: true }))}
            problem={fresh?.at === 'look' ? t('app.music.video.problem.refused') : problemText(t, touched.look || look ? lookProblem : null)} />
        </div>
        <div className="mt-3">
          <PromptAssetPicker
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            assets={visualReference ? [{ id: 'visual-reference', kind: 'image', label: visualReference.file.name, detail: 'Authorised visual reference', previewUrl: visualReference.url }] : []}
            hint="Attach an image you own or may use beside the prompt. It stays in this browser draft; paid rendering still uses the written direction and selected Music Library song."
            label={visualReference ? 'Replace visual reference' : 'Attach your visual'}
            onChoose={chooseVisualReference}
            onRemove={removeVisualReference}
          />
          {visualReferenceError ? <p role="alert" className="mt-2 text-xs text-vx-danger">{visualReferenceError}</p> : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <ControlPopover closeLabel={t('create.oneScreen.close')} icon="musicNote" label={t('create.oneScreen.song')} value={song?.title}>
            <VideoSongStep hidePart initialSongList={form.initialSongList} song={song} part={part} picking={form.picking} error={form.songError} onRetry={form.retrySong} onPick={form.choose} onChange={form.changeSong} onPart={form.changePart} />
            <Link href="/app/music/create" className={`${SECONDARY} mt-3`}>{t('app.music.video.song.create')}</Link>
          </ControlPopover>
          {song && <>
            <ControlPopover closeLabel={t('create.oneScreen.close')} icon="timer" label={t('app.music.video.part.length')} value={t('app.music.video.part.seconds', { count: part.lengthSeconds })}>
              <PartPicker song={song} part={part} onPart={form.changePart} />
            </ControlPopover>
            <ControlPopover closeLabel={t('create.oneScreen.close')} icon="frameCorners" label={t('app.music.video.part.shape')} value={part.aspect}>
              <div className="flex gap-2">{['9:16', '16:9'].map(aspect => <button key={aspect} type="button" aria-pressed={part.aspect === aspect} onClick={() => form.changePart({ aspect })} className={`${SECONDARY} aria-pressed:border-vx-accent`}>{aspect}</button>)}</div>
            </ControlPopover>
            <ControlPopover closeLabel={t('create.oneScreen.close')} icon="sliders" label={t('create.oneScreen.more')} wide keepMounted open={moreOpen} onOpenChange={setMoreOpen}>
              <VideoMoreControls form={form} beats={beats} speech={speech} beatChoice={beatChoice} setBeatChoice={setBeatChoice} applyTemplate={applyTemplate} touched={touched} setTouched={setTouched} fresh={fresh} characterProblem={characterProblem} shotProblems={shotProblems} quote={quote} />
            </ControlPopover>
          </>}
        </div>
      </section>
      {song ? <VideoReceipt oneScreen quote={quote} quoting={quoting} quoteError={quoteError} press={press} canQuote={complete} boughtAs={boughtAs} onQuote={askQuote} onPress={() => { if (!quote || !complete || press.held || press.busy) return; form.markPressed(quote.quote_id); press.press(quote); }} pressLabel={t('app.music.video.receipt.make')} />
        : <div className="space-y-3"><p className="text-xs text-vx-fg-muted">{t('app.music.video.receipt.before')}</p><PricedCreateButton disabled label={t('create.oneScreen.chooseSong')} /></div>}
    </CreatePageLayout>
  );
}

function VideoLibraryLink() {
  const { t } = useVideoText();
  return <div className="flex gap-2">
    <Link href="/app/canvas?starter=music-video" aria-label={t('app.film.canvas.openMusicCanvas')} title={t('app.film.canvas.openMusicCanvas')} className="grid min-h-11 min-w-11 place-items-center rounded-xl border border-vx-border bg-vx-panel text-vx-fg-muted focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="slate" size={20} /></Link>
    <Link href="/app/music/videos" aria-label={t('app.music.video.back')} title={t('app.music.video.back')} className="grid min-h-11 min-w-11 place-items-center rounded-xl border border-vx-border bg-vx-panel text-vx-fg-muted focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="books" size={20} /></Link>
  </div>;
}

export function VideoNew({ initialSong = null, beats = false, speech = false }) {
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
    <div data-testid="music-video-workbench">
      {account && !startedId ? <VideoForm key={account} account={account} initialSong={initialSong} beats={beats} speech={speech} onStarted={start} headingRef={heading} />
        : <VideoFinished account={account} startedId={startedId} heading={heading} onNew={() => setStarted(null)} />}
    </div>
  );
}

function VideoFinished({ account, startedId, heading, onNew }) {
  const { t } = useVideoText();
  const { balance } = useVideoBalance(account);
  return <CreatePageLayout title={t('app.music.video.new.title')} balance={balance} headingRef={heading} modes={<VideoLibraryLink />}
    results={account && startedId ? <VideoBody key={`${account}:${startedId}`} account={account} id={startedId} enabled /> : null}>
    {account && startedId ? <button type="button" onClick={onNew} className={SECONDARY}>{t('app.music.video.new.title')}</button>
      : account === null ? <VideoSignIn /> : <div aria-hidden="true" className="vx-shimmer h-48 rounded-2xl bg-vx-panel" />}
  </CreatePageLayout>;
}
