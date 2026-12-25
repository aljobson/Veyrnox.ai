import { shortfall } from '../../../lib/lowBalance';
import { needsPlanForQuote, requestOffer } from '../../../lib/paywallPrompt';
import { ds } from '../../../theme';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Chip, Icon, Text, themedStyles, useThemedStyles } from '../../ui';
import { LoadingSkeleton } from '../../LoadingSkeleton';
import { plural, t } from '../../../lib/i18n';
import { english } from '../../../lib/i18n/binding';
import { fetchAllCatalog, type CatalogModel } from '../../../lib/media';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { asVideoError, askVideoQuote } from '../../../lib/music/video/client';
import { boughtWith, pressedWith, readVideoDraft, readVideoIdea, videoDraftOnPhone, saveVideoWords } from '../../../lib/music/video/drafts';
import { CHARACTER_MAX, LOOKS, LOOK_MAX, MUSIC_VIDEO_IDEAS, MUSIC_VIDEO_MODES, MUSIC_VIDEO_MODEL, MUSIC_VIDEO_MODELS, MUSIC_VIDEO_RESOLUTIONS, MUSIC_VIDEO_TEMPLATES, SHOT_MAX, limitTyped, modelForShape, musicVideoModelCredits, musicVideoModelsEnabled, overflowingShots, styleDirection, textProblem, videoRequestWithModel } from '../../../lib/music/video/shared';
import { number, shotName, credits, videoErrorText } from '../../../lib/music/video/text';
import type { VideoError, VideoQuote } from '../../../lib/music/video/types';
import type { VideoAccount } from '../../../lib/music/video/useVideoAccount';
import { useVideoForm } from '../../../lib/music/video/useVideoForm';
import { useVideoPress } from '../../../lib/music/video/useVideoPress';
import { noteVideosOff } from '../../../lib/music/video/videosState';
import { VideoPending } from './VideoPending';
import { videoReceiptAction } from '../../../lib/music/video/videoReceiptAction';
import { SafeKeyboardFormScrollView } from '../../SafeContentScrollView';
import { PromptBox } from '../../create/PromptBox';
import { OptionChip, OptionChipRow } from '../../create/OptionChip';
import { OptionSheet } from '../../create/OptionSheet';
import { ComposerStatus } from '../../create/ComposerStatus';
import { CreateBox } from '../../create/CreateBox';
import { MusicStudioButton, MusicTypeRow, useBoxFiles } from '../../create/MusicBoxParts';
import { oneCreateBox } from '../../../lib/oneCreateBox';
import { VideoSongStep, PartPicker, asDraftSong } from './VideoSongStep';
import { PromptPinned, VideoTextField, videoSheets } from './VideoParts';
import { VideoOwnAudio } from './VideoOwnAudio';
import { VideoVisual } from './VideoVisual';
import { MusicReferenceLinksCard } from '../MusicReferenceLinksCard';

// The style is sent in English, as the server and the website expect (MUSIC-VIDEO-FORM-01).
const englishText = (key: string) => english(key as Parameters<typeof english>[0]);

