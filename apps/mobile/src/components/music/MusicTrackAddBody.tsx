import { useMemo } from 'react';
import { Stack } from 'expo-router';
import { TextInput, View } from 'react-native';
import { Button, Card, IconChoiceGrid, Text, themedStyles, useThemedStyles } from '../ui';
import { MusicNotice } from './MusicNotice';
import { MusicOrderNotice } from './MusicOrderNotice';
import { MusicActionQuoteCard } from './MusicActionQuoteCard';
import { MusicPlayer } from './MusicPlayer';
import { useSongActionScreen } from './useSongActionScreen';
import { trackAddAction } from '../../lib/music/trackAddAction';
import { initialTrackAddParameters, switchTrackAddMode } from '../../lib/music/trackAddForm';
import { trackAddMessage, trackAddStatusMessage } from '../../lib/music/trackAddMessages';
import { validTrackAdd } from '../../lib/music/validateTrackAdd';
import { MUSIC_PROMPT_MAX, MUSIC_LYRICS_MAX } from '../../lib/music/shared';
import type { TrackAddParameters } from '../../lib/music/trackAddTypes';
import { t } from '../../lib/i18n';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { ds } from '../../theme';
import { SafeKeyboardFormScrollView } from '../SafeContentScrollView';
export function MusicTrackAddBody({ id }: { id: string }) {
    const { flow, state, quote, waiting } = useSongActionScreen(id, trackAddAction);
    const s = useThemedStyles(sheets);
    const parameters = (state.input.parameters ?? initialTrackAddParameters) as TrackAddParameters;
    const edit = (patch: Partial<TrackAddParameters>) => flow.edit({ parameters: { ...parameters, ...patch } });
    const locked = state.busy, sent = waiting?.input?.parameters, error = state.error ? trackAddMessage(state.error) : null;
    const stalled = state.poll?.state === 'waiting';
    const status = state.poll?.value;
    const message = trackAddStatusMessage(status, stalled);
    useAnnouncement(state.result ? message : null, { everywhere: true });
    const playback = useMemo(() => state.result ? {
        songId: id, jobId: state.result.track_job_id, trackAddRequestId: state.result.request_id, start: 0,
    } : null, [id, state.result]);
    return <SafeKeyboardFormScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.lg}>
        <Stack.Screen options={{ title: t('musicTrackAdd.title') }} />
        <Text variant="title1" accessibilityRole="header">{t('musicTrackAdd.title')}</Text>
        {state.status === 'loading' ? <Text>{t('music.loading')}</Text>
            : waiting ? <MusicOrderNotice flow={flow} order={waiting.order} words={[sent?.prompt]} lyrics={sent?.lyrics} busy={state.busy} error={error} />
            : state.status === 'off' ? <MusicNotice message={t('music.off')} />
                : state.status === 'error' ? <MusicNotice message={t('music.loadError')} retry={() => void flow.load()} /> : <>
                    <Text>{state.song?.title}</Text><Text>{t('musicTrackAdd.session')}</Text>
                    {!state.result ? <>
                        <Text>{t('musicTrackAdd.mode')}</Text>
                        <IconChoiceGrid accessibilityLabel={t('musicTrackAdd.mode')} disabled={locked} value={parameters.mode}
                            onChange={mode => flow.edit({ parameters: switchTrackAddMode(parameters, mode) })}
                            options={[{ value: 'vocals', icon: 'microphone', label: t('musicTrackAdd.mode.vocals') },
                                { value: 'instrumental', icon: 'guitar', label: t('musicTrackAdd.mode.instrumental') }] as const} />
                        <Text>{t('musicGenerationActions.prompt')}</Text>
                        <TextInput accessibilityLabel={t('musicGenerationActions.prompt')} multiline maxLength={MUSIC_PROMPT_MAX}
                            editable={!locked} value={parameters.prompt} onChangeText={prompt => edit({ prompt })} style={s.input} />
                        {parameters.mode === 'vocals' ? <>
                            <Text>{t('musicTrackAdd.lyrics')}</Text>
                            <TextInput accessibilityLabel={t('musicTrackAdd.lyrics')} multiline maxLength={MUSIC_LYRICS_MAX}
                                editable={!locked} value={parameters.lyrics} onChangeText={lyrics => edit({ lyrics })} style={s.input} />
                            <Text>{t('musicTrackAdd.gender')}</Text>
                            <IconChoiceGrid accessibilityLabel={t('musicTrackAdd.gender')} disabled={locked} value={parameters.vocal_gender ?? 'auto'}
                                onChange={vocal_gender => edit({ vocal_gender })}
                                options={[{ value: 'auto', icon: 'sparkle', label: t('musicTrackAdd.gender.auto') },
                                    { value: 'female', icon: 'microphone', label: t('musicTrackAdd.gender.female') },
                                    { value: 'male', icon: 'microphone', label: t('musicTrackAdd.gender.male') }] as const} />
                            <Button variant="secondary" accessibilityRole="checkbox" accessibilityState={{ checked: parameters.lyrics_rights_confirmed }}
                                label={t('musicTrackAdd.lyricsRights')} disabled={locked} onPress={() => edit({ lyrics_rights_confirmed: !parameters.lyrics_rights_confirmed })} />
                        </> : null}
                        <Button variant="secondary" accessibilityRole="checkbox" accessibilityState={{ checked: state.input.rights_confirmed }}
                            label={t('musicGenerationActions.rights')} disabled={locked}
                            onPress={() => flow.edit({ rights_confirmed: !state.input.rights_confirmed, parameters })} />
                        <Button label={t('musicActions.action.review')} disabled={locked || !state.input.rights_confirmed || !validTrackAdd(parameters)}
                            onPress={() => void flow.review()} />
                        {quote ? <MusicActionQuoteCard quote={quote} busy={state.busy} onConfirm={() => void flow.confirm()}>
                            <Text>{t('musicGenerationActions.duration', { seconds: quote.source_duration_seconds })}</Text>
                            <Text>{t('musicTrackAdd.uploadPrice', { credits: quote.upload_credits })}</Text>
                            <Text>{t('musicTrackAdd.partPrice', { credits: quote.track_credits })}</Text>
                            <Text>{t('musicTrackAdd.charge')}</Text>
                        </MusicActionQuoteCard> : null}
                    </> : <>
                        <Card><Text accessibilityRole="header" variant="title3">{message}</Text>
                            {state.balance !== null ? <Text>{t('musicActions.action.remaining', { balance: state.balance })}</Text> : null}
                            {stalled && status?.state !== 'failed' ? <MusicNotice message={t('musicActions.action.waiting')} /> : null}
                            {stalled || status?.state === 'failed' ? <Button label={t('musicTrackAdd.checkAgain')} onPress={() => void flow.refresh()} /> : null}
                        </Card>
                        {status?.state === 'ready' && playback ? <MusicPlayer input={playback} /> : null}
                    </>}
                    {error ? <MusicNotice message={error} /> : null}
                    {state.error === 'revision_conflict' ? <Button label={t('musicActions.action.reload')} onPress={() => void flow.load()} /> : null}
                </>}
    </SafeKeyboardFormScrollView>;
}
const sheets = themedStyles(p => ({ screen: { flex: 1, backgroundColor: p.bg }, content: { gap: ds.space.md },
    input: { color: p.textPrimary, borderColor: p.borderSubtle, borderWidth: 1, borderRadius: 12, padding: ds.space.md, minHeight: 100, textAlignVertical: 'top' } }));
