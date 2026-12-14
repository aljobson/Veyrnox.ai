import { rawText } from '../../lib/i18n/translate';
import type { VideoThumbnail } from 'expo-video';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import type { ApiClient } from '../../lib/api';
import { choiceId, type CreationPick, type MediaChoice } from '../../lib/publishMediaChoice';
import { formatLocale, t } from '../../lib/i18n';
import { posterFor } from '../../lib/videoPoster';
import { ds } from '../../theme';
import { Card, Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { useMediaAsset } from './ChosenMediaPreview';

type Props = { api: ApiClient; picks: CreationPick[]; choices: MediaChoice[]; max: number; disabled: boolean; onToggle: (pick: CreationPick) => void };
export function MediaLibraryGrid({ api, picks, choices, max, disabled, onToggle }: Props) {
    const s = useThemedStyles(sheets);
    const rows = Array.from({ length: Math.ceil(Math.min(picks.length, 24) / 3) }, (_, i) => picks.slice(i * 3, i * 3 + 3));
    return <View style={s.grid}>{rows.map((row, i) => <View key={i} style={s.row}>
        {row.map(pick => {
            const selected = choices.some(choice => choiceId(choice) === choiceId(pick));
            return <Tile key={pick.job.job_id} api={api} pick={pick} selected={selected} disabled={disabled || (!selected && max > 1 && choices.length >= max)} onToggle={onToggle} />;
        })}
        {Array.from({ length: 3 - row.length }, (_, j) => <View key={j} style={s.space} />)}
    </View>)}</View>;
}
function Tile({ api, pick, selected, disabled, onToggle }: { api: ApiClient; pick: CreationPick; selected: boolean; disabled: boolean; onToggle: Props['onToggle'] }) {
    const s = useThemedStyles(sheets);
    const uri = useMediaAsset(api, pick.job.job_id), video = pick.mediaType === 'video';
    const [failed, setFailed] = useState<string | null>(null);
    const frame = useVideoFrame(pick.job.job_id, video ? uri : null);
    const source = video ? frame : uri && failed !== uri ? { uri } : null;
    return <Card style={s.tile} selected={selected} disabled={disabled} onPress={() => onToggle(pick)}
        accessibilityRole="button" accessibilityState={{ selected, disabled }}
        accessibilityLabel={rawText(t('publishParity.media.tile', { name: pick.name, type: t(pick.mediaType === 'image' ? 'publishUploads.image' : 'publishUploads.video'), date: new Date(pick.job.created_at).toLocaleDateString(formatLocale()) }))}>
        <Text numberOfLines={1} variant="caption">{pick.name}</Text>
        <View style={s.picture}>{source ? <Image source={source} cachePolicy="none" contentFit="cover" style={s.image} accessibilityElementsHidden importantForAccessibility="no" onError={() => setFailed(uri)} /> : <Icon name={video ? 'play' : 'image'} size={24} />}
            {video && source ? <View style={s.play}><Icon name="play" size={16} /></View> : null}</View>
        {selected ? <View style={s.badge}><Icon name="check" size={16} /></View> : null}
    </Card>;
}
// One frame of the video, so that videos can be told apart. Without one the tile keeps its play icon.
function useVideoFrame(jobId: string, url: string | null) {
    const [frame, setFrame] = useState<{ url: string; picture: VideoThumbnail | null } | null>(null);
    useEffect(() => {
        if (!url) return;
        let live = true;
        void posterFor(jobId, url).then(picture => { if (live) setFrame({ url, picture }); });
        return () => { live = false; };
    }, [jobId, url]);
    return url && frame?.url === url ? frame.picture : null;
}
const sheets = themedStyles(p => ({
    grid: { gap: 8 }, row: { flexDirection: 'row', gap: 8 }, space: { flex: 1 },
    tile: { flex: 1, flexDirection: 'column-reverse', minWidth: 96, aspectRatio: 1, borderRadius: ds.radius.md, padding: 4, overflow: 'hidden' },
    picture: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.bgElevated1 },
    image: { width: '100%', height: '100%' },
    play: { position: 'absolute', bottom: 4, start: 4, backgroundColor: p.bgElevated1, borderRadius: ds.radius.md, padding: 2 },
    badge: { position: 'absolute', top: 4, right: 4, backgroundColor: p.accentSubtle, borderRadius: ds.radius.md, padding: 2 },
}));
