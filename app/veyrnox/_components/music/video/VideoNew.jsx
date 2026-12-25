'use client';

import Link from 'next/link';
import { startingSong, refusedStartingSong } from '../../../_lib/music/video/startingSong.mjs';
import { recentSongs } from '../../../_lib/music/recentSongs.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { CHARACTER_MAX, LOOK_MAX, MAX_SECONDS, SHOT_MAX, buildStoryboard, partBounds, refitStoryboard, songSinger, textProblem } from '../../../_lib/music/video/storyboard.mjs';
import { migrateLegacyForm, overflowingShots, styleDirection, videoRequest } from '../../../_lib/music/video/promptRules.mjs';
import { MUSIC_VIDEO_DRAFT, takeLandingDraft } from '../../../_lib/landingDraft';
import { plainPrompt } from '../../../_lib/plainPrompt.mjs';
import { useCatalog } from '../../../_lib/useCatalog';
import { MUSIC_VIDEO_MODEL, MUSIC_VIDEO_RESOLUTIONS, chosenModelId, modelForShape, promptMaxOf } from '../../../_lib/music/video/model.mjs';
import { validCuts } from '../../../_lib/music/video/cutsCaptions.mjs';
import englishMusicVideo from '../../../../../lib/i18n/messages/app/en/music-video.mjs';
import { DRAFT_FORMAT, clearVideoDraft, matchesVideoDraft, pressedWith, readVideoDraft, readVideoIdea, saveVideoDraft, saveVideoIdea, saveVideoWords } from './VideoDraft';
import { VideoBody } from './VideoDetail';
import { VideoPending } from './VideoPending';
import { CARD, SECONDARY, VideoSignIn, useVideoText } from './VideoParts';
import { VideoModelChoice } from './VideoModelChoice';
import { VideoReceipt } from './VideoReceipt';
import { VideoOwnAudio } from './VideoOwnAudio';
import { VideoSongReference } from './VideoSongReference';
import { VideoSongStep, PartPicker } from './VideoSongStep';
import { useMusicVideoAccount } from './useMusicVideoAccount';
import { useVideoPress, videoPressStore } from './useVideoPress';
import { Icon } from '../../Icon';
import { CreatePageLayout } from '../../create/CreatePageLayout';
import { PromptBox } from '../../create/PromptBox';
import { MusicKindTabs } from '../../create/KindChoices';
import { useOneCreateBox } from '../../OneCreateBoxFlag';
import { PromptCount, PromptOver } from '../../PromptCount';
import { DictateButton, EnhanceButton, appendSpoken } from '../../PromptTools';
import { useI18n } from '../../../../../components/I18nProvider';
import { ControlPopover } from '../../create/ControlPopover';
import { PricedCreateButton } from '../../create/PricedCreateButton';
import { VideoMoreControls } from './VideoMoreControls';
import { useVideoBalance } from './useVideoBalance';
import { songJobId } from '../../../_lib/music/video/lyricTiming.mjs';
import { templateById } from '../../../_lib/music/video/templates.mjs';
import { PromptAssetPicker } from '../../PromptAssetPicker';
import { LibraryPicker } from '../../LibraryPicker';

