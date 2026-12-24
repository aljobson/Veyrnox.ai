import { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { InlineMedia } from '../InlineMedia';
import { TemplateVideoLayer } from './TemplatePreviewControls';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';

// The template page's preview: starts on its own, muted and looping, over the poster. A video that cannot load falls
// back to the tap-to-play player, so the page never shows an empty box. It stops when the screen loses focus or the app goes to the background.
export function TemplateAutoPreview({ url, posterUrl, title, aspectRatio }: { readonly url: string; readonly posterUrl: string | null; readonly title: string; readonly aspectRatio: number }) {
    const [failed, setFailed] = useState(false);
    const [focused, setFocused] = useState(true);
    const [appActive, setAppActive] = useState(AppState.currentState !== 'background');
    useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
    useEffect(() => { const sub = AppState.addEventListener('change', state => setAppActive(state === 'active')); return () => sub.remove(); }, []);
    if (failed) return <InlineMedia url={url} label={t('job.playVideo')} />;
    return <View style={{ width: '100%', aspectRatio, overflow: 'hidden', borderRadius: 12 }}>
        {posterUrl ? <Image source={{ uri: posterUrl }} cachePolicy="memory-disk" contentFit="cover" style={{ width: '100%', height: '100%' }} accessibilityLabel={rawText(title)} /> : null}
        {focused && appActive ? <TemplateVideoLayer url={url} onFail={() => setFailed(true)} /> : null}
    </View>;
}
