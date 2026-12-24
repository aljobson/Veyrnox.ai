import { useCallback, useEffect, useRef, useState } from 'react';
import { startingSong, refusedStartingSong } from '../../../../../../app/veyrnox/_lib/music/video/startingSong.mjs';
import { MUSIC_ASSET_PATH } from '../validate';
import type { MusicSongRow } from '../types';
import { getSong, listSongs } from '../client';
import { asVideoError, readVideoSong } from './client';
import { boughtWith, clearVideoDraft, markDraftPressed, pressedWith, loadVideoDraft, readVideoDraft, saveVideoDraft, saveVideoIdea, type DraftSong, type VideoDraft } from './drafts';
import { probeOwnAudio } from './ownAudio';
import { videoPressStore } from './pressStorage';
import { MAX_SECONDS, buildStoryboard, chosenModelId, modelForShape, MUSIC_VIDEO_MODEL, partBounds, refitStoryboard, templateById, validResolution, type Board, type MusicVideoMode, type MusicVideoTemplate, type Part } from './shared';
import { plainT } from './text';
import type { VideoError } from './types';
import type { VideoAccount } from './useVideoAccount';

export type FormSong = DraftSong & { readonly durationMs: number; readonly lyrics: string | null };
const FIRST_PART: Part = { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' };
const refit = (song: FormSong, part: Part, current: Board | null, lyricGuide = true, mode: MusicVideoMode = 'story', templateId: string | null = null, shotSeconds = MUSIC_VIDEO_MODEL.shotSeconds): Board =>
    refitStoryboard(current, buildStoryboard(plainT, { lyrics: lyricGuide ? song.lyrics : null, part: { ...part, durationMs: song.durationMs }, mode, templateId, shotSeconds }));

/** The four steps of a new music video, kept per account so that leaving does not lose them. */
export function useVideoForm({ account, gateway, api }: VideoAccount, initialSong: string | null, songOf: (song: MusicSongRow) => DraftSong | null, modelsEnabled = false) {
    const [initialSongList, setInitialSongList] = useState<{ songs: readonly MusicSongRow[]; error: VideoError | null } | null | undefined>(null);
    const [song, setSong] = useState<FormSong | null>(null);
    const [part, setPart] = useState<Part>(FIRST_PART);
    const [lookId, setLookId] = useState<string | null>(null);
    // The typed prompt (the look box). A style chip never writes into it (MUSIC-VIDEO-FORM-01, A1).
    const [look, setLook] = useState('');
    const [modelId, setModelId] = useState<string | null>(null);
    const [mvMode, setMvMode] = useState<MusicVideoMode>('story');
    const [character, setCharacter] = useState('');
    const [lyricGuide, setLyricGuide] = useState(true);
    const [board, setBoard] = useState<Board | null>(null);
    const [templateId, setTemplateId] = useState<string | null>(null);
    const [picking, setPicking] = useState<string | null>(null);
    const [songError, setSongError] = useState<VideoError | null>(null);
    const [last, setLast] = useState<DraftSong | null>(null);
    const [ready, setReady] = useState(false);
    const asked = useRef(0);
    const edited = useRef(false);
    const edit = <A extends unknown[], R>(action: (...args: A) => R) => (...args: A): R => { edited.current = true; return action(...args); };
    // Shape and quality chosen before a song is picked: a song picked later keeps them (S4).
    const pendingPrompt = useRef<string | null>(null);
    // Keep the raw id until the song arrives. Explicit Lite and no choice both serialize as null.
    const pendingModel = useRef<string | null>(null);
    // Only explicit edits override a late draft. Opening the sheet is read-only.
    const pendingFormat = useRef<{ aspect?: Part['aspect']; resolution?: Part['resolution'] }>({});
    const partNow = useRef(part);

    // The server decides whether a song can be used and how long it is.
    const choose = useCallback(async (picked: DraftSong, automatic = false, personEdit = true) => {
        const kept = readVideoDraft(account);
        const draft = kept?.song.versionId === picked.versionId ? kept : null;
        setLast(picked);
        const mine = (asked.current += 1);
        setPicking(picked.versionId); setSongError(null);
        try {
            const read = await readVideoSong(gateway, picked.versionId, picked.own);
            if (asked.current !== mine) return;
            const saved = draft?.part ?? (picked.own ? { ...FIRST_PART, lengthSeconds: MAX_SECONDS } : FIRST_PART);
            const wanted = { ...saved, ...pendingFormat.current };
            const bounds = partBounds(read.durationMs, wanted.startMs, wanted.lengthSeconds);
            if (!bounds) { if (!automatic) setSongError({ code: 'song_too_short' }); return; }
            const next = { ...picked, ...read };
            const nextPart: Part = { startMs: bounds.startMs, lengthSeconds: bounds.lengthSeconds, aspect: wanted.aspect, resolution: validResolution(wanted.resolution) };
            // A person can type while the song is still loading. Read their latest edit after the await.
            const typed = pendingPrompt.current;
            pendingPrompt.current = null;
            saveVideoIdea(account, null);
            const now: Pick<VideoDraft, 'lookId' | 'look' | 'modelId' | 'mvMode' | 'character' | 'lyricGuide' | 'templateId'> = draft ?? { lookId: null, look: '', modelId: null, mvMode: 'story', character: '', lyricGuide: true, templateId: null };
            const nextLyricGuide = now.lyricGuide !== false;
            const nextMode = now.mvMode ?? 'story';
            const nextTemplate = templateById(now.templateId)?.id ?? null;
            const pickedModel = pendingModel.current;
            pendingModel.current = null;
            const nextModelId = chosenModelId(pickedModel ?? now.modelId);
            const activeShotSeconds = (modelsEnabled ? modelForShape(nextModelId, nextPart.aspect) : MUSIC_VIDEO_MODEL).shotSeconds;
            edited.current = personEdit || typed !== null || pickedModel !== null || Object.keys(pendingFormat.current).length > 0;
            pendingFormat.current = {};
            partNow.current = nextPart;
            setSong(next); setPart(nextPart); setLookId(now.lookId ?? null); setLook(typed ?? now.look ?? '');
            setModelId(nextModelId);
            setMvMode(nextMode); setCharacter(now.character ?? ''); setLyricGuide(nextLyricGuide);
            setTemplateId(nextTemplate);
            setBoard(refit(next, nextPart, draft?.board ?? null, nextLyricGuide, nextMode, nextTemplate, activeShotSeconds));
        } catch (reason) { if (asked.current === mine && !(automatic && refusedStartingSong(asVideoError(reason)))) setSongError(asVideoError(reason)); }
        finally { if (asked.current === mine) setPicking(null); }
    }, [account, gateway, modelsEnabled]);

    const songOfRef = useRef(songOf);
    songOfRef.current = songOf;
    useEffect(() => {
        let live = true;
        edited.current = false;
        void (async () => {
            const kept = await loadVideoDraft(account);
            if (!live) return;
            // A form that was bought is finished: the screen starts empty.
            const bought = Boolean(kept && (boughtWith(account, kept) ?? videoPressStore(account).bought(pressedWith(account, kept))));
            if (bought) clearVideoDraft(account);
            // A draft on the person's own audio waits while uploads are closed; the newest song is offered instead.
            const waits = Boolean(kept?.song.own && !bought && !initialSong && !(await probeOwnAudio(api)));
            if (!live) return;
            const resumable = bought || waits ? null : kept;
            setReady(true);
            if (initialSong) {
                setPicking(initialSong);
                try {
                    const found = songOfRef.current(await getSong(api, initialSong));
                    if (!live) return;
                    setPicking(null);
                    if (found) await choose(found, false, false); else setSongError({ code: 'song_not_eligible' });
                } catch (reason) { if (live) { setPicking(null); setSongError(asVideoError(reason)); } }
            } else {
                try {
                    const songs = await listSongs(api, { limit: 50 });
                    if (!live) return;
                    setInitialSongList({ songs, error: null });
                    const selected = startingSong({ songs: songs.filter(song => MUSIC_ASSET_PATH.test(song.audio_url ?? '')), draft: resumable });
                    if (selected) {
                        const picked = selected.resumeDraft ? selected.song : songOfRef.current(selected.song);
                        if (picked) await choose(picked, !selected.resumeDraft, false);
                    }
                } catch (reason) {
                    if (!live) return;
                    setInitialSongList({ songs: [], error: asVideoError(reason) });
                    const selected = startingSong({ songs: [], draft: resumable });
                    if (selected?.resumeDraft) await choose(selected.song, false, false);
                }
            }
        })();
        return () => { live = false; asked.current += 1; };
    }, [account, api, choose, initialSong]);

    const draft = (): VideoDraft | null => (song && board
        ? { song: { versionId: song.versionId, songId: song.songId, jobId: song.jobId, title: song.title, singer: song.singer ?? null, ...(song.own ? { own: true } : {}) }, part, lookId, look, modelId, mvMode, character, lyricGuide, board, templateId } : null);
    useEffect(() => {
        if (edited.current && song && board) saveVideoDraft(account, { song: { versionId: song.versionId, songId: song.songId, jobId: song.jobId, title: song.title, singer: song.singer ?? null, ...(song.own ? { own: true } : {}) }, part, lookId, look, modelId, mvMode, character, lyricGuide, board, templateId });
    }, [account, song, part, lookId, look, modelId, mvMode, character, lyricGuide, board, templateId]);

    const shotSecondsFor = (id: string | null, aspect: Part['aspect']) =>
        (modelsEnabled ? modelForShape(id, aspect) : MUSIC_VIDEO_MODEL).shotSeconds;

    const changePart = (patch: Partial<Part>) => {
        if (!song) {
            // Shape and quality can be chosen before a song; they are kept when one is picked.
            if (patch.aspect) pendingFormat.current.aspect = patch.aspect;
            if (patch.resolution) pendingFormat.current.resolution = patch.resolution;
            partNow.current = { ...partNow.current, ...patch };
            setPart(partNow.current);
            return;
        }
        const merged = { ...partNow.current, ...patch };
        const bounds = partBounds(song.durationMs, merged.startMs, merged.lengthSeconds);
        if (!bounds) return;
        const next = { ...merged, startMs: bounds.startMs, lengthSeconds: bounds.lengthSeconds };
        if (next.startMs === part.startMs && next.lengthSeconds === part.lengthSeconds && next.aspect === part.aspect && next.resolution === part.resolution) return;
        partNow.current = next;
        setPart(next); setBoard(current => refit(song, next, current, lyricGuide, mvMode, templateId, shotSecondsFor(modelId, next.aspect)));
    };
    const changeModel = (id: string) => {
        if (!song) pendingModel.current = id;
        const nextModelId = chosenModelId(id);
        setModelId(nextModelId);
        if (song) setBoard(current => refit(song, part, current, lyricGuide, mvMode, templateId, shotSecondsFor(nextModelId, part.aspect)));
    };
    const changeLyricGuide = (value: boolean) => {
        if (!song) return;
        setLyricGuide(value); setBoard(current => refit(song, part, current, value, mvMode, templateId, shotSecondsFor(modelId, part.aspect)));
    };
    const changeMode = (value: MusicVideoMode) => {
        setTemplateId(null); setMvMode(value);
        if (song) setBoard(current => (current ? refit(song, part, current, lyricGuide, value, null, shotSecondsFor(modelId, part.aspect)) : current));
    };
    // A template sets the mode and the style. The typed prompt, the character and any edited shot are kept (A1); only
    // the shots nobody typed in are rebuilt. Its cut and caption choices are not used: phones keep even cuts and no captions (ADR-0381).
    const applyTemplate = (tpl: MusicVideoTemplate) => {
        if (!song) return;
        setTemplateId(tpl.id); setMvMode(tpl.mode); setLookId(null);
        setBoard(current => refit(song, part, current, lyricGuide, tpl.mode, tpl.id, shotSecondsFor(modelId, part.aspect)));
    };
    return {
        initialSongList: initialSong ? undefined : initialSongList, song, part, lookId, look, modelId, mvMode, character, lyricGuide, board, templateId, picking, songError, choose, ready, draft, changePart: edit(changePart), setLook: (value: string) => { edited.current = true; if (!song) { pendingPrompt.current = value; saveVideoIdea(account, value); } setLook(value); }, changeModel: edit(changeModel), changeMode: edit(changeMode), setCharacter: edit(setCharacter), changeLyricGuide: edit(changeLyricGuide), applyTemplate: edit(applyTemplate),
        retrySong: last && songError && ![404, 422].includes(songError.status ?? 0) && songError.code !== 'song_too_short' ? () => void choose(last) : undefined,
        markPressed: async (quoteId: string) => { const now = draft(); if (now) await markDraftPressed(account, now, quoteId); },
        // Choosing a style never touches the typed prompt, the character or an edited shot (A1).
        chooseLook: edit((id: string) => { setTemplateId(null); setLookId(id); }),
        editShot: edit((index: number, text: string) => setBoard(current => (current
            ? { shots: current.shots.map((shot, i) => (i === index ? text : shot)), edited: current.edited.map((e, i) => (i === index ? true : e)) } : current))),
        changeSong: () => { pendingFormat.current = {}; pendingModel.current = null; edited.current = false; setInitialSongList(undefined); asked.current += 1; setPicking(null); setSong(null); setSongError(null); },
        resetBoard: edit(() => { if (song) setBoard(refit(song, part, null, lyricGuide, mvMode, templateId, shotSecondsFor(modelId, part.aspect))); }),
    };
}