const FIRST_PART = { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' };
const NO_BEATS = Object.freeze({ cutsMs: null, captions: null, captionStyle: null });
const englishText = (key) => englishMusicVideo[key] ?? '';

// A browser that blocks storage opens the form empty.
function wordsFromHome() {
  try { return takeLandingDraft(window.sessionStorage, MUSIC_VIDEO_DRAFT); } catch { return null; }
}

// A draft kept before format 2 put the style's text into its prompt. It is read as the style with an empty prompt (A9).
// A draft that was already sent keeps its own form, so its quote still matches.
function restoredDraft(account, t) {
  const kept = readVideoDraft(account);
  if (!kept || kept.pressed || kept.format === DRAFT_FORMAT) return kept;
  return { ...kept, ...migrateLegacyForm(kept, t) };
}

function useVideoForm({ account, initialSong, models, ownAudio }) {
  const { t } = useVideoText();
  const [song, setSong] = useState(null);
  const [initialSongList, setInitialSongList] = useState(null);
  const [part, setPart] = useState(FIRST_PART);
  const [lookId, setLookId] = useState(null);
  const [templateId, setTemplateId] = useState(null);
  const [look, setLook] = useState('');
  // null is the default model, so a draft kept before there was a choice reads the same.
  const [modelId, setModelId] = useState(null);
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
  // Shape and quality chosen before a song is picked: a song chosen later keeps them (MUSIC-VIDEO-FORM-01, S4).
  const formatTouched = useRef(false);
  const partNow = useRef(part);
  partNow.current = part;
  // The typed and chosen values as they are now: a song picked later keeps them when no saved draft holds the song.
  const inputs = useRef(null);
  // Words typed in the home prompt box: a song that loads later keeps them, also over a saved draft's prompt.
  const fromHome = useRef(false);
  inputs.current = { lookId, templateId, look, modelId, mvMode, character, lyricGuide };

  // The model the video is made with. With musicVideoModels off it is always the default, also for a restored draft.
  const modelOf = useCallback((id, aspect) => (models ? modelForShape(id, aspect) : MUSIC_VIDEO_MODEL), [models]);
  // The shot length of the model decides how many shots there are, so every refill of the storyboard needs it.
  const refit = useCallback((nextSong, nextPart, current, useLyrics = true, nextMode = 'story', template = null, id = null) => refitStoryboard(current,
    buildStoryboard(t, { lyrics: useLyrics ? nextSong.lyrics : null, part: { ...nextPart, durationMs: nextSong.durationMs }, mode: nextMode, templateId: template, shotSeconds: modelOf(id, nextPart.aspect).shotSeconds })), [t, modelOf]);

  // The server decides whether a song can be used and how long it is.
  const choose = useCallback(async (picked, automatic = false, personEdit = true) => {
    const kept = restoredDraft(account, t);
    const draft = kept?.song.versionId === picked.version_id ? kept : null;
    setLast(picked);
    const mine = (asked.current += 1);
    setPicking(picked.version_id); setSongError(null);
    try {
      const body = await gatewayFetch(`/music/videos/song?${picked.own ? 'source_id' : 'version_id'}=${encodeURIComponent(picked.version_id)}`);
      if (asked.current !== mine) return;
      const saved = draft?.part || (picked.own ? { ...FIRST_PART, lengthSeconds: MAX_SECONDS } : FIRST_PART);
      const wanted = formatTouched.current ? { ...saved, aspect: partNow.current.aspect, resolution: partNow.current.resolution } : saved;
      const bounds = partBounds(body.duration_ms, wanted.startMs, wanted.lengthSeconds);
      if (!bounds) { if (!automatic) setSongError({ code: 'song_too_short' }); return; }
      const next = { versionId: picked.version_id, title: picked.title, audioUrl: picked.audio_url, jobId: songJobId(picked), durationMs: body.duration_ms, lyrics: body.lyrics,
        singer: songSinger(picked.about) ?? picked.singer ?? null, ...(picked.own ? { own: true } : {}) };
      const nextPart = { startMs: bounds.startMs, lengthSeconds: bounds.lengthSeconds, aspect: wanted.aspect,
        resolution: ['720p', '1080p'].includes(wanted.resolution) ? wanted.resolution : '720p' };
      const now = draft ?? inputs.current;
      const nextLyricGuide = now.lyricGuide !== false;
      const nextLook = (fromHome.current && inputs.current.look) || now.look;
      edited.current = personEdit || fromHome.current;
      fromHome.current = false;
      saveVideoIdea(account, null);
      setSong(next); setPart(nextPart); setLookId(now.lookId ?? null); setLook(nextLook ?? ''); setModelId(now.modelId ?? null);
      const nextMode = now.mvMode ?? 'story';
      setMvMode(nextMode); setCharacter(now.character ?? ''); setLyricGuide(nextLyricGuide);
      const nextTemplate = templateById(now.templateId)?.id ?? null;
      setTemplateId(nextTemplate);
      setBoard(refit(next, nextPart, draft?.board ?? null, nextLyricGuide, nextMode, nextTemplate, now.modelId));
      // A saved draft's cuts and captions belong to its part; a part the song no longer allows starts without them. Cuts also
      // belong to the shot length: they go when the model is no longer offered.
      const samePart = draft && bounds.startMs === wanted.startMs && bounds.lengthSeconds === wanted.lengthSeconds;
      const keptCuts = draft && validCuts(draft.cutsMs, nextPart.lengthSeconds, modelOf(draft.modelId, nextPart.aspect).shotSeconds) ? draft.cutsMs : null;
      setBeat(samePart ? { cutsMs: keptCuts, captions: draft.captions, captionStyle: draft.captionStyle } : NO_BEATS);
    } catch (error) { if (asked.current === mine && !(automatic && refusedStartingSong(error))) setSongError(error); }
    finally { if (asked.current === mine) setPicking(null); }
  }, [account, refit, modelOf, t]);

  useEffect(() => {
    let live = true;
    edited.current = false;
    // A form that was bought is finished: the page starts empty.
    if (videoPressStore(account).bought(readVideoDraft(account)?.pressed)) clearVideoDraft(account);
    // A draft on the person's own audio waits while uploads are closed.
    const kept = readVideoDraft(account);
    const draft = kept?.song.own && !ownAudio ? null : kept;
    const start = async () => {
      const words = wordsFromHome() ?? readVideoIdea(account);
      if (words) { fromHome.current = true; inputs.current = { ...inputs.current, look: words }; setLook(words); saveVideoIdea(account, words); }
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
            ? { version_id: selected.song.versionId, title: selected.song.title, audio_url: selected.song.audioUrl, singer: selected.song.singer, own: selected.song.own }
            : selected.song, !selected.resumeDraft, false);
        } catch (error) {
          if (!live) return;
          setInitialSongList({ songs: [], error });
          const selected = startingSong({ songs: [], draft });
          if (selected) await choose({ version_id: selected.song.versionId, title: selected.song.title, audio_url: selected.song.audioUrl, singer: selected.song.singer, own: selected.song.own }, false, false);
        }
      }
    };
    const timer = window.setTimeout(start, 0);
    return () => { live = false; asked.current += 1; window.clearTimeout(timer); };
    // Once per account and link: a later language change must not reload the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, initialSong]);

  useEffect(() => {
    if (edited.current && song && board) saveVideoDraft(account, { song: { versionId: song.versionId, title: song.title, audioUrl: song.audioUrl, singer: song.singer, own: song.own }, part, lookId, templateId, look, modelId, mvMode, character, lyricGuide, board, ...beat });
  }, [account, song, part, lookId, templateId, look, modelId, mvMode, character, lyricGuide, board, beat]);

  useEffect(() => { if (fromHome.current && !song) saveVideoIdea(account, look); }, [account, song, look]);

  const changePart = (patch) => {
    if (!song) { formatTouched.current = true; setPart((was) => ({ ...was, ...patch })); return; }
    const merged = { ...part, ...patch };
    const bounds = partBounds(song.durationMs, merged.startMs, merged.lengthSeconds);
    const next = { ...merged, startMs: bounds.startMs, lengthSeconds: bounds.lengthSeconds };
    setPart(next); setBeat(NO_BEATS); setBoard((current) => refit(song, next, current, lyricGuide, mvMode, templateId, modelId));
  };
  // Another shot length is another number of shots: the shots are refilled (an edited one stays) and the cuts are chosen again.
  const chooseModel = (id) => {
    setModelId(chosenModelId(id));
    if (modelOf(id, part.aspect).shotSeconds === modelOf(modelId, part.aspect).shotSeconds) return;
    setBeat(NO_BEATS);
    setBoard((current) => (song && current ? refit(song, part, current, lyricGuide, mvMode, templateId, id) : current));
  };
  // Choosing a style, an idea or a template never touches the typed prompt, the character or an edited shot (A1).
  const chooseLook = (id) => { setLookId(id); setTemplateId(null); };
  const changeMode = (value) => { setMvMode(value); setBoard((current) => (song && current ? refit(song, part, current, lyricGuide, value, templateId, modelId) : current)); };
  const chooseIdea = (idea) => { changeMode(idea.mode); chooseLook(idea.lookId); };
  // A template sets the mode and the style. The prompt, the character and any edited shot stay as they are.
  const chooseTemplate = (tpl) => {
    setTemplateId(tpl.id); setMvMode(tpl.mode); setLookId(null);
    setBoard((current) => (song && current ? refit(song, part, current, lyricGuide, tpl.mode, tpl.id, modelId) : current));
  };
  const changeLyricGuide = (value) => { setLyricGuide(value); setBoard((current) => refit(song, part, current, value, mvMode, templateId, modelId)); };
  const editShot = (index, text) => setBoard((current) => ({ shots: current.shots.map((s, i) => (i === index ? text : s)), edited: current.edited.map((e, i) => (i === index ? true : e)) }));
  return {
    initialSongList: initialSong ? undefined : initialSongList, song, part, lookId, templateId, look, modelId, mvMode, character, lyricGuide, board, beat, setBeat, picking, songError, choose,
    retrySong: last && songError && ![404, 422].includes(songError.status) && songError.code !== 'song_too_short' ? () => choose(last) : undefined,
    markPressed: (quoteId) => saveVideoDraft(account, { song: { versionId: song.versionId, title: song.title, audioUrl: song.audioUrl, singer: song.singer, own: song.own }, part, lookId, templateId, look, modelId, mvMode, character, lyricGuide, board, ...beat, pressed: quoteId, pressedWords: { prompt: look, character } }, { markPressed: true }),
    edit, changePart: edit(changePart), chooseLook: edit(chooseLook), chooseIdea: edit(chooseIdea), chooseTemplate: edit(chooseTemplate), editShot: edit(editShot), setLook: edit(setLook), chooseModel: edit(chooseModel), modelOf, changeMode: edit(changeMode), setCharacter: edit(setCharacter), changeLyricGuide: edit(changeLyricGuide),
    changeSong: () => { edited.current = false; setInitialSongList(undefined); asked.current += 1; setPicking(null); setSong(null); setSongError(null); },
    resetBoard: edit(() => setBoard(refit(song, part, null, lyricGuide, mvMode, templateId, modelId))),
  };
}

