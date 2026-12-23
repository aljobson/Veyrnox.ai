import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ApiClient } from '../lib/api';
import { getCacheUser } from '../lib/appCache';
import { publishBalance } from '../lib/balanceEvents';
import type { ReadyResult } from '../lib/veyMotion';
import { ds } from '../theme';
import { Button, Icon, Text, themedStyles, useThemedStyles } from './ui';
import { VeyCharacter } from './VeyCharacter';
import { t } from '../lib/i18n';
import { useAnnouncement } from '../lib/useAnnouncement';

export const READY_MOTION_MS = 4200; // Owner, 2026-12-08: the Ready burst was too quick and sparse.

type Props = {
    ready: ReadyResult;
    queued?: number;
    motion: boolean;
    onDismiss: () => void;
    onAction?: () => void;
    modal?: boolean;
    api?: Pick<ApiClient, 'getBalance'>;
};

export function ReadyCard({ ready, queued = 0, motion, onDismiss, onAction = onDismiss, modal = false, api }: Props) {
    const styles = useThemedStyles(sheets);
    const [balance, setBalance] = useState<number | null>(null);
    const read = useRef(0);
    useEffect(() => {
        const version = ++read.current;
        const owner = getCacheUser();
        setBalance(null);
        if (!api) return () => { read.current++; };
        void api.getBalance().then((next) => {
            if (version !== read.current || owner !== getCacheUser()) return;
            setBalance(next.balance);
            if (owner) publishBalance(owner, next.balance);
        }).catch(() => {});
        return () => { read.current++; };
    }, [api, ready.jobId]);
    const play = ready.mime.startsWith('audio/') || ready.mime.startsWith('video/');
    const title = ready.count && ready.count > 1 ? t('ready.results', { count: ready.count }) : t('ready.title');
    useAnnouncement(title, { eventKey: ready.jobId });
    const charged = Number.isFinite(ready.credits)
        ? t(balance === null ? 'ready.receipt' : 'ready.receiptBalance', { credits: ready.credits!, balance: balance ?? 0 })
        : null;
    const receipt = ready.credits === 0 && charged
        ? charged.replace(t('ready.receipt', { credits: 0 }), t('publishWorkflows.tier.free'))
        : charged;
    const open = () => {
        onAction();
        if (ready.target) { router.push(ready.target); return; }
        router.push({ pathname: '/job/[id]', params: { id: ready.jobId, ...(play ? { autoplay: '1' } : {}) } });
    };
    const again = () => {
        if (!ready.modelId || !ready.prompt) return;
        onAction();
        router.push({ pathname: '/create/[modelId]', params: { modelId: ready.modelId, prompt: ready.prompt } });
    };
    return (
        <View testID="ready-card" accessibilityLiveRegion="polite" style={[styles.card, modal && styles.modalCard]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('wins.close')} hitSlop={8} onPress={onDismiss} style={styles.close}>
                <Icon name="close" />
            </Pressable>
            <View style={styles.row}>
                <ReadyThumbnail ready={ready} />
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.vey}>
                    <VeyCharacter width={64} mood={motion ? 'clap' : 'cheer'} still={!motion} />
                </View>
                <View style={styles.copy}>
                    <Text variant="title3" accessibilityRole="header">{title}</Text>
                    {receipt ? <Text variant="caption">{receipt}</Text> : null}
                    {queued > 0 ? <Text variant="caption">{t('ready.more', { count: queued })}</Text> : null}
                </View>
            </View>
            <View style={styles.actions}>
                <Button containerStyle={styles.action} label={play ? t('editor.play') : t('publishReporting.open')} onPress={open} />
                {ready.modelId && ready.prompt ? <Button containerStyle={styles.action} variant="secondary" label={t('job.next.makeAnother')} onPress={again} /> : null}
            </View>
        </View>
    );
}

function ReadyThumbnail({ ready }: { ready: ReadyResult }) {
    const styles = useThemedStyles(sheets);
    if (ready.url && ready.mime.startsWith('image/')) return <Image source={{ uri: ready.url }} contentFit="cover" style={styles.thumbnail} accessible accessibilityLabel={t('job.title')} />;
    return <View style={styles.thumbnail} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Icon name={ready.mime.startsWith('audio/') ? 'audio' : ready.mime.startsWith('video/') ? 'play' : 'image'} />
    </View>;
}

const sheets = themedStyles((p) => ({
    card: { width: '100%', maxWidth: 520, padding: ds.space.md, gap: ds.space.md, borderRadius: ds.radius.xl, borderWidth: 1, borderColor: p.accent, backgroundColor: p.bgElevated1, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
    modalCard: { margin: ds.space.gutter, padding: ds.space.xl },
    close: { position: 'absolute', zIndex: 2, top: 2, end: 2, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, paddingEnd: 38 },
    thumbnail: { width: 64, height: 64, borderRadius: ds.radius.md, backgroundColor: p.bgElevated2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    vey: { width: 64, alignItems: 'center' },
    copy: { flex: 1, gap: ds.space.xs },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    action: { flexGrow: 1, minWidth: 132 },
}));

