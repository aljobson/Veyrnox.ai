import { Stack, useLocalSearchParams } from 'expo-router';
import { useThemedStyles } from '../../../../components/ui';
import { SafeKeyboardFormScrollView } from '../../../../components/SafeContentScrollView';
import { VideoDetailBody } from '../../../../components/music/video/VideoDetailBody';
import { videoSheets } from '../../../../components/music/video/VideoParts';
import { useVideoAccount } from '../../../../lib/music/video/useVideoAccount';
import { useVideosState } from '../../../../lib/music/video/useVideosAvailable';
import { t } from '../../../../lib/i18n';
import { ds } from '../../../../theme';

export default function MusicVideoScreen() {
    const s = useThemedStyles(videoSheets);
    const who = useVideoAccount();
    const state = useVideosState();
    const { id } = useLocalSearchParams<{ id: string }>();
    return <SafeKeyboardFormScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.lg}>
        <Stack.Screen options={{ title: t('app.music.video.title') }} />
        {who ? <VideoDetailBody key={`${who.account}:${id}`} who={who} id={id} enabled={state === 'on'} /> : null}
    </SafeKeyboardFormScrollView>;
}
