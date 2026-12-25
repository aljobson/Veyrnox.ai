import { View } from 'react-native';
import { headerCreditsOptions } from '../../../../components/HeaderChips';
import { useEffect, useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Button, useThemedStyles } from '../../../../components/ui';
import { CreateTypeTabs, type CreateType } from '../../../../components/create/CreateTypeTabs';
import { requestCreateType } from '../../../../lib/createType';
import { oneCreateBox } from '../../../../lib/oneCreateBox';
import { MusicStudioButton, MusicTypeRow } from '../../../../components/create/MusicBoxParts';
import { ds } from '../../../../theme';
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
    const { song, idea } = useLocalSearchParams<{ song?: string; idea?: string }>();
    const initial = typeof song === 'string' && UUID.test(song) ? song : null;
    const router = useRouter();
    const openType = (type: CreateType) => {
        if (type === 'song') { router.replace('/music/create'); return; }
        // The form is kept as a draft on the phone, so the words are still here on return.
        if (type !== 'musicVideo') { requestCreateType(type); router.dismissTo('/create'); }
    };
    // Opened for one song: choosing another type would throw that start away, so the choice is not offered.
    const words = typeof idea === 'string' ? idea : undefined, oneBox = oneCreateBox();
    const tabs = initial ? null : oneBox ? <><MusicTypeRow making="musicVideo" words={words ?? ''} /><MusicStudioButton /></> : <CreateTypeTabs value="musicVideo" onChange={openType} onStudio={() => router.push('/beats')} />;
    return <View style={s.screen}>
        <Stack.Screen options={{ title: t('create.goal.musicVideo'), ...headerCreditsOptions() }} />
        {!opened ? <>
            {tabs ? <View style={{ paddingHorizontal: ds.space.gutter, paddingTop: ds.space.md, gap: ds.space.sm }}>{tabs}</View> : null}
            <EmptyState title={t(state === 'off' ? 'musicVideo.off' : 'app.music.video.loading')} actionLabel={t('app.music.video.back')} href={'/music/videos' as never} />
            {state === 'unknown' ? <Button variant="tertiary" label={t('app.music.video.retry')} onPress={retry} /> : null}
        </> : <>
            {who ? <VideoForm key={`${who.account}:${initial ?? ''}`} who={who} initialSong={initial} initialWords={words} tabs={oneBox ? null : tabs} /> : null}
        </>}
    </View>;
}
