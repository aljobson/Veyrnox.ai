import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';
import { VeyLoader } from '../VeyLoader';
import { useMusicPlayer } from '../../lib/music/useMusicPlayer';
import type { PlaybackInput } from '../../lib/music/player';
import { plural, t, rawText } from '../../lib/i18n';
import { ds } from '../../theme';
import { useAnnouncement } from '../../lib/useAnnouncement';

// `name` tells two players on one screen apart for screen readers; the visible text is unchanged.
export function MusicPlayer({ input, onDuration, autoPlay = false, compact = false, name }: { input: PlaybackInput; onDuration?: (seconds: number) => void; autoPlay?: boolean; compact?: boolean; name?: string }) {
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
    const toggle = t(state.state === 'playing' ? 'music.pause' : state.state === 'error' || state.state === 'held' ? 'music.retry' : 'music.play');
    return <View style={s.box}>
        <Text variant="callout">{message}</Text>
        {state.state === 'loading' ? <VeyLoader label={message} showLabel /> : null}
        {state.retryAt ? <Text variant="footnote">{t('music.cooldown')}</Text> : null}
        {(() => { const position = Math.floor(Math.max(0, state.position - input.start)), duration = Math.floor(Math.max(0, (input.end ?? state.duration) - input.start));
            // Before the length is known and nothing has played, a bare "0 seconds" says nothing: show no line.
            if (duration <= 0 && position === 0 && (state.state === 'idle' || state.state === 'loading')) return null;
            return <Text variant="footnote" tone="secondary">{duration > 0 ? t('music.progress', { position, duration }) : plural('form.seconds', position)}</Text>; })()}
        <View style={compact ? s.box : s.controls}>
            <Button variant="secondary" icon="seekBack" iconOnly label={t('music.back10')} accessibilityLabel={named(t('music.back10'))} onPress={() => void player.seek(state.position - 10)} disabled={state.state === 'idle' || state.state === 'loading'} />
            <View style={compact ? undefined : s.play}>
                <Button icon={state.state === 'playing' ? 'pauseFill' : state.state === 'error' || state.state === 'held' ? undefined : 'playFill'} label={t(state.state === 'playing' ? 'music.pause' : state.state === 'error' || state.state === 'held' ? 'music.retry' : 'music.play')} accessibilityLabel={named(toggle)}
                    disabled={state.state === 'loading'} onPress={() => state.state === 'playing' ? player.pause() : void player.play(input)} />
            </View>
            <Button variant="secondary" icon="seekForward" iconOnly label={t('music.forward10')} accessibilityLabel={named(t('music.forward10'))} onPress={() => void player.seek(state.position + 10)} disabled={state.state === 'idle' || state.state === 'loading'} />
        </View>
        <Text variant="footnote" tone="secondary">{t('music.foreground')}</Text>
    </View>;
}
const sheets = themedStyles(() => ({ box: { gap: ds.space.md }, controls: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm }, play: { flex: 1 } }));
