import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import { t } from '../../lib/i18n';
import { modalSafePadding } from '../../lib/modalLayout';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { framesIn, type Timeline } from '../../lib/nativeEditorModel';
import { studioColors } from '../../theme';
import { Button, Chip, Text } from '../ui';
import { createFrameStore } from './editorFrameStore';
import { PlaybackPreview } from './EditorPlayback';

type Props = {
    api: ApiClient; uris: Record<string, string>; both: Timeline; shorter: Timeline;
    first: string; second: string; onClose(): void; onApply(shorter: boolean): void;
};

export function OpeningComparison({ api, uris, both, shorter, first, second, onClose, onApply }: Props) {
    const [store] = useState(createFrameStore);
    const [short, setShort] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [failed, setFailed] = useState(false);
    const insets = useOptionalSafeAreaInsets();
    const timeline = short ? shorter : both;
    const disabled = useRef(false);
    const select = useCallback((next: boolean) => {
        setPlaying(false);
        store.set(0);
        setShort(next);
    }, [store]);
    const fail = useCallback(() => {
        disabled.current = true;
        setFailed(true);
        select(false);
    }, [select]);
    useEffect(() => {
        if (!playing) return;
        const timer = setInterval(() => {
            const next = store.get() + 1;
            if (next >= framesIn(timeline)) { setPlaying(false); store.set(0); }
            else store.set(next);
        }, 1000 / timeline.fps);
        return () => clearInterval(timer);
    }, [timeline, playing, store]);
    return <Modal visible onRequestClose={onClose}>
        <ScrollView style={{ backgroundColor: studioColors.background }} contentContainerStyle={{ ...modalSafePadding(insets), gap: 12 }}>
            <Button variant="tertiary" label={t('bestCut.close')} onPress={onClose} />
            <Text variant="title3">{t('bestCut.openings')}</Text>
            <Text>{t('bestCut.listen')}</Text>
            <Chip selected={!short} label={t('bestCut.both')} onPress={() => select(false)} />
            <Chip selected={short} disabled={failed} label={t('bestCut.second')} onPress={() => select(true)} />
            {short && <Text variant="bodyStrong">{t('bestCut.skipped')}</Text>}
            <Text>{first}</Text><Text>{second}</Text>
            <View style={{ height: 190 }}>
                <PlaybackPreview key={String(short)} frameStore={store} timeline={timeline} api={api} playing={playing}
                    onPreviewError={fail} localMediaUris={uris} />
            </View>
            {failed && <Text>{t('editor.previewunavailable')}</Text>}
            <Button variant="secondary" label={playing ? t('editor.pause') : t('editor.play')} onPress={() => setPlaying(!playing)} />
            <Button label={short ? t('bestCut.applySecond') : t('bestCut.applyBoth')} onPress={() => {
                if (short && disabled.current) return;
                setPlaying(false);
                onApply(short);
            }} />
        </ScrollView>
    </Modal>;
}
