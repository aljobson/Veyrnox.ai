import { ds } from '../../../theme';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Chip, Text, useThemedStyles } from '../../ui';
import { LoadingSkeleton } from '../../LoadingSkeleton';
import { t } from '../../../lib/i18n';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { asVideoError, askVideoQuote } from '../../../lib/music/video/client';
import { boughtWith, pressedWith } from '../../../lib/music/video/drafts';
import { CHARACTER_MAX, LOOKS, LOOK_INPUT_MAX, LOOK_MAX, MUSIC_VIDEO_IDEAS, MUSIC_VIDEO_MODES, MUSIC_VIDEO_TEMPLATES, SHOT_MAX, buildProductionLook, textProblem } from '../../../lib/music/video/shared';
import { number, plainT, shotName, credits, videoErrorText } from '../../../lib/music/video/text';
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
import { VideoSongStep, PartPicker, asDraftSong } from './VideoSongStep';
import { VideoTextField, videoSheets } from './VideoParts';
import { VideoVisual } from './VideoVisual';

export function VideoForm({ who, initialSong, tabs }: { who: VideoAccount; initialSong: string | null; tabs?: ReactNode }) {
    const s = useThemedStyles(videoSheets);
    const [sheet, setSheet] = useState<string | null>(null);
    const router = useRouter();
    const { account, gateway } = who;
    const form = useVideoForm(who, initialSong, asDraftSong);
    const { song, part, lookId, look, mvMode, character, lyricGuide, board, templateId } = form;
    const [quoted, setQuoted] = useState<{ body: string; quote: VideoQuote } | null>(null);
    const [quoting, setQuoting] = useState(false);
    const [quoteError, setQuoteError] = useState<VideoError | null>(null);
    const [refused, setRefused] = useState<{ body: string; at: 'look' | number } | null>(null);
    const [touched, setTouched] = useState(false);
    const asked = useRef(0);
    // Replaced, not pushed: going back must not land on a form that was just bought.
    const press = useVideoPress(who, id => { router.replace({ pathname: '/music/videos/[id]', params: { id } }); });

    const productionLook = buildProductionLook({ mode: mvMode, character, look, singer: song?.singer ?? null });
    // Never cuts_ms, captions or caption_style from a phone (ADR-0381), and never a price: the server sets it.
    const body = song && board ? JSON.stringify({ version_id: song.versionId, start_ms: part.startMs, length_seconds: part.lengthSeconds, aspect: part.aspect, look: productionLook, shots: board.shots }) : null;
    // A quote belongs to exactly the form it was asked for.
    const quote = quoted && quoted.body === body ? quoted.quote : null;
    useAnnouncement(quoting ? t('app.music.video.receipt.quoting') : quote ? `${t('app.music.video.receipt.ready')}: ${credits(quote.total_credits)}` : null, { everywhere: true });
    const fresh = refused && refused.body === body && !press.held ? refused : null;
    const problem = (p: ReturnType<typeof textProblem>) => (p ? t(`app.music.video.problem.${p}`) : null);
    const lookProblem = textProblem(look, LOOK_INPUT_MAX);
    const characterProblem = character ? textProblem(character, CHARACTER_MAX) : null;
    const productionLookProblem = textProblem(productionLook, LOOK_MAX);
    const shotProblems = (board?.shots ?? []).map(shot => textProblem(shot, SHOT_MAX));
    const complete = Boolean(body) && !lookProblem && !characterProblem && !productionLookProblem && shotProblems.every(p => !p);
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
            if (error.code === 'text_refused') setRefused({ body, at: error.body?.field === 'look' ? 'look' : Number(error.body?.ordinal) - 1 });
        } finally { if (asked.current === mine) setQuoting(false); }
    };
    const make = async () => {
        if (!quote) return;
        // Kept first: a form that forgets that it was sent could be bought again after a restart.
        try { await form.markPressed(quote.quote_id); } catch { press.refuse({ code: 'storage_blocked' }); return; }
        await press.press(quote);
    };
    const now = form.draft();
    const action = videoReceiptAction({ quote, quoting, quoteError, press, canQuote: complete,
        boughtAs: now ? press.bought(pressedWith(account, now)) ?? boughtWith(account, now) : null,
        onQuote: () => void askQuote(), onPress: () => void make(), pressLabel: t('app.music.video.receipt.make'), quoteLabel: t('create.oneScreen.getPrice') }, {
        open: id => router.push({ pathname: '/music/videos/[id]', params: { id } }), credits: () => router.push('/credits'),
    });
    // Nothing can be priced without a song, so the button leads to it. A press that is still open keeps its own button.
    const needsSong = !song && action.kind === 'quote' && !press.held;
    const footer = <View style={s.tight}>
        {needsSong ? <Button look="create" testID="video-choose-song" label={t('create.oneScreen.chooseSong')} onPress={() => setSheet('song')} /> : <Button look="create" testID={action.testID} label={action.kind === 'buy' && !press.busy && action.credits !== null ? `${action.label} · ${credits(action.credits)}` : action.label}
            disabled={action.disabled} loading={action.loading} onPress={action.onPress} />}
        {action.reQuote ? <Button variant="tertiary" disabled={action.noQuote} loading={quoting} label={action.again} onPress={action.reQuote} /> : null}
    </View>;
    return <SafeKeyboardFormScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.gutter} footer={footer}>
        {tabs}
        <VideoPending press={press} />
        <PromptBox testID="video-look" title={t('app.music.video.look.label')} accessibilityLabel={[t('app.music.video.look.label'), fresh?.at === 'look' ? t('app.music.video.problem.refused') : touched || look ? problem(lookProblem) : null].filter(Boolean).join(', ')} accessibilityHint={t('app.music.video.look.help')}
            placeholder={t('app.music.video.look.cinematic.text')} value={look} onChangeText={text => form.setLook([...text].slice(0, LOOK_INPUT_MAX).join(''))} onBlur={() => setTouched(true)}
            counter={`${number([...look].length)}/${number(LOOK_INPUT_MAX)}`} enhanceIcon="magicWand" onEnhance={() => setSheet('look')} enhanceLabel={t('app.music.video.ideas.title')} />
        <OptionChipRow>
            <OptionChip arrow={false} icon="audio" setting={t('beat.view.song')} value={song?.title || undefined} onPress={() => setSheet('song')} />
            <OptionChip arrow={false} icon="timer" setting={t('app.music.video.part.length')} value={t('app.music.video.part.seconds', { count: number(part.lengthSeconds) })} disabled={!song} onPress={() => setSheet('part')} />
            <OptionChip arrow={false} icon="expand" setting={t('app.music.video.part.shape')} value={part.aspect} disabled={!song} onPress={() => setSheet('part')} />
            <OptionChip arrow={false} icon="palette" setting={t('app.music.video.step.look')} value={lookId ? t(`app.music.video.look.${lookId}.name`) : undefined} disabled={!song} onPress={() => setSheet('look')} />
            <OptionChip arrow={false} icon="slideshow" setting={t('app.music.video.step.storyboard')} disabled={!song} onPress={() => setSheet('shots')} />
            <OptionChip arrow={false} icon="sliders" setting={t('create.composer.more')} onPress={() => setSheet('more')} />
        </OptionChipRow>
        <VideoVisual />
        <ComposerStatus messages={[
            // A refused shot sits in the Shots sheet, so the general "marked above" line would point at nothing on the form.
            typeof fresh?.at === 'number' ? { text: `${shotName(fresh.at + 1)}: ${t('app.music.video.problem.refused')}`, danger: true, testID: 'video-shot-refused',
                action: <Button variant="tertiary" label={t('app.music.video.step.storyboard')} onPress={() => setSheet('shots')} /> } : null,
            action.status,
            form.songError ? { text: videoErrorText(form.songError), danger: true } : null,
            fresh?.at === 'look' ? { text: t('app.music.video.problem.refused'), danger: true } : null,
            (touched || look) && lookProblem ? { text: problem(lookProblem)!, danger: true } : null,
            !complete && song ? { text: t('app.music.video.receipt.incomplete') } : null,
        ]} />
        {/* On the website both notes are there at once: what is missing, and that the price comes first. */}
        {!quote && !quoting ? <Text variant="caption" tone="secondary">{t('app.music.video.receipt.before')}</Text> : null}
        <Button variant="tertiary" accessibilityRole="link" label={t('app.music.video.back')} onPress={() => router.push('/music/videos' as never)} />
        <OptionSheet title={t('app.music.video.step.song')} visible={sheet === 'song'} onClose={() => setSheet(null)}>
            {form.ready ? <VideoSongStep initialSongList={form.initialSongList} who={who} song={song} part={part} picking={form.picking} error={form.songError} onRetry={form.retrySong}
                onPick={picked => void form.choose(picked)} onChange={form.changeSong} onPart={form.changePart} /> : <LoadingSkeleton label={t('app.music.video.loading')} variant="rows" />}
        </OptionSheet>
        <OptionSheet title={t('app.music.video.part.length')} visible={sheet === 'part'} onClose={() => setSheet(null)}>
            {song ? <PartPicker song={song} durationMs={song.durationMs} part={part} onPart={form.changePart} /> : <Text>{t('app.music.video.locked')}</Text>}
        </OptionSheet>
        <OptionSheet title={t('app.music.video.step.look')} visible={sheet === 'look'} onClose={() => setSheet(null)}>
            <Text variant="bodyStrong">{t('app.music.video.mode.title')}</Text>
            <View style={s.row} accessibilityLabel={t('app.music.video.mode.title')}>
                {MUSIC_VIDEO_MODES.map(id => <Chip key={id} selected={mvMode === id} label={t(`app.music.video.mode.${id}`)} onPress={() => form.changeMode(id)} />)}
            </View>
            <View style={s.inset}>
                <Text variant="bodyStrong">{t('app.music.video.ideas.title')}</Text>
                <View style={s.row}>{MUSIC_VIDEO_IDEAS.map(idea => <Chip key={idea.id} label={t(`app.music.video.idea.${idea.id}`)} onPress={() => { form.changeMode(idea.mode); form.chooseLook(idea.lookId); }} />)}</View>
            </View>
            <Text variant="bodyStrong">{t('app.music.video.style.title')}</Text>
            <View style={s.row} accessibilityLabel={t('app.music.video.style.title')}>
                {LOOKS.map(id => <Chip key={id} selected={lookId === id && look === plainT(`app.music.video.look.${id}.text`)} label={t(`app.music.video.look.${id}.name`)} onPress={() => form.chooseLook(id)} />)}
            </View>
            <VideoTextField testID="video-character" label={t('app.music.video.character.label')} help={t('app.music.video.character.help')} value={character} max={CHARACTER_MAX} onChange={form.setCharacter}
                problem={character ? problem(characterProblem) : null} />
        </OptionSheet>
        <OptionSheet title={t('app.music.video.step.storyboard')} visible={sheet === 'shots'} onClose={() => setSheet(null)}>
            {(board?.shots ?? []).map((text, i) => <VideoTextField key={i} testID={`video-shot-${i + 1}`} label={shotName(i + 1)} value={text} max={SHOT_MAX} onChange={value => form.editShot(i, value)}
                problem={fresh?.at === i ? t('app.music.video.problem.refused') : problem(shotProblems[i])} />)}
            <Button variant="secondary" disabled={!board?.edited.some(Boolean)} label={t('app.music.video.storyboard.reset')} onPress={form.resetBoard} />
        </OptionSheet>
        <OptionSheet title={t('create.composer.more')} visible={sheet === 'more'} onClose={() => setSheet(null)}>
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
                <Text variant="caption" tone="tertiary">{t('app.music.video.output.quality')}</Text><Text variant="caption" tone="tertiary">{part.aspect}</Text><Text variant="caption" tone="tertiary">{t('app.music.video.output.noWatermark')}</Text><Text variant="caption" tone="tertiary">{t('app.music.video.output.noText')}</Text>
            </View>
            <Text variant="footnote" tone="secondary">{t('app.music.video.private')}</Text>
            <Text tone="secondary">{t('app.music.video.receipt.rules')}</Text>
        </OptionSheet>
    </SafeKeyboardFormScrollView>;
}
