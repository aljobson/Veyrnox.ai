import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { t } from '../../lib/i18n';
import { claimAudioFocus, releaseAudioFocus } from '../../lib/audioFocus';
import { getSong } from '../../lib/music/client';
import { songPlayback, type PlaybackInput } from '../../lib/music/player';
import { Button, Text } from '../ui';
import { MusicPlayer } from './MusicPlayer';

export function PrivatePreview({ id, title }: { id: string; title: string }) {
    const { api } = useAuth();
    const [attempt, retry] = useState(0);
    const [input, set] = useState<PlaybackInput | null>();
    useEffect(() => {
        let live = true;
        void getSong(api, id).then(songPlayback).then(value => { if (live) set(value); }, () => { if (live) set(null); });
        return () => { live = false; };
    }, [api, id, attempt]);
    return input ? <MusicPlayer input={input} title={title} name={title} compact autoPlay /> :
        input === null ? <>
            <Text accessibilityRole="alert">{t('musicDiscover.home.audioOffline')}</Text>
            <Button label={t('music.retry')} onPress={() => { set(undefined); retry(n => n + 1); }} />
        </> : <Text accessibilityLiveRegion="polite">{t('music.loading')}</Text>;
}

export function LicensedPreview({ url, stop, fail }: { url: string; stop: () => void; fail: () => void }) {
    const player = useAudioPlayer(url);
    const status = useAudioPlayerStatus(player);
    useEffect(() => {
        const focus = 'discover:' + url;
        claimAudioFocus(focus, stop);
        void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
        // iOS can report an error on just one event before returning to idle.
        const sub = player.addListener('playbackStatusUpdate', event => {
            if (event.error || event.playbackState === 'failed') fail();
        });
        player.play();
        return () => { sub.remove(); releaseAudioFocus(focus); };
    }, [player, url, stop, fail]);
    useEffect(() => {
        if (status.didJustFinish) return stop();
        if (status.error || status.playbackState === 'failed') return fail();
        if (status.isLoaded && !status.isBuffering) return;
        const timer = setTimeout(fail, 15000);
        return () => clearTimeout(timer);
    }, [status.error, status.didJustFinish, status.isLoaded, status.isBuffering, status.playbackState, stop, fail]);
    return !status.isLoaded || status.isBuffering ? <Text>{t('music.loading')}</Text> : null;
}
