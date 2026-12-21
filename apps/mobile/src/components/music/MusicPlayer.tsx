import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';
import { VeyLoader } from '../VeyLoader';
import { useMusicPlayer } from '../../lib/music/useMusicPlayer';
import type { PlaybackInput, PlayerState } from '../../lib/music/player';
import { t, rawText } from '../../lib/i18n';
import { ds } from '../../theme';
import { useAnnouncement } from '../../lib/useAnnouncement';

// Keep the spoken name separate from a supplied track title.
export function MusicPlayer({ input, onDuration, autoPlay = false, compact = false, title, name }: { input: PlaybackInput; onDuration?: (seconds: number) => void; autoPlay?: boolean; compact?: boolean; title?: string; name?: string }) {
    const s = useThemedStyles(sheets);
    const player = useMusicPlayer();
    const { state } = player;
    const play = useRef(player.play);
    play.current = player.play;
    const prepare = useRef(player.prepare);
    prepare.current = player.prepare;
    useEffect(() => {
        if (player.initializing) return;
        if (autoPlay) void play.current(input);
        else void prepare.current(input);
    }, [autoPlay, input, player.initializing]);
    useEffect(() => { if (state.duration > 0) onDuration?.(state.duration); }, [onDuration, state.duration]);
    const message = t(`music.player.${state.state}`);
    const named = (text: string) => name ? `${rawText(name)}: ${rawText(text)}` : text;
    useAnnouncement(named(message), { everywhere: true });
    return <View style={s.box}>
        {title ? <Text variant="bodyStrong" numberOfLines={2}>{title}</Text> : null}
        <Text variant="callout">{message}</Text>
        {state.state === 'loading' ? <VeyLoader label={message} showLabel /> : null}
        {state.retryAt ? <Text variant="footnote">{t('music.cooldown')}</Text> : null}
        <MusicTransport state={state} start={input.start} end={input.end} compact={compact} name={name}
            seek={player.seek} onToggle={() => state.state === 'playing' ? player.pause() : void player.play(input)} />
        <Text variant="footnote" tone="secondary">{t('music.foreground')}</Text>
    </View>;
}

function clock(seconds: number) {
    const minutes = Math.floor(seconds / 60);
    const prefix = minutes >= 60 ? Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') : minutes;
    return prefix + ':' + String(seconds % 60).padStart(2, '0');
}

export function MusicTransport({ state, start, end, compact, name, seek, onToggle, queue }: {
    state: PlayerState; start: number; end?: number; compact?: boolean; name?: string;
    queue?: { previous?: () => void; next?: () => void };
    seek(seconds: number): void; onToggle(): void;
}) {
    const s = useThemedStyles(sheets);
    const named = (text: string) => name ? rawText(name) + ': ' + rawText(text) : text;
    const retry = state.state === 'error' || state.state === 'held';
    const toggle = t(state.state === 'playing' ? 'music.pause' : retry ? 'music.retry' : 'music.play');
    const canSeek = state.state === 'playing' || state.state === 'paused' || (state.state === 'idle' && state.duration > 0);
    const duration = Math.max(0, Math.floor((end ?? state.duration) - start));
    const elapsed = Number.isFinite(state.position) ? Math.max(0, Math.floor(state.position - start)) : 0;
    const position = duration ? Math.min(elapsed, duration) : elapsed;
    const progress = duration ? t('music.progress', { position, duration }) : t('music.progressUnknown', { position });
    return <View style={s.group}>
        <View style={s.controls}>
            {queue ? <Button variant="tertiary" style={s.step} icon="arrowLeft" iconOnly label={t('musicPlaylists.previous')}
                onPress={queue.previous} disabled={!queue.previous} /> : null}
            <Button variant="secondary" style={s.step} icon="seekBack" label="10"
                accessibilityLabel={named(t('music.back10'))} onPress={() => void seek(state.position - 10)} disabled={!canSeek} />
            <View style={s.play}>
                <Button icon={state.state === 'playing' ? 'pauseFill' : state.state === 'error' || state.state === 'held' ? undefined : 'playFill'}
                    style={s.toggle} iconOnly={(compact || !!queue) && !retry}
                    label={t(state.state === 'playing' ? 'music.pause' : state.state === 'error' || state.state === 'held' ? 'music.retry' : 'music.play')} accessibilityLabel={named(toggle)}
                    disabled={state.state === 'loading'} onPress={onToggle} />
            </View>
            <Button variant="secondary" style={s.step} icon="seekForward" label="10"
                accessibilityLabel={named(t('music.forward10'))} onPress={() => void seek(state.position + 10)} disabled={!canSeek} />
            {queue ? <Button variant="tertiary" style={s.step} icon="arrowRight" iconOnly label={t('musicPlaylists.next')}
                onPress={queue.next} disabled={!queue.next} /> : null}
        </View>
        <View accessible accessibilityRole="progressbar" accessibilityLabel={named(progress)}
            accessibilityValue={duration ? { min: 0, now: position, max: duration } : undefined}>
            <View style={s.track}>
                <View style={[s.fill, { width: duration ? `${position / duration * 100}%` : '0%' }]} />
            </View>
            <View style={s.times}>
                <Text variant="footnote" tone="secondary">{clock(position)}</Text>
                <Text variant="footnote" tone="secondary">{duration ? clock(duration) : '--:--'}</Text>
            </View>
        </View>
    </View>;
}

const sheets = themedStyles(p => ({
    box: { gap: ds.space.md },
    group: { gap: ds.space.sm },
    controls: { flexDirection: 'row', alignItems: 'center', gap: ds.space.xs, flexWrap: 'wrap', justifyContent: 'center' },
    step: { paddingHorizontal: 2, gap: 2, borderRadius: ds.radius.pill },
    toggle: { paddingHorizontal: ds.space.xs, borderRadius: ds.radius.pill },
    play: { flex: 1, minWidth: 48 },
    track: { height: 5, borderRadius: ds.radius.pill, backgroundColor: p.borderStrong, overflow: 'hidden' },
    fill: { height: 5, backgroundColor: p.accent, borderRadius: ds.radius.pill },
    times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: ds.space.xs },
}));