function beatBody({ cutsMs, captions, captionStyle }) {
  return { ...(cutsMs ? { cuts_ms: cutsMs } : {}), ...(captions ? { captions, caption_style: captionStyle } : {}) };
}

function problemText(t, problem) { return problem ? t(`app.music.video.problem.${problem}`) : null; }

function VideoForm({ account, initialSong, beats, speech, models, ownAudio, onStarted, headingRef }) {
  const { t, number } = useVideoText();
  const locale = useI18n()?.locale;
  const { balance, captureBalance, seedBalance } = useVideoBalance(account);
  const oneBox = useOneCreateBox();
  const form = useVideoForm({ account, initialSong, models, ownAudio });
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
  // With musicVideoModels off the choice is not shown and not sent: a restored draft is made with the default model.
  const model = form.modelOf(form.modelId, part.aspect);
  // The prompt limit of the chosen model, read where Create a Video reads it: the catalog.
  const { models: catalog } = useCatalog();
  const promptMax = promptMaxOf(model, catalog);
  const enlarged = part.resolution === '1080p' && model.shotResolution !== '1080p';
  // The join renders at the chosen quality, so 1080p shots joined at 720p give a 720p video (UAT 22 Dec I-15).
  const joinedDown = part.resolution === '720p' && model.shotResolution === '1080p';
  const [quoted, setQuoted] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState(null);
  const [refused, setRefused] = useState(null);
  const [touched, setTouched] = useState({});
  const asked = useRef(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [visualReference, setVisualReference] = useState(null);
  const [pickingVisual, setPickingVisual] = useState(false);
  const [visualReferenceError, setVisualReferenceError] = useState('');
  const visualReferenceUrl = useRef('');
  const autoQuoted = useRef(new Set());
  const quoteInFlight = useRef(null);
  const quoteAction = useRef(null);
  const press = useVideoPress({ account, onAccepted: (id) => { saveVideoWords(account, id, readVideoDraft(account)?.pressedWords); onStarted(id); return true; } });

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
    setVisualReference({ label: file.name, url: visualReferenceUrl.current });
    setVisualReferenceError('');
  }

  function chooseLibraryVisual({ label, url }) {
    removeVisualReference();
    setVisualReference({ label, url, fromLibrary: true });
    setPickingVisual(false);
  }

  function removeVisualReference() {
    if (visualReferenceUrl.current) URL.revokeObjectURL(visualReferenceUrl.current);
    visualReferenceUrl.current = '';
    setVisualReference(null);
    setVisualReferenceError('');
  }

  // The request is built by the shared rules: the text quoted is exactly the text sent (MUSIC-VIDEO-FORM-01, A3 and A5).
  const request = song && board ? videoRequest({ versionId: song.versionId, own: song.own, part, mvMode, singer: song.singer ?? null, style: styleDirection(form, englishText), character, prompt: look, shots: board.shots, model: model.id, beat: beatBody(beat) }) : null;
  const body = request ? JSON.stringify(request) : null;
  const productionLook = request?.look ?? '';
  // A shot that the prompt and character push past the shot limit is named, with how far over it is (A4). Never cut silently.
  const overflow = request ? overflowingShots(board.shots, { prompt: look, character }, { look: productionLook, model }) : [];
  // The prompt is what pushed a shot over: the prompt box says so, so nothing opens over the text being typed.
  const promptOverflow = overflow.length > 0 && overflowingShots(board.shots, { character }, { look: productionLook, model }).length === 0
    ? overflow.reduce((worst, item) => (item.over > worst.over ? item : worst)) : null;
  // A quote belongs to exactly the form it was asked for.
  const quote = quoted && quoted.body === body ? quoted.quote : null;
  const fresh = refused && refused.body === body && !press.held ? refused : null;
  // The prompt is optional: a style alone is enough to continue (A9), so an empty prompt is no problem on its own.
  const sentPrompt = plainPrompt(look), lookLength = [...sentPrompt].length;
  const lookProblem = sentPrompt ? textProblem(sentPrompt, promptMax) : null;
  const hasWords = look.trim() !== '' || styleDirection(form, englishText) !== '';
  const characterProblem = character ? textProblem(character, CHARACTER_MAX) : null;
  const productionLookProblem = textProblem(productionLook, LOOK_MAX);
  const shotProblems = (board?.shots || []).map((shot) => textProblem(shot, SHOT_MAX));
  const overText = (item) => t('app.music.video.problem.shotOver', { n: number(item.ordinal), over: number(item.over), max: number(item.max) });
  const shotNotes = (board?.shots || []).map((_, i) => {
    if (shotProblems[i]) return problemText(t, shotProblems[i]);
    const over = overflow.find((item) => item.ordinal === i + 1);
    return over ? overText(over) : null;
  });
  const hiddenProblem = Boolean(characterProblem || shotProblems.some(Boolean) || (overflow.length && !promptOverflow));
  const complete = Boolean(body) && hasWords && !lookProblem && !characterProblem && !productionLookProblem && shotProblems.every((p) => !p) && overflow.length === 0;
  const clearPressError = press.clearError;
  useEffect(() => { asked.current += 1; setQuoting(false); setQuoteError(null); clearPressError(); }, [body, clearPressError]);
  useEffect(() => {
    if (hiddenProblem) setMoreOpen(true);
  }, [hiddenProblem]);
  useEffect(() => {
    if (!fresh) return undefined;
    if (fresh.at !== 'unknown') setMoreOpen(true);
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(fresh.at === 'look' ? 'video-style' : typeof fresh.at === 'number' ? `video-shot-${fresh.at + 1}` : null)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fresh]);

  const askQuote = async () => {
    if (press.held || !complete || quoteInFlight.current === body) return;
    quoteInFlight.current = body;
    autoQuoted.current.clear();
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
        // A refused look identifies the style choice, not the character direction.
        const ordinal = Number(error.body?.ordinal);
        const at = error.body?.field === 'look' ? 'look' : error.body?.field === 'shot' && Number.isInteger(ordinal) && ordinal >= 1 ? ordinal - 1 : 'unknown';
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

  const keepIdea = () => matchesVideoDraft(account, { song, part, lookId: form.lookId, templateId: form.templateId,
    look, modelId: form.modelId, mvMode, character, lyricGuide, board, ...form.beat });
  const boughtAs = body ? press.bought(pressedWith(account, { song, part, lookId: form.lookId, templateId: form.templateId, look, modelId: form.modelId, mvMode, character, lyricGuide, board, ...form.beat })) : null;

  const receipt = song ? <div className="space-y-2"><p data-testid="music-video-settings" className="text-xs text-vx-fg-muted">{t('app.music.video.receipt.settings', { model: model.name, shape: part.aspect, length: t('app.music.video.part.seconds', { count: part.lengthSeconds }), quality: part.resolution })}{enlarged ? <span className="block">{t('app.music.video.quality.enlarged')}</span> : null}{joinedDown ? <span className="block">{t('app.music.video.quality.finalBelowShots', { model: model.name })}</span> : null}</p><VideoReceipt oneScreen keepIdea={keepIdea} quote={quote} quoting={quoting} quoteError={fresh && fresh.at !== 'unknown' && quoteError?.code === 'text_refused' ? null : quoteError}press={press} canQuote={complete} boughtAs={boughtAs} onQuote={askQuote} onPress={() => { if (!quote || !complete || press.held || press.busy) return; form.markPressed(quote.quote_id); press.press(quote); }} pressLabel={t('app.music.video.receipt.make')} /></div>
    : <div className="space-y-3"><p className="text-xs text-vx-fg-muted">{t('app.music.video.receipt.before')}</p><PricedCreateButton disabled label={t('create.oneScreen.chooseSong')} /></div>;
  return (
    <CreatePageLayout stacked={oneBox} title={t('app.music.video.new.title')} balance={balance} headingRef={headingRef} modes={<VideoLibraryLink />} results={<VideoPending press={press} />}>
      <div data-testid={oneBox ? 'create-one-box' : undefined} className={oneBox ? 'vx-prompt-ring' : undefined}><section data-testid="music-video-composer" aria-label={t('app.music.video.new.title')} className={`${CARD} p-4`}>
        <div data-testid="music-video-direction">
          {/* The same prompt box as Create a Video, with the song added as its reference. Text over the limit is kept whole and said. */}
          <PromptBox id="video-look" inset={oneBox} value={look} onChange={(event) => form.setLook(event.target.value)} aria-label={t('mobile.prompt')} placeholder={t('app.music.video.look.help')}
            aria-describedby={`video-look-count${lookProblem || promptOverflow ? ' video-look-problem' : ''}`} aria-invalid={lookProblem ? true : undefined}
            counter={<PromptCount id="video-look-count" t={t} locale={locale} used={lookLength} max={promptMax} />}
            footer={<><EnhanceButton text={look} disabled={!song} /><DictateButton onText={(spoken) => form.setLook((current) => appendSpoken(current, spoken))} /></>}>
            <div className="px-4 pb-3">
              <ControlPopover pinnedPrompt={look} promptLabel={t('app.music.video.look.label')} closeLabel={t('create.oneScreen.close')} icon="musicNote" label={t('app.music.video.song.reference')} value={song?.title}>
                <VideoSongStep hidePart initialSongList={form.initialSongList} song={song} part={part} picking={form.picking} error={form.songError} onRetry={form.retrySong} onPick={form.choose} onChange={form.changeSong} onPart={form.changePart} />
                <Link href="/app/music/create" className={`${SECONDARY} mt-3`}>{t('app.music.video.song.create')}</Link>
              </ControlPopover>
              <VideoSongReference song={song} part={part} />
            </div>
          </PromptBox>
          {lookLength > promptMax ? <div id="video-look-problem"><PromptOver t={t} locale={locale} used={lookLength} max={promptMax} className="mt-2 text-sm" /></div>
            : lookProblem ? <p id="video-look-problem" role="alert" className="mt-2 text-sm text-vx-danger">{problemText(t, lookProblem)}</p>
              : promptOverflow ? <p id="video-look-problem" data-testid="music-video-prompt-overflow" role="alert" className="mt-2 text-sm text-vx-danger">{overText(promptOverflow)}</p> : null}
        </div>
        {ownAudio ? <VideoOwnAudio chosen={song?.own ? song : null} picking={form.picking} songError={form.songError} onRetry={form.retrySong} disabled={Boolean(press.held || press.busy)} onUse={form.choose} onRemoved={form.changeSong} /> : null}
        <div className="mt-3">
          <PromptAssetPicker
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            assets={visualReference ? [{ id: 'visual-reference', kind: 'image', label: visualReference.label, fromLibrary: visualReference.fromLibrary, detail: 'Authorised visual reference', previewUrl: visualReference.url }] : []}
            hint="Attach an image you own or may use beside the prompt. It stays in this browser draft; paid rendering still uses the written direction and selected Music Library song."
            label={visualReference ? 'Replace visual reference' : 'Attach your visual'}
            onChoose={chooseVisualReference}
            onLibrary={() => setPickingVisual(true)}
            onRemove={removeVisualReference}
            error={visualReferenceError}
          />
          {pickingVisual ? <LibraryPicker kind="image" onPick={chooseLibraryVisual} onClose={() => setPickingVisual(false)} /> : null}
        </div>
        {oneBox ? <div className="mt-3"><MusicKindTabs making="musicVideo" words={look} /></div> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {/* The settings sit on the form before a song is picked, in the order of Create a Video: Model, Length, Shape, Quality (S1). */}
          <ControlPopover pinnedPrompt={look} promptLabel={t('app.music.video.look.label')} closeLabel={t('create.oneScreen.close')} icon="cube" label={t('app.music.video.model.label')} value={model.name}>
            <VideoModelChoice choice={models} value={model.id} aspect={part.aspect} onChoose={form.chooseModel} />
          </ControlPopover>
          <ControlPopover pinnedPrompt={look} promptLabel={t('app.music.video.look.label')} closeLabel={t('create.oneScreen.close')} icon="timer" label={t('app.music.video.part.length')} disabled={!song} value={t('app.music.video.part.seconds', { count: part.lengthSeconds })}>
            {song ? <PartPicker song={song} part={part} onPart={form.changePart} /> : null}
          </ControlPopover>
          <ControlPopover pinnedPrompt={look} promptLabel={t('app.music.video.look.label')} closeLabel={t('create.oneScreen.close')} icon="frameCorners" label={t('app.music.video.part.shape')} value={part.aspect}>
            <div className="flex gap-2">{model.aspects.map(aspect => <button key={aspect} type="button" aria-pressed={part.aspect === aspect} onClick={() => form.changePart({ aspect })} className={`${SECONDARY} aria-pressed:border-vx-accent`}>{aspect}</button>)}</div>
            {model.aspects.length === 1 ? <p className="mt-3 text-xs leading-5 text-vx-fg-muted">{t('app.music.video.model.onlyShape', { model: model.name, shape: model.aspects[0] })}</p> : null}
          </ControlPopover>
          <ControlPopover pinnedPrompt={look} promptLabel={t('app.music.video.look.label')} closeLabel={t('create.oneScreen.close')} icon="sparkle" label={t('app.music.video.output.quality')} value={part.resolution}>
            <div role="group" aria-label={t('app.music.video.output.quality')} className="flex flex-wrap gap-2">{MUSIC_VIDEO_RESOLUTIONS.map(res => <button key={res} type="button" aria-pressed={part.resolution === res} onClick={() => form.changePart({ resolution: res })} className={`${SECONDARY} aria-pressed:border-vx-accent`}>{res}</button>)}</div>
            {enlarged ? <p className="mt-3 text-xs leading-5 text-vx-fg-muted">{t('app.music.video.quality.enlarged')}</p> : null}
            {joinedDown ? <p data-testid="music-video-final-quality" className="mt-3 text-xs leading-5 text-vx-fg-muted">{t('app.music.video.quality.finalBelowShots', { model: model.name })}</p> : null}
          </ControlPopover>
          {song && <ControlPopover pinnedPrompt={look} promptLabel={t('app.music.video.look.label')} closeLabel={t('create.oneScreen.close')} icon="sliders" label={t('create.oneScreen.more')} wide keepMounted open={moreOpen} onOpenChange={setMoreOpen}>
            <VideoMoreControls form={form} beats={beats} speech={speech} beatChoice={beatChoice} setBeatChoice={setBeatChoice} applyTemplate={applyTemplate} touched={touched} setTouched={setTouched} shotSeconds={model.shotSeconds} fresh={fresh} characterProblem={characterProblem} shotNotes={shotNotes} quote={quote} />
          </ControlPopover>}
        </div>
        {song ? null : <p className="mt-2 text-xs text-vx-fg-muted">{t('app.music.video.part.needsSong')}</p>}
        {/* The server holds each account to two open videos (TOO_MANY_OPEN); say so before the third is pressed (UAT 22 Dec I-14). */}
        <p data-testid="music-video-open-limit" className="mt-2 text-xs text-vx-fg-muted">{t('app.music.video.limit.open')}</p>
        {oneBox ? <div className="mt-3">{receipt}</div> : null}
      </section></div>
      {oneBox ? null : receipt}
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

export function VideoNew({ initialSong = null, beats = false, speech = false, models = false, ownAudio = false }) {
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
      {account && !startedId ? <VideoForm key={account} account={account} initialSong={initialSong} beats={beats} speech={speech} models={models} ownAudio={ownAudio} onStarted={start} headingRef={heading} />
        : <VideoFinished account={account} startedId={startedId} heading={heading} onNew={() => setStarted(null)} />}
    </div>
  );
}

function VideoFinished({ account, startedId, heading, onNew }) {
  const { t } = useVideoText();
  const oneBox = useOneCreateBox();
  const { balance } = useVideoBalance(account);
  return <CreatePageLayout stacked={oneBox} title={t('app.music.video.new.title')} balance={balance} headingRef={heading} modes={<VideoLibraryLink />}
    results={account && startedId ? <VideoBody key={`${account}:${startedId}`} account={account} id={startedId} enabled /> : null}>
    {oneBox ? <MusicKindTabs making="musicVideo" /> : null}
    {account && startedId ? <button type="button" onClick={onNew} className={SECONDARY}>{t('app.music.video.new.title')}</button>
      : account === null ? <VideoSignIn /> : <div aria-hidden="true" className="vx-shimmer h-48 rounded-2xl bg-vx-panel" />}
  </CreatePageLayout>;
}
