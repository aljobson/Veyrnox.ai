import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { InlineMedia } from '../InlineMedia';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { TemplatePlayButton, TemplateVideoLayer } from './TemplatePreviewControls';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { useScreenActive } from '../../lib/useScreenActive';

// The template page's preview: starts on its own, muted and looping, over the poster. With Reduce Motion on it is the
// poster until a tap plays it, each time the page is shown. A video that cannot load falls back to the tap-to-play player,
// so the page never shows an empty box. It stops when the screen loses focus or the app goes to the background.
export function TemplateAutoPreview({ url, posterUrl, title, aspectRatio }: { readonly url: string; readonly posterUrl: string | null; readonly title: string; readonly aspectRatio: number }) {
    const [failed, setFailed] = useState(false), [started, setStarted] = useState(false);
    const active = useScreenActive(), reduced = useReducedMotionResolved();
    useEffect(() => { if (!active) setStarted(false); }, [active]);
    const playing = active && (started || reduced === false);
    if (failed) return <InlineMedia url={url} label={t('job.playVideo')} />;
    return <View style={{ width: '100%', aspectRatio, overflow: 'hidden', borderRadius: 12 }}>
        {posterUrl ? <Image source={{ uri: posterUrl }} cachePolicy="memory-disk" contentFit="cover" style={{ width: '100%', height: '100%' }} accessibilityLabel={rawText(title)} /> : null}
        {playing ? <TemplateVideoLayer url={url} onFail={() => setFailed(true)} /> : null}
        {reduced ? <TemplatePlayButton title={title} playing={playing} onPress={() => setStarted(!playing)} /> : null}
    </View>;
}
