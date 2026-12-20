import { ds } from '../../theme';
import { useEffect, useRef, type ReactNode, type RefObject, type ComponentRef } from 'react';
import { Keyboard, Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { ComposerIconButton } from './OptionChip';
import { LibraryVideoPreview } from '../library/LibraryVideoPreview';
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
    /** Maximum number of files this slot can hold, so multi-file slots keep an add tile visible beside thumbnails. */
    maxFiles?: number;
    /** Attached references in this slot so main Create tiles render real thumbnails. */
    references?: readonly GenerationReference[];
};
function TilePreview({ reference, links, label }: { reference: GenerationReference; links: AssetLinks | null; label: string }) {
    const s = useThemedStyles(sheets);
    if (reference.origin === 'asset' && links) {
        return <View style={s.thumbBox} testID="source-tile-thumb"><JobThumb links={links} playVideo jobId={reference.asset_id} size={62} /></View>;
    }
    const localUri = reference.origin === 'upload' ? lookupUploadPreview(reference.key) : null;
    if (localUri && reference.slot === 'video') return <View style={s.thumbBox}><LibraryVideoPreview url={localUri} /></View>;
    if (localUri) {
        return <Image source={{ uri: localUri }} cachePolicy="memory" contentFit="cover" style={s.thumbImage} testID="source-tile-thumb" accessibilityElementsHidden importantForAccessibility="no" />;
    }
    return <><Icon name="check" size={22} tone="accent" /><Text variant="caption" numberOfLines={1}>{label}</Text></>;
}
export function SourceTiles({ items, onPick, api }: { items: readonly AttachItem[]; onPick: (key: string) => void; api?: ApiClient }) {
    return api ? <SourceTilesWithApi items={items} onPick={onPick} api={api} /> : <SourceTilesList items={items} onPick={onPick} links={null} />;
}
function SourceTilesWithApi({ items, onPick, api }: { items: readonly AttachItem[]; onPick: (key: string) => void; api: ApiClient }) {
    const links = useAssetLinks(api);
    return <SourceTilesList items={items} onPick={onPick} links={links} />;
}
function SourceTilesList({ items, onPick, links }: { items: readonly AttachItem[]; onPick: (key: string) => void; links: AssetLinks | null }) {
    const s = useThemedStyles(sheets);
    const hasTilePreview = (reference: GenerationReference) => (reference.origin === 'asset' && !!links) || (reference.origin === 'upload' && !!lookupUploadPreview(reference.key));
    return <ScrollView horizontal contentContainerStyle={s.row}>
        {items.flatMap(item => {
            const refs = item.filled && item.references?.length ? item.references : [];
            if (!refs.length) {
                return [<Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label} accessibilityHint={t('create.composer.opensOptions')} accessibilityState={{ selected: !!item.filled }}
                    onPress={() => onPick(item.key)} style={[s.tile, item.filled && s.filled]}>
                    <Icon name={item.filled ? 'check' : 'paperclip'} size={22} {...(item.filled ? { tone: 'accent' as const } : {})} /><Text variant="caption" numberOfLines={1}>{item.label}</Text>
                </Pressable>];
            }
            const refTiles = refs.map((ref, index) => {
                const refKey = ref.origin === 'asset' ? `a:${ref.asset_id}` : `u:${ref.key}`;
                const previewable = hasTilePreview(ref);
                return <Pressable key={`${item.key}:${refKey}:${index}`} accessibilityRole="button"
                    accessibilityLabel={refs.length > 1 ? `${item.label} ${index + 1}` : item.label}
                    accessibilityHint={t('create.composer.opensOptions')} accessibilityState={{ selected: true }}
                    onPress={() => onPick(item.key)} style={[s.tile, s.filled]}>
                    {previewable ? <>
                        <TilePreview reference={ref} links={links} label={item.label} />
                        <View style={s.badge} pointerEvents="none">
                            <Icon name="check" size={16} tone="accent" />
                        </View>
                    </> : ref.slot !== 'audio' ? <Text variant="caption">{t('crunTemplates.previewUnavailable')}</Text> : <><Icon name="check" size={22} tone="accent" /><Text variant="caption" numberOfLines={1}>{item.label}</Text></>}
                </Pressable>;
            });
            if (item.maxFiles && item.maxFiles > refs.length) {
                refTiles.push(<Pressable key={`${item.key}:add`} accessibilityRole="button" accessibilityLabel={item.label} accessibilityHint={t('create.composer.opensOptions')} accessibilityState={{ selected: false }}
                    onPress={() => onPick(item.key)} style={s.tile}>
                    <Icon name="plus" size={20} /><Text variant="caption" numberOfLines={1}>{item.label}</Text>
                </Pressable>);
            }
            return refTiles;
        })}
    </ScrollView>;
}
export function AttachSheet({ visible, selected, onClose, items, children, scroll }: {
    visible: boolean; selected: string | null; onClose: () => void; items: readonly AttachItem[]; children: ReactNode;
    scroll: RefObject<ComponentRef<typeof ScrollView> | null>;
}) {
    const top = useRef(0);
    const positions = useRef<Record<string, number>>({});
    useEffect(() => {
        if (!visible) return;
        Keyboard.dismiss();
        const frame = requestAnimationFrame(() => scroll.current?.scrollTo({
            y: Math.max(0, top.current + (selected ? positions.current[selected] ?? 0 : 0) - 56), animated: false,
        }));
        return () => cancelAnimationFrame(frame);
    }, [visible, selected, scroll]);
    // Keep upload controllers mounted without covering the composer or pushing a route.
    return <View testID="create-attach-panel" accessibilityViewIsModal={false} style={visible ? { gap: ds.space.sm } : { display: 'none' }}
        onLayout={event => { if (visible) top.current = event.nativeEvent.layout.y; }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text variant="bodyStrong" accessibilityRole="header" style={{ flex: 1 }}>{t('create.workspace.references')}</Text>
            <ComposerIconButton icon="close" label={t('common.close')} onPress={onClose} />
        </View>
        {items.map(item => <View key={item.key} onLayout={event => { positions.current[item.key] = event.nativeEvent.layout.y; }}>{item.content}</View>)}
        {children}
    </View>;
}
const sheets = themedStyles(p => ({
    row: { gap: ds.space.sm }, tile: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: ds.radius.sm, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1, overflow: 'hidden' },
    filled: { borderColor: p.accent },
    thumbBox: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
    thumbImage: { width: '100%', height: '100%' },
    badge: { position: 'absolute', top: 3, end: 3, minWidth: 18, height: 18, paddingHorizontal: 3, borderRadius: 9, backgroundColor: p.bgElevated1, borderWidth: 1, borderColor: p.accent, alignItems: 'center', justifyContent: 'center' },
}));
