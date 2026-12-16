import { rawText } from '../../lib/i18n/translate';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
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
    const uri = useMediaAsset(api, pick.job.job_id);
    const [failed, setFailed] = useState<string | null>(null);
    const [poster, setPoster] = useState<VideoThumbnail | null>(null);
    useEffect(() => {
        if (pick.mediaType !== 'video' || !uri) { setPoster(null); return; }
        let live = true;
        void posterFor(pick.job.job_id, uri).then(frame => { if (live) setPoster(frame); }, () => { if (live) setPoster(null); });
        return () => { live = false; };
    }, [pick.job.job_id, pick.mediaType, uri]);
    const showImage = pick.mediaType === 'image' && !!uri && failed !== uri;
    const showVideoPoster = pick.mediaType === 'video' && !!poster;
    return <Card style={s.tile} selected={selected} disabled={disabled} onPress={() => onToggle(pick)}
        accessibilityRole="button" accessibilityState={{ selected, disabled }}
        accessibilityLabel={rawText(t('publishParity.media.tile', { name: pick.name, type: t(pick.mediaType === 'image' ? 'publishUploads.image' : 'publishUploads.video'), date: new Date(pick.job.created_at).toLocaleDateString(formatLocale()) }))}>
        <Text numberOfLines={1} variant="caption">{pick.name}</Text>
        <View style={s.picture}>
            {showImage ? <Image source={{ uri }} cachePolicy="memory" contentFit="cover" style={s.image} accessibilityElementsHidden importantForAccessibility="no" onError={() => setFailed(uri)} />
                : showVideoPoster ? <Image source={poster} cachePolicy="memory" contentFit="cover" style={s.image} accessibilityElementsHidden importantForAccessibility="no" testID="publish-video-poster" />
                : <Icon name={pick.mediaType === 'video' ? 'play' : 'image'} size={24} />}
            {pick.mediaType === 'video' && showVideoPoster ? <View style={s.videoBadge} pointerEvents="none"><Icon name="play" size={16} tint="#fff" /></View> : null}
        </View>
        {selected ? <View style={s.badge}><Icon name="check" size={16} /></View> : null}
    </Card>;
}
const sheets = themedStyles(p => ({
    grid: { gap: 8 }, row: { flexDirection: 'row', gap: 8 }, space: { flex: 1 },
    tile: { flex: 1, flexDirection: 'column-reverse', minWidth: 96, aspectRatio: 1, borderRadius: ds.radius.md, padding: 4, overflow: 'hidden' },
    picture: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.bgElevated1, borderRadius: ds.radius.sm, overflow: 'hidden' },
    image: { width: '100%', height: '100%' },
    videoBadge: { position: 'absolute', bottom: 4, end: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
    badge: { position: 'absolute', top: 4, right: 4, backgroundColor: p.accentSubtle, borderRadius: ds.radius.md, padding: 2 },
}));
