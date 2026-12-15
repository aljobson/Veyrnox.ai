import { View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import { t } from '../../lib/i18n';
import { MUSIC_LYRIC_REQUEST_MAX } from '../../lib/music/lyricAssistantHandoff';
import { ds } from '../../theme';
import { Button, Text, TextField } from '../ui';
import { MusicLyricistProfiles } from './MusicLyricistProfiles';

/** Work on the lyrics with Chat. It only prepares a Chat draft: nothing is sent or charged until Send is pressed there. */
export function MusicCoWrite({ api, lyrics, sessionGeneration, request, onRequest, onWork, onProfiles, onOpenChat, disabled }: {
    api: ApiClient; lyrics: string; sessionGeneration: number; request: string; onRequest: (value: string) => void;
    /** Missing while the saved draft is not there yet: a reply could not come back to it. */
    onWork?: () => void; onProfiles: () => void; onOpenChat: (id: string) => void; disabled?: boolean;
}) {
    return <>
        <MusicLyricistProfiles api={api} lyrics={lyrics} sessionGeneration={sessionGeneration} onOpenChat={onOpenChat} />
        {onWork ? <>
            <Text variant="title3" accessibilityRole="header">{t('music.lyricAssistant.title')}</Text>
            <Text>{t('music.lyricAssistant.help')}</Text>
            <TextField accessibilityLabel={t('music.lyricAssistant.request')} label={t('music.lyricAssistant.request')}
                value={request} maxLength={MUSIC_LYRIC_REQUEST_MAX} multiline onChangeText={onRequest} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm }}>
                <Button variant="secondary" label={t('music.lyricAssistant.manageProfiles')} onPress={onProfiles} />
                <Button variant="secondary" label={t('music.lyricAssistant.work')} disabled={!request.trim() || disabled} onPress={onWork} />
            </View>
        </> : null}
    </>;
}

/** What Chat proposes beside the words in the draft. Nothing changes until the person applies it. */
export function MusicLyricReviewBody({ lyrics, current, onApply, onDiscard }: { lyrics: string; current: string; onApply: () => void; onDiscard: () => void }) {
    return <>
        <Text variant="bodyStrong">{t('music.lyricAssistant.proposal')}</Text>
        <Text selectable>{lyrics}</Text>
        <Text variant="bodyStrong">{t('music.lyricAssistant.currentDraft')}</Text>
        <Text selectable>{current || t('music.lyricAssistant.emptyDraft')}</Text>
        <Text>{t('music.lyricAssistant.reviewHelp')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm }}>
            <Button label={t('music.lyricAssistant.apply')} onPress={onApply} />
            <Button variant="secondary" label={t('music.lyricAssistant.discard')} onPress={onDiscard} />
        </View>
    </>;
}
