import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { discardCacheCopy } from '../../../lib/cacheFiles';
import { pickPhotos } from '../../../lib/chatPhotos';
import type { ChatImage } from '../../../lib/chatAttach';
import { t } from '../../../lib/i18n';
import { ds } from '../../../theme';
import { Button, Text, useThemedStyles } from '../../ui';
import { videoSheets } from './VideoParts';

/** The website's "Attach your visual": a picture to look at while writing. It never leaves the open form and is no part of any request, and the line under it says so. */
export function VideoVisual() {
    const s = useThemedStyles(videoSheets);
    const [visual, setVisual] = useState<ChatImage | null>(null), [failed, setFailed] = useState(false);
    const kept = useRef<string | null>(null), open = useRef(true), picking = useRef(false);
    useEffect(() => { open.current = true; return () => { open.current = false; discardCacheCopy(kept.current); kept.current = null; }; }, []);
    const keep = (next: ChatImage | null) => { if (kept.current !== next?.uri) discardCacheCopy(kept.current); kept.current = next?.uri ?? null; setVisual(next); };
    const choose = async () => {
        if (picking.current) return;
        picking.current = true; setFailed(false);
        try {
            const { images: [next], problem } = await pickPhotos(1);
            // Closed, or another account opened the page, while the picker was up: the copy belongs to nobody.
            if (!open.current) { discardCacheCopy(next?.uri); return; }
            if (next) keep(next); else if (problem) setFailed(true);
        } catch { if (open.current) setFailed(true); }
        finally { picking.current = false; }
    };
    return <View testID="video-visual" style={s.tight}>
        {visual ? <View style={[s.row, { flexWrap: 'wrap', alignItems: 'center' }]}>
            <Image source={{ uri: visual.preview }} contentFit="cover" accessible accessibilityRole="image" accessibilityLabel={t('musicVideo.visual.yours')} style={{ width: 64, height: 64, borderRadius: ds.radius.md }} />
            <Button variant="secondary" size="lg" icon="paperclip" label={t('musicVideo.visual.replace')} onPress={() => void choose()} />
            <Button variant="tertiary" size="lg" label={t('musicVideo.visual.remove')} onPress={() => keep(null)} />
        </View> : <View style={s.row}><Button variant="secondary" size="lg" icon="paperclip" label={t('musicVideo.visual.attach')} onPress={() => void choose()} /></View>}
        {failed ? <Text variant="footnote" tone="danger" accessibilityRole="alert">{t('chat.attach.photoFailed')}</Text> : null}
        <Text variant="caption" tone="secondary">{t('musicVideo.visual.hint')}</Text>
    </View>;
}
