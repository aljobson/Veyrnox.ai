import { useEffect, useState } from 'react';
import { useVideoPlayer, VideoView } from 'expo-video';
import { StyleSheet, View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import type { MenuIcon } from '../../lib/menuIcons';
import { fetchAccounts } from '../../lib/publish';
import { canPublish } from '../../lib/publishDashboard';
import { studioColors as colors } from '../../theme';
import { Button, Icon, Text } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';

/** Publish can take a video from this phone only while uploads are open and this person may post for the brand. No answer counts as no. */
export function usePublishTakesPhoneFiles(api: Pick<ApiClient, 'request'>, asked: boolean): boolean {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!asked) { setOpen(false); return; }
        let live = true;
        fetchAccounts(api as ApiClient).then(state => { if (live) setOpen(state.uploadsEnabled && canPublish(state.brandRole)); }, () => { if (live) setOpen(false); });
        return () => { live = false; };
    }, [api, asked]);
    return open;
}

/** The finished file itself, not the editor's preview. It starts silent; the player's own controls turn the sound on. */
export function FinishedVideo({ uri, label }: { readonly uri: string; readonly label: string }) {
    const still = useReducedMotion();
    const player = useVideoPlayer(uri, created => { created.muted = true; created.loop = true; });
    useEffect(() => { if (!still) player.play(); }, [player, still]);
    return <VideoView player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={StyleSheet.absoluteFill} />;
}

export type FinishedAction = { readonly icon: MenuIcon; readonly text: string; readonly label: string; readonly main?: boolean; readonly disabled?: boolean; onPress(): void };

export function FinishedActions({ actions }: { readonly actions: readonly FinishedAction[] }) {
    return <View style={styles.row}>{actions.map(action => <Button key={action.label} label={action.label} variant="tertiary" size="md" disabled={action.disabled}
        onPress={action.onPress} containerStyle={styles.cell} style={styles.action}>
        <View style={[styles.icon, action.main && styles.mainIcon]}><Icon name={action.icon} size={24} tint={action.main ? colors.accentInk : colors.text} /></View>
        <Text variant="footnote" style={styles.text}>{action.text}</Text>
    </Button>)}</View>;
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
    cell: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 88, maxWidth: 160 },
    action: { flexDirection: 'column', gap: 8, paddingHorizontal: 4, paddingVertical: 8 },
    icon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.surface },
    mainIcon: { backgroundColor: colors.accent },
    text: { color: colors.text, textAlign: 'center' },
});
