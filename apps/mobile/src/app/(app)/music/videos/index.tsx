import { Stack } from 'expo-router';
import { Text, useThemedStyles } from '../../../../components/ui';
import { SafeContentScrollView } from '../../../../components/SafeContentScrollView';
import { VideoList } from '../../../../components/music/video/VideoList';
import { videoSheets } from '../../../../components/music/video/VideoParts';
import { useVideoAccount } from '../../../../lib/music/video/useVideoAccount';
import { useVideosState } from '../../../../lib/music/video/useVideosAvailable';
import { t } from '../../../../lib/i18n';
import { ds } from '../../../../theme';

export default function MusicVideos() {
    const s = useThemedStyles(videoSheets);
    const who = useVideoAccount();
    const state = useVideosState();
    return <SafeContentScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.lg}>
        <Stack.Screen options={{ title: t('app.music.video.home.title') }} />
        <Text tone="secondary">{t('app.music.video.home.intro')}</Text>
        {who ? <VideoList key={who.account} who={who} enabled={state === 'on'} off={state === 'off'} /> : null}
    </SafeContentScrollView>;
}
