import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';
import { MusicPlayer } from './MusicPlayer';
import { secondTakePlayback } from '../../lib/music/player';
import type { MusicSongDetail } from '../../lib/music/types';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';

// The second version Crun made from the same request (ADR-0387). Listen only.
// Its player mounts only once asked, so opening a song fetches nothing extra.
export function MusicSecondTake({ song }: { song: MusicSongDetail }) {
    const s = useThemedStyles(sheets);
    const [open, setOpen] = useState(false);
    // Keyed on what the take depends on: a reloaded song must not hand the player a new input and restart it.
    const url = song.second_take?.audio_url;
    const input = useMemo(() => secondTakePlayback(song), [song.id, song.job_id, song.lifecycle_status, url]);
    if (!input) return null;
    return <View style={s.box}>
        <Text variant="title3" accessibilityRole="header">{t('music.secondTake.title')}</Text>
        <Text variant="footnote" tone="secondary">{t('music.secondTake.body')}</Text>
        {open ? <MusicPlayer input={input} autoPlay name={t('music.secondTake.title')} />
            : <Button variant="secondary" icon="play" label={t('music.secondTake.listen')} onPress={() => setOpen(true)} />}
    </View>;
}
const sheets = themedStyles(() => ({ box: { gap: ds.space.sm } }));