export function VideoForm({ who, initialSong, initialWords, tabs, modelsEnabled = musicVideoModelsEnabled() }: { who: VideoAccount; initialSong: string | null; initialWords?: string; tabs?: ReactNode; modelsEnabled?: boolean }) {
    const s = useThemedStyles(videoSheets);
    const ms = useThemedStyles(modelSheets);
    const [sheet, setSheet] = useState<string | null>(null);
    const [catalogModels, setCatalogModels] = useState<readonly CatalogModel[]>([]);
    const router = useRouter();
    const { account, gateway } = who;
    const form = useVideoForm(who, initialSong, asDraftSong, modelsEnabled);
    const { song, part, lookId, look, modelId, mvMode, character, lyricGuide, board, templateId } = form;
    const activeModel = modelsEnabled ? modelForShape(modelId, part.aspect) : MUSIC_VIDEO_MODELS[0];
    // The box takes what the model takes, as on the website. What a shot can hold is checked below, once everything is in it.
    const promptMax = activeModel.promptMax;
    const activeCredits = modelsEnabled ? musicVideoModelCredits(activeModel, catalogModels) : null;
    const modelLabel = activeCredits === null ? activeModel.name
        : `${activeModel.name} · ${t('musicVideo.model.perShot', { price: credits(activeCredits) })}`;
    const selectedModelId = activeModel.id === MUSIC_VIDEO_MODEL.id ? null : activeModel.id;
    const offeredForShape = MUSIC_VIDEO_MODELS.filter(model => model.aspects.includes(part.aspect));
    const hiddenForShape = modelsEnabled ? MUSIC_VIDEO_MODELS.filter(model => !model.aspects.includes(part.aspect)) : [];
    useEffect(() => {
        let alive = true;
        void fetchAllCatalog().then(rows => { if (alive) setCatalogModels(rows); }).catch(() => undefined);
        return () => { alive = false; };
    }, []);
    const [quoted, setQuoted] = useState<{ body: string; quote: VideoQuote } | null>(null);
    const [quoting, setQuoting] = useState(false);
    const [quoteError, setQuoteError] = useState<VideoError | null>(null);
    // Where the safety check refused: the style, a shot by its number, or a field it did not name.
    const [refused, setRefused] = useState<{ body: string; at: 'look' | 'unknown' | number } | null>(null);
    const typeLook = (text: string) => { const cut = limitTyped(look, text, promptMax); setShortened(cut.cut); form.setLook(cut.text); };
    // Words from the home prompt box count as typed here, once. So do words left here before a song was made for them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { const words = initialWords ?? readVideoIdea(account); if (words) typeLook(words); }, []);
    const [touched, setTouched] = useState(false);
    const [promptFocused, setPromptFocused] = useState(false);
    const [shortened, setShortened] = useState(false);
    const asked = useRef(0);
    // Replaced, not pushed: going back must not land on a form that was just bought.
    // The words of the video are kept for its redo (A10), so they are saved when the press is accepted.
    const press = useVideoPress(who, id => { saveVideoWords(account, id, readVideoDraft(account)?.pressedWords); router.replace({ pathname: '/music/videos/[id]', params: { id } }); });

    // Never cuts_ms, captions or caption_style from a phone (ADR-0381), and never a price: the server sets it.
    // The prompt and the character go into every shot and the look holds the rest (A3); this is the exact text sent (A5).
    const style = styleDirection({ lookId, templateId }, englishText);
    const request = song && board ? videoRequestWithModel({ versionId: song.versionId, own: song.own, part, mvMode, singer: song.singer ?? null, style, character, prompt: look, shots: board.shots }, selectedModelId) : null;
    const body = request ? JSON.stringify(request) : null;
    // A quote belongs to exactly the form it was asked for.
    const quote = quoted && quoted.body === body ? quoted.quote : null;
    useAnnouncement(quoting ? t('app.music.video.receipt.quoting') : quote ? `${t('app.music.video.receipt.ready')}: ${credits(quote.total_credits)}` : null, { everywhere: true });
    const fresh = refused && refused.body === body && !press.held ? refused : null;
    const lookRefusal = fresh?.at === 'look' ? t('app.music.video.problem.refusedLook') : null;
    // One message, first in the list, because the status line shows only the first one. It names the place the refusal is.
    const refusal = !fresh ? null
        : typeof fresh.at === 'number' ? { text: t('app.music.video.problem.refusedShot', { n: number(fresh.at + 1) }), danger: true, testID: 'video-shot-refused',
            action: <Button variant="tertiary" label={t('app.music.video.step.storyboard')} onPress={() => setSheet('shots')} /> }
        : fresh.at === 'look' ? { text: lookRefusal ?? '', danger: true, testID: 'video-look-refused',
            action: <Button variant="tertiary" label={t('app.music.video.step.look')} onPress={() => setSheet('look')} /> }
        : { text: t('app.music.video.problem.refused'), danger: true, testID: 'video-refused' };
    const problem =(p: ReturnType<typeof textProblem>) => (p ? t(`app.music.video.problem.${p}`) : null);
    // The prompt is optional: a style alone is enough to continue (A9), so an empty prompt is no problem on its own.
    const lookProblem = look.trim() ? textProblem(look, promptMax) : null;
    const hasWords = look.trim() !== '' || style !== '';
    const characterProblem = character ? textProblem(character, CHARACTER_MAX) : null;
    const requestLook = typeof request?.look === 'string' ? request.look : '';
    const requestLookProblem = textProblem(requestLook, LOOK_MAX);
    // A shot that with the prompt and character would be too long is named, and by how much (never cut silently).
    const overflow = song && board ? overflowingShots(board.shots, { prompt: look, character }, { look: requestLook, model: activeModel }) : [];
    const overBy = new Map(overflow.map(o => [o.ordinal, o]));
    const shotProblem = (i: number) => {
        const over = overBy.get(i + 1);
        return over ? t('app.music.video.problem.shotOver', { n: number(i + 1), over: number(over.over), max: number(over.max) }) : problem(textProblem(board?.shots[i] ?? '', SHOT_MAX));
    };
    const shotProblems = (board?.shots ?? []).map((_, i) => shotProblem(i));
    const complete = Boolean(body) && hasWords && !lookProblem && !characterProblem && !requestLookProblem && overflow.length === 0 && shotProblems.every(p => !p);
    const { clearError } = press;
    useEffect(() => { asked.current += 1; setQuoting(false); setQuoteError(null); clearError(); }, [body, clearError]);

    const askQuote = async () => {
        if (press.isHeld() || !body) return;
        const mine = (asked.current += 1);
        setQuoting(true); setQuoteError(null); setQuoted(null); setRefused(null); press.clearError();
        try {
            const answer = await askVideoQuote(gateway, 'quote', body);
            if (asked.current === mine) setQuoted({ body, quote: answer });
        } catch (reason) {
            if (asked.current !== mine) return;
            const error = asVideoError(reason);
            setQuoteError(error);
            if (error.code === 'music_video_unavailable') noteVideosOff();
            if (error.code === 'text_refused') {
                const ordinal = Number(error.body?.ordinal);
                const at = error.body?.field === 'look' ? 'look' : error.body?.field === 'shot' && Number.isInteger(ordinal) && ordinal >= 1 ? ordinal - 1 : 'unknown';
                setRefused({ body, at });
            }
        } finally { if (asked.current === mine) setQuoting(false); }
    };
    const make = async () => {
        if (!quote) return;
        // Kept first: a form that forgets that it was sent could be bought again after a restart.
        try { await form.markPressed(quote.quote_id); } catch { press.refuse({ code: 'storage_blocked' }); return; }
        await press.press(quote);
    };
    const now = form.draft();
    const boughtAs = now ? press.bought(pressedWith(account, now)) ?? boughtWith(account, now) : null;
    const latestQuote = useRef(askQuote);
    latestQuote.current = askQuote;
    useEffect(() => {
        if (quote?.expires_at && !press.held && !press.busy) {
            const expiry = Date.parse(quote.expires_at);
            if (!Number.isFinite(expiry)) return;
            const timer = setTimeout(() => setQuoted(null), Math.min(2147483647, Math.max(0, expiry - Date.now())));
            return () => clearTimeout(timer);
        }
        if (boughtAs || !complete || quoting || quoteError || quote || press.held || press.busy) return;
        const timer = setTimeout(() => void latestQuote.current(), 1200);
        return () => clearTimeout(timer);
    }, [body, complete, quoting, quoteError, quote, press.held, press.busy, boughtAs]);
    const offerForVideo = async () => {
        if (!quote || !now) return;
        const version = asked.current;
        const kept = await videoDraftOnPhone(account, now);
        if (version !== asked.current) return;
        if (!kept) { press.refuse({ code: 'storage_blocked' }); return; }
        requestOffer('video', { price: quote.total_credits, balance: quote.balance });
    };
    const action = videoReceiptAction({ quote, quoting, quoteError, press, canQuote: complete,
        boughtAs,
        onQuote: () => void askQuote(), onPress: () => quote && needsPlanForQuote(quote.balance, quote.total_credits) && !press.held ? void offerForVideo() : void make(), pressLabel: t('music.video.receipt.create'), quoteLabel: quoteError ? t('recovery.retry') : complete && !press.held ? t('editorAi.quoting') : t('chat.make.button') }, {
        open: id => router.push({ pathname: '/music/videos/[id]', params: { id } }), credits: offerForVideo,
    });
    // Nothing can be priced without a song, so the button leads to it. A press that is still open keeps its own button.
    const needsSong = !song && action.kind === 'quote' && !press.held;
    const promptCount = [...look].length;
    const limitNotice = shortened || promptCount >= promptMax ? <Text variant="caption" tone="warning" accessibilityRole="alert" testID="video-limit">{t(shortened ? 'app.music.video.limit.shortened' : 'app.music.video.limit.reached', { max: number(promptMax) })}</Text> : null;
    const footer = <View style={s.tight}>
        {/* The counter can scroll behind the price on small phones. Keep the notice above that button while typing. */}
        {promptFocused ? limitNotice : null}
        {needsSong ? <Button look="create" testID="video-choose-song" label={t('create.oneScreen.chooseSong')} onPress={() => setSheet('song')} /> : <Button look="create" testID={action.testID} label={action.kind === 'credits' && quote ? t('paywallOffer.createPrice', { credits: quote.total_credits }) : action.kind === 'buy' && !press.busy && action.credits !== null ? `${action.label} · ${action.credits === 0 ? t('library.costFree') : credits(action.credits)}` : action.label}
            disabled={action.disabled || (action.kind === 'quote' && !quoteError)} loading={action.loading} onPress={action.onPress} />}
        {action.reQuote ? <Button variant="tertiary" disabled={action.noQuote} loading={quoting} label={action.again} onPress={action.reQuote} /> : null}
    </View>;
    // Every panel covers the form, so each one shows the prompt above its content (A7). Only the Look panel edits it.
    const files = <>
        <VideoOwnAudio api={who.api} chosenId={song?.own ? song.versionId : null} disabled={Boolean(press.held || press.busy)} onUse={form.choose} onRemoved={form.changeSong} />
        <VideoVisual />
        <MusicReferenceLinksCard api={who.api} />
    </>;
    const oneBox = oneCreateBox(), boxFiles = useBoxFiles(files, false);
    const pinnedPrompt = <PromptPinned label={t('app.music.video.look.label')} value={look} />;
    return <SafeKeyboardFormScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.gutter} footer={footer}>
        {tabs}
        <VideoPending press={press} />
        <CreateBox on={oneBox}>
        <PromptBox testID="video-look" title={t('app.music.video.look.label')} accessibilityLabel={[t('app.music.video.look.label'), (touched || look ? problem(lookProblem) : null)].filter(Boolean).join(', ')} accessibilityHint={t('app.music.video.look.help')}
            placeholder={t('app.music.video.look.cinematic.text')} value={look} onChangeText={typeLook} onFocus={() => setPromptFocused(true)} onBlur={() => { setPromptFocused(false); setTouched(true); }}
            notice={promptFocused ? null : limitNotice}
            counter={`${number(promptCount)}/${number(promptMax)}`} enhanceIcon="magicWand" onEnhance={() => setSheet('look')} enhanceLabel={t('app.music.video.ideas.title')} />
        {/* Opened for one song: another choice would throw that start away, so it is not offered. */}
        {oneBox && !initialSong ? <MusicTypeRow making="musicVideo" words={look} /> : null}
        <OptionChipRow>
            <OptionChip arrow={false} icon="audio" setting={t('beat.view.song')} value={song?.title || undefined} onPress={() => setSheet('song')} />
            <OptionChip arrow={false} icon="cube" setting={t('app.music.video.model.label')} value={modelLabel} onPress={() => setSheet('model')} />
            <OptionChip arrow={false} icon="timer" setting={t('app.music.video.part.length')} value={t('app.music.video.part.seconds', { count: number(part.lengthSeconds) })} disabled={!song} onPress={() => setSheet('part')} />
            <OptionChip arrow={false} icon="expand" setting={t('app.music.video.part.shape')} value={part.aspect} onPress={() => setSheet('format')} />
            <OptionChip arrow={false} icon="sparkle" setting={t('app.music.video.output.quality')} value={part.resolution} onPress={() => setSheet('format')} />
            <OptionChip arrow={false} icon="palette" setting={t('app.music.video.step.look')} value={lookId ? t(`app.music.video.look.${lookId}.name`) : undefined} disabled={!song} onPress={() => setSheet('look')} />
            <OptionChip arrow={false} icon="slideshow" setting={t('app.music.video.step.storyboard')} disabled={!song} onPress={() => setSheet('shots')} />
            <OptionChip arrow={false} icon="sliders" setting={t('create.composer.more')} onPress={() => setSheet('more')} />
            {oneBox ? boxFiles.chip : null}
        </OptionChipRow>
        {oneBox ? boxFiles.panel : null}
        {/* Length waits for a song; shape and quality can be chosen before one (S4). */}
        {!song ? <Text variant="caption" tone="secondary" testID="video-needs-song">{t('app.music.video.part.needsSong')}</Text> : null}
        </CreateBox>
        {oneBox ? null : files}
        <ComposerStatus messages={[
            refusal,
            action.kind === 'credits' && quote && quote.balance < quote.total_credits && !action.error
                ? { text: plural('create.short', shortfall(quote.balance, quote.total_credits), { have: String(quote.balance), need: String(quote.total_credits) }), danger: true }
                : action.status,
            form.songError ? { text: videoErrorText(form.songError), danger: true } : null,
            (touched || look) && lookProblem ? { text: problem(lookProblem)!, danger: true } : null,
            overflow.length > 0 ? { text: shotProblem(overflow[0].ordinal - 1)!, danger: true } : null,
            !complete && song ? { text: t('app.music.video.receipt.incomplete') } : null,
        ]} />
        {/* What is paid for, named before the price (S7). The price itself comes only from the server quote. */}
        <Text variant="caption" tone="secondary" testID="video-receipt-settings">{t('app.music.video.receipt.settings', { model: activeModel.name, shape: part.aspect, length: t('app.music.video.part.seconds', { count: number(part.lengthSeconds) }), quality: part.resolution })}{part.resolution === '1080p' ? '\n' + t('app.music.video.quality.enlarged') : null}</Text>
        {/* On the website both notes are there at once: what is missing, and that the price comes first. */}
        {!quote && !quoting ? <Text variant="caption" tone="secondary">{t('app.music.video.receipt.before')}</Text> : null}
        <Button variant="tertiary" accessibilityRole="link" label={t('app.music.video.back')} onPress={() => router.push('/music/videos' as never)} />
        {oneBox && !initialSong ? <MusicStudioButton /> : null}
        <OptionSheet title={t('app.music.video.step.song')} visible={sheet === 'song'} onClose={() => setSheet(null)} pinned={pinnedPrompt}>
            {form.ready ? <VideoSongStep initialSongList={form.initialSongList} who={who} song={song} part={part} picking={form.picking} error={form.songError} onRetry={form.retrySong}
                onPick={picked => void form.choose(picked)} onChange={form.changeSong} onPart={form.changePart} /> : <LoadingSkeleton label={t('app.music.video.loading')} variant="rows" />}
        </OptionSheet>
        <OptionSheet title={t('app.music.video.model.label')} visible={sheet === 'model'} onClose={() => setSheet(null)} pinned={pinnedPrompt}>
            <Text tone="secondary">{t('musicVideo.model.panel')}</Text>
            {modelsEnabled ? <View style={ms.list} accessibilityRole="radiogroup" accessibilityLabel={t('app.music.video.model.label')}>
                {offeredForShape.map(model => {
                    const checked = activeModel.id === model.id;
                    const shotCredits = musicVideoModelCredits(model, catalogModels);
                    const priceText = shotCredits !== null ? t('musicVideo.model.perShot', { price: credits(shotCredits) }) : null;
                    const shotText = t('app.music.video.model.shot', { seconds: number(model.shotSeconds), size: model.shotResolution });
                    return <Pressable key={`${part.aspect}:${model.id}`} testID={`video-model-${model.id}`} accessibilityRole="radio"
                        accessibilityLabel={[model.name, shotText, priceText].filter(Boolean).join(', ')} accessibilityState={{ checked }}
                        onPress={() => { if (sheet === 'model') form.changeModel(model.id); }}
                        style={[ms.option, checked && ms.optionSelected]}>
                        {checked ? <Icon name="check" tone="accent" size={20} /> : null}
                        <View style={ms.about}>
                            <Text variant="bodyStrong">{model.name}</Text>
                            <Text variant="footnote" tone="secondary">{shotText}</Text>
                        </View>
                        {priceText ? <Text variant="caption" tone="secondary">{priceText}</Text> : null}
                    </Pressable>;
                })}
            </View> : (() => {
                const defaultModel = MUSIC_VIDEO_MODELS[0];
                const shotCredits = musicVideoModelCredits(defaultModel, catalogModels);
                const priceText = shotCredits !== null ? t('musicVideo.model.perShot', { price: credits(shotCredits) }) : null;
                const shotText = t('app.music.video.model.shot', { seconds: number(defaultModel.shotSeconds), size: defaultModel.shotResolution });
                return <View testID={`video-model-${defaultModel.id}`} style={ms.option}>
                    <View style={ms.about}>
                        <Text variant="bodyStrong">{defaultModel.name}</Text>
                        <Text variant="footnote" tone="secondary">{shotText}</Text>
                    </View>
                    {priceText ? <Text variant="caption" tone="secondary">{priceText}</Text> : null}
                </View>;
            })()}
            {hiddenForShape.map(model => <Text key={model.id} variant="footnote" tone="secondary">{t('app.music.video.model.onlyShape', { model: model.name, shape: model.aspects.join(', ') })}</Text>)}
        </OptionSheet>
        <OptionSheet title={t('app.music.video.output.title')} visible={sheet === 'format'} onClose={() => setSheet(null)} pinned={pinnedPrompt}>
            <Text variant="bodyStrong">{t('app.music.video.part.shape')}</Text>
            <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel={t('app.music.video.part.shape')}>
                {(['9:16', '16:9'] as const).map(id => <Chip key={id} accessibilityRole="radio" accessibilityState={{ checked: part.aspect === id }} selected={part.aspect === id}
                    label={id === '9:16' ? t('app.music.video.part.portrait') : t('app.music.video.part.landscape')} onPress={() => form.changePart({ aspect: id })} />)}
            </View>
            <Text variant="bodyStrong">{t('app.music.video.output.quality')}</Text>
            <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel={t('app.music.video.output.quality')}>
                {MUSIC_VIDEO_RESOLUTIONS.map(id => <Chip key={id} accessibilityRole="radio" accessibilityState={{ checked: part.resolution === id }} selected={part.resolution === id}
                    label={id} onPress={() => form.changePart({ resolution: id })} />)}
            </View>
            {part.resolution === '1080p' ? <Text variant="footnote" tone="secondary" testID="video-quality-enlarged">{t('app.music.video.quality.enlarged')}</Text> : null}
        </OptionSheet>
        <OptionSheet title={t('app.music.video.part.length')} visible={sheet === 'part'} onClose={() => setSheet(null)} pinned={pinnedPrompt}>
            {song ? <PartPicker song={song} durationMs={song.durationMs} part={part} onPart={form.changePart} /> : <Text>{t('app.music.video.locked')}</Text>}
        </OptionSheet>
        <OptionSheet title={t('app.music.video.step.look')} compactPrompt={look} visible={sheet === 'look'} onClose={() => setSheet(null)}
            pinned={<VideoTextField pinned testID="video-look-pinned" label={t('app.music.video.look.label')} value={look} max={promptMax} onChange={form.setLook}
                problem={problem(lookProblem)} />}>
            <Text variant="bodyStrong">{t('app.music.video.mode.title')}</Text>
            <View style={s.row} accessibilityLabel={t('app.music.video.mode.title')}>
                {MUSIC_VIDEO_MODES.map(id => <Chip key={id} selected={mvMode === id} label={t(`app.music.video.mode.${id}`)} onPress={() => form.changeMode(id)} />)}
            </View>
            <View style={s.inset}>
                <Text variant="bodyStrong">{t('app.music.video.ideas.title')}</Text>
                <View style={s.row}>{MUSIC_VIDEO_IDEAS.map(idea => <Chip key={idea.id} label={t(`app.music.video.idea.${idea.id}`)} onPress={() => { form.changeMode(idea.mode); form.chooseLook(idea.lookId); }} />)}</View>
            </View>
            <Text variant="bodyStrong">{t('app.music.video.style.title')}</Text>
            {lookRefusal ? <Text testID="video-style-error" accessibilityRole="alert" tone="danger">{lookRefusal}</Text> : null}
            <View style={s.row} accessibilityLabel={t('app.music.video.style.title')}>
                {LOOKS.map(id => <Chip key={id} selected={lookId === id} label={t(`app.music.video.look.${id}.name`)} onPress={() => form.chooseLook(id)} />)}
            </View>
            <VideoTextField testID="video-character" label={t('app.music.video.character.label')} help={t('app.music.video.character.help')} value={character} max={CHARACTER_MAX} onChange={form.setCharacter}
                problem={character ? problem(characterProblem) : null} />
        </OptionSheet>
        <OptionSheet title={t('app.music.video.step.storyboard')} compactPrompt={look} visible={sheet === 'shots'} onClose={() => setSheet(null)} pinned={pinnedPrompt}>
            {(board?.shots ?? []).map((text, i) => <VideoTextField key={i} testID={`video-shot-${i + 1}`} label={shotName(i + 1)} value={text} max={SHOT_MAX} onChange={value => form.editShot(i, value)}
                problem={fresh?.at === i ? t('app.music.video.problem.refusedShot', { n: number(i + 1) }) : shotProblems[i]} />)}
            <Button variant="secondary" disabled={!board?.edited.some(Boolean)} label={t('app.music.video.storyboard.reset')} onPress={form.resetBoard} />
        </OptionSheet>
        <OptionSheet title={t('create.composer.more')} visible={sheet === 'more'} onClose={() => setSheet(null)} pinned={pinnedPrompt}>
            <Text variant="bodyStrong">{t('app.music.video.templates.title')}</Text>
            <Text variant="footnote" tone="secondary">{t('app.music.video.templates.help')}</Text>
            <View style={s.row} accessibilityLabel={t('app.music.video.templates.title')}>
                {MUSIC_VIDEO_TEMPLATES.map(tpl => <Chip key={tpl.id} selected={templateId === tpl.id} disabled={!song || press.held} label={t(`app.music.video.template.${tpl.id}.name`)}
                    accessibilityHint={t(`app.music.video.template.${tpl.id}.blurb`)} onPress={() => form.applyTemplate(tpl)} />)}
            </View>
            <View style={s.switchRow}>
                <View style={s.grow}><Text variant="bodyStrong">{t('app.music.video.lyrics.title')}</Text><Text variant="footnote" tone="secondary">{t('app.music.video.lyrics.help')}</Text></View>
                <Switch accessibilityLabel={t('app.music.video.lyrics.title')} value={lyricGuide} onValueChange={form.changeLyricGuide} />
            </View>
            <View style={s.row} accessibilityLabel={t('app.music.video.output.title')}>
                <Text variant="caption" tone="tertiary">{part.resolution}</Text><Text variant="caption" tone="tertiary">{part.aspect}</Text><Text variant="caption" tone="tertiary">{t('app.music.video.output.noWatermark')}</Text><Text variant="caption" tone="tertiary">{t('app.music.video.output.noText')}</Text>
            </View>
            <Text variant="footnote" tone="secondary">{t('app.music.video.private')}</Text>
            <Text tone="secondary">{t('app.music.video.receipt.rules')}</Text>
        </OptionSheet>
    </SafeKeyboardFormScrollView>;
}

const modelSheets = themedStyles(p => ({
    list: { gap: ds.space.sm },
    about: { flexShrink: 1, gap: ds.space.xxs },
    option: {
        minHeight: 48,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: ds.space.sm,
        paddingHorizontal: ds.space.md,
        paddingVertical: ds.space.sm,
        borderRadius: ds.radius.md,
        borderWidth: 1,
        borderColor: p.borderStrong,
        backgroundColor: p.bgElevated1,
    },
    optionSelected: {
        borderColor: p.accent,
        backgroundColor: p.bgElevated2,
    },
}));
