import { View } from 'react-native';
import { HeaderCredits } from '../../../../components/HeaderChips';
import { useEffect, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Button, useThemedStyles } from '../../../../components/ui';
import { EmptyState } from '../../../../components/EmptyState';
import { VideoForm } from '../../../../components/music/video/VideoForm';
import { videoSheets } from '../../../../components/music/video/VideoParts';
import { useVideoAccount } from '../../../../lib/music/video/useVideoAccount';
import { useRetryVideosState, useVideosState } from '../../../../lib/music/video/useVideosAvailable';
import { t } from '../../../../lib/i18n';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export default function NewMusicVideo() {
    const s = useThemedStyles(videoSheets);
    const who = useVideoAccount();
    const state = useVideosState();
    // Opened only when a video can be made. Once open it stays, so that a press and what was typed stay in view.
    const [opened, setOpened] = useState(state === 'on');
    useEffect(() => { if (state === 'on') setOpened(true); }, [state]);
    const retry = useRetryVideosState();
    const { song } = useLocalSearchParams<{ song?: string }>();
    const initial = typeof song === 'string' && UUID.test(song) ? song : null;
    return <View style={s.screen}>
        <Stack.Screen options={{ title: t('app.music.video.new.title'), headerRight: () => <HeaderCredits /> }} />
        {!opened ? <>
            <EmptyState title={t(state === 'off' ? 'musicVideo.off' : 'app.music.video.loading')} actionLabel={t('app.music.video.back')} href={'/music/videos' as never} />
            {state === 'unknown' ? <Button variant="tertiary" label={t('app.music.video.retry')} onPress={retry} /> : null}
        </> : <>
            {who ? <VideoForm key={`${who.account}:${initial ?? ''}`} who={who} initialSong={initial} /> : null}
        </>}
    </View>;
}
