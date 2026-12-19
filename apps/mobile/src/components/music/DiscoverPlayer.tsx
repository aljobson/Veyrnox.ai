import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { t } from '../../lib/i18n';
import { claimAudioFocus, releaseAudioFocus } from '../../lib/audioFocus';
import { getSong } from '../../lib/music/client';
import { songPlayback, type PlaybackInput } from '../../lib/music/player';
import { Text } from '../ui';
import { MusicPlayer } from './MusicPlayer';

export function PrivatePreview({ id, title }: { id: string; title: string }) {
    const { api } = useAuth();
    const [input, set] = useState<PlaybackInput | null>();
    useEffect(() => {
        let live = true;
        void getSong(api, id).then(songPlayback).then(value => { if (live) set(value); }, () => { if (live) set(null); });
        return () => { live = false; };
    }, [api, id]);
    return input ? <MusicPlayer input={input} name={title} autoPlay /> :
        <Text accessibilityLiveRegion="polite">{input === null ? t('musicDiscover.home.audioOffline') : t('music.loading')}</Text>;
}

export function LicensedPreview({ url, stop, fail }: { url: string; stop: () => void; fail: () => void }) {
    const player = useAudioPlayer(url);
    const status = useAudioPlayerStatus(player);
    useEffect(() => {
        const focus = 'discover:' + url;
        claimAudioFocus(focus, stop);
        void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
        player.play();
        return () => releaseAudioFocus(focus);
    }, [player, url, stop]);
    useEffect(() => {
        if (status.didJustFinish) return stop();
        if (status.playbackState === 'failed') return fail();
        if (status.isLoaded && !status.isBuffering) return;
        const timer = setTimeout(fail, 15000);
        return () => clearTimeout(timer);
    }, [status.didJustFinish, status.isLoaded, status.isBuffering, status.playbackState, stop, fail]);
    return null;
}
