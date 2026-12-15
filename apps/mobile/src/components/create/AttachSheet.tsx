import { ds } from '../../theme';
import { useEffect, useRef, type ReactNode, type ComponentRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { OptionSheet } from './OptionSheet';
import { t } from '../../lib/i18n';
import type { ApiClient } from '../../lib/api';
import type { GenerationReference } from '../../lib/sources';
import { JobThumb, useAssetLinks, type AssetLinks } from '../JobThumb';
import { getUploadPreview } from '../SourcePicker';
const lookupUploadPreview = (key: string) => (typeof getUploadPreview === 'function' ? getUploadPreview(key) : null);
export type AttachItem = {
    key: string;
    label: string;
    content: ReactNode;
    /** A file is in it. */
    filled?: boolean;
    /** Attached references in this slot so main Create tiles render real thumbnails. */
    references?: readonly GenerationReference[];
};
function TilePreview({ reference, links, label }: { reference: GenerationReference; links: AssetLinks | null; label: string }) {
    const s = useThemedStyles(sheets);
    if (reference.origin === 'asset' && links) {
        return <View style={s.thumbBox} testID="source-tile-thumb"><JobThumb links={links} jobId={reference.asset_id} size={62} /></View>;
    }
    const localUri = reference.origin === 'upload' ? lookupUploadPreview(reference.key) : null;
    if (localUri) {
        return <Image source={{ uri: localUri }} cachePolicy="memory" contentFit="cover" style={s.thumbImage} testID="source-tile-thumb" accessibilityElementsHidden importantForAccessibility="no" />;
    }
    return <><Icon name="check" size={22} tone="accent" /><Text variant="caption" numberOfLines={1}>{label}</Text></>;
}
export function SourceTiles({ items, onPick, api }: { items: readonly AttachItem[]; onPick: (key: string) => void; api?: ApiClient }) {
    const s = useThemedStyles(sheets);
    return api ? <SourceTilesWithApi items={items} onPick={onPick} api={api} /> : <SourceTilesList items={items} onPick={onPick} links={null} />;
}
function SourceTilesWithApi({ items, onPick, api }: { items: readonly AttachItem[]; onPick: (key: string) => void; api: ApiClient }) {
    const links = useAssetLinks(api);
    return <SourceTilesList items={items} onPick={onPick} links={links} />;
}
function SourceTilesList({ items, onPick, links }: { items: readonly AttachItem[]; onPick: (key: string) => void; links: AssetLinks | null }) {
    const s = useThemedStyles(sheets);
    return <ScrollView horizontal contentContainerStyle={s.row}>
        {items.map(item => {
            const first = item.references?.[0];
            const count = item.references?.length ?? 0;
            const hasPreview = !!item.filled && !!first && ((first.origin === 'asset' && !!links) || (first.origin === 'upload' && !!lookupUploadPreview(first.key)));
            return <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label} accessibilityHint={t('create.composer.opensOptions')} accessibilityState={{ selected: !!item.filled }}
                onPress={() => onPick(item.key)} style={[s.tile, item.filled && s.filled]}>
                {hasPreview && first ? <>
                    <TilePreview reference={first} links={links} label={item.label} />
                    <View style={s.badge} pointerEvents="none">
                        {count > 1 ? <Text variant="caption" style={s.badgeText}>{`+${count - 1}`}</Text> : <Icon name="check" size={16} tone="accent" />}
                    </View>
                </> : <><Icon name={item.filled ? 'check' : 'paperclip'} size={22} {...(item.filled ? { tone: 'accent' as const } : {})} /><Text variant="caption" numberOfLines={1}>{item.label}</Text></>}
            </Pressable>;
        })}
    </ScrollView>;
}
export function AttachSheet({ visible, selected, onClose, items, children }: {
    visible: boolean; selected: string | null; onClose: () => void; items: readonly AttachItem[]; children: ReactNode;
}) {
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
    const positions = useRef<Record<string, number>>({});
    const reveal = () => { if (visible && selected) scroll.current?.scrollTo({ y: positions.current[selected] ?? 0, animated: false }); };
    useEffect(reveal, [visible, selected]);
    return <OptionSheet keepMounted visible={visible} title={t('create.workspace.references')} onClose={onClose} scrollRef={scroll} onLayout={reveal}>
            {items.map(item => <View key={item.key} onLayout={event => { positions.current[item.key] = event.nativeEvent.layout.y; reveal(); }}>{item.content}</View>)}
            {children}
    </OptionSheet>;
}
const sheets = themedStyles(p => ({
    row: { gap: ds.space.sm }, tile: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: ds.radius.sm, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1, overflow: 'hidden' },
    filled: { borderColor: p.accent },
    thumbBox: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
    thumbImage: { width: '100%', height: '100%' },
    badge: { position: 'absolute', top: 3, end: 3, minWidth: 18, height: 18, paddingHorizontal: 3, borderRadius: 9, backgroundColor: p.bgElevated1, borderWidth: 1, borderColor: p.accent, alignItems: 'center', justifyContent: 'center' },
    badgeText: { color: p.accent, fontWeight: '700', fontSize: 10 },
}));
