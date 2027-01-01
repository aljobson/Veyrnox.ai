import { useRouter } from 'expo-router';
import { saveAccountLanguage, saveLanguageSync } from '../lib/languageStore';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View, type ScrollViewInstance, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Chip, Text, themedStyles, useThemedStyles } from './ui';
import { BrandHeader } from './BrandHeader';
import { Reveal } from './Reveal';
import { useAuth } from '../auth/AuthProvider';
import { ANSWER_HOLD_MS } from '../lib/answerHold';
import { ACTIVE_LOCALES, getLocale, t, type LocaleCode } from '../lib/i18n';
import { directionReconciler, reconcileLanguageDirection } from '../lib/languageDirection';
import { activeLanguages, changeLanguage } from '../lib/languageTransition';
import { ds } from '../theme';

// `brand` is the first-launch version: a compact brand header and rows that ease in once `reveal` turns true (the splash page
// is dissolving over it). The account language screen uses neither.
// With `onComplete` (first launch) a tapped language applies by itself, and Continue accepts the one already chosen. On the
// account screen a pick waits for Continue, because applying it restarts an app that is in use.
export function LanguageChoice({ returnPath, active = ACTIVE_LOCALES, onComplete, brand = false, reveal = true }: { returnPath: string; active?: readonly LocaleCode[]; onComplete?(): void; brand?: boolean; reveal?: boolean }) {
    const router = useRouter();
    const { status, api, canReloadSession } = useAuth();
    const [picked, setPicked] = useState<string>(getLocale());
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const running = useRef(false);
    const hop = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (hop.current) clearTimeout(hop.current); }, []);
    const insets = useSafeAreaInsets();
    const s = useThemedStyles(sheets);
    const scroll = useRef<ScrollViewInstance>(null);
    const [size, setSize] = useState({ view: 0, content: 0, offset: 0 });
    const rows = useRef(new Map<string, { y: number; height: number }>());
    const optionsY = useRef<number | null>(null);
    const initialReveal = useRef(true);
    // Rows below the fold: a fade over the list's bottom edge says it scrolls. It goes once the last row is in view.
    const more = size.content - size.view > 1 && size.offset + size.view < size.content - 1;
    const overflows = size.content - size.view > 1;
    useEffect(() => { if (overflows) scroll.current?.flashScrollIndicators(); }, [overflows]);
    const revealRow = useCallback((code: string, animated: boolean) => {
        const row = rows.current.get(code);
        if (!row || optionsY.current === null || size.view <= 0) return false;
        const y = optionsY.current + row.y;
        const top = size.offset + ds.space.sm;
        const bottom = size.offset + size.view - LANGUAGE_FADE_CLEARANCE;
        if (y < top) scroll.current?.scrollTo({ y: Math.max(0, y - ds.space.sm), animated });
        else if (y + row.height > bottom) scroll.current?.scrollTo({ y: Math.max(0, y + row.height - size.view + LANGUAGE_FADE_CLEARANCE), animated });
        return true;
    }, [size.offset, size.view]);
    const revealInitial = useCallback(() => {
        if (initialReveal.current && revealRow(picked, false)) initialReveal.current = false;
    }, [picked, revealRow]);
    const onLayout = (e: LayoutChangeEvent) => { const view = e.nativeEvent.layout.height; setSize(v => ({ ...v, view })); };
    const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => { const offset = e.nativeEvent.contentOffset.y; setSize(v => ({ ...v, offset })); };
    useEffect(() => { revealInitial(); }, [revealInitial, size.content]);
    function choose(code: string) {
        if (running.current || hop.current) return;
        setPicked(code);
        revealRow(code, true);
        if (onComplete) hop.current = setTimeout(() => void apply(code), ANSWER_HOLD_MS);
    }
    async function apply(code: string) {
        if (running.current) return;
        if (hop.current) clearTimeout(hop.current);
        hop.current = null;
        running.current = true;
        setBusy(true);
        setFailed(false);
        const unchanged = code === getLocale();
        // First launch already uses the device locale and therefore cannot need a
        // direction reload. Persist the explicit choice and reveal sign-in without
        // waiting for the startup reconciler, which may still be finishing its own
        // Secure Store read on a cold native launch.
        if (unchanged && onComplete) {
            const ok = saveLanguageSync(code, true);
            if (ok) onComplete();
            else setFailed(true);
            setBusy(false);
            running.current = false;
            return;
        }
        const ready = await directionReconciler.beforeChoice();
        const ok = ready && (unchanged
            ? await reconcileLanguageDirection(returnPath, { signedIn: status === 'signedIn', canReloadSession })
            : await changeLanguage(code, returnPath, { signedIn: status === 'signedIn', canReloadSession }, {
                active, onChosen: chosen => status === 'signedIn' ? saveAccountLanguage(api, chosen) : Promise.resolve(),
            }));
        // The app is restarting in the new language: stay busy, so a tap before it goes cannot start another change.
        if (ok && !unchanged) return;
        if (ok) {
            // A reload leaves nothing behind this screen: go to the return path instead of a back that does nothing.
            if (router.canGoBack()) router.back();
            else router.replace(returnPath as never);
        }
        if (!ok) setFailed(true);
        setBusy(false);
        running.current = false;
    }
    return <View style={[s.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={s.list}>
            <ScrollView ref={scroll} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" persistentScrollbar scrollEventThrottle={16} onLayout={onLayout} onScroll={onScroll} onContentSizeChange={(_w, content) => setSize(v => ({ ...v, content }))}>
                {brand ? <BrandHeader /> : null}
                <Text variant="title1" accessibilityRole="header">{t('vibe.language.title')}</Text>
                <Text tone="secondary">{t('vibe.language.hint')}</Text>
                <View style={s.options} accessibilityRole={onComplete ? undefined : 'radiogroup'} accessibilityLabel={onComplete ? undefined : t('vibe.language.title')} onLayout={event => {
                    optionsY.current = event.nativeEvent.layout.y;
                    revealInitial();
                }}>
                    {activeLanguages(active).map((l, i) => {
                        const on = picked === l.code;
                        // The flag is decoration: the chip's own label (the plain native name) is what VoiceOver reads. A row (not a start-aligned
                        // column) puts the flag at the reading start in RTL too, and the name wraps beside it at large text sizes.
                        const chip = <Chip label={l.name} accessibilityLanguage={l.tag} accessibilityRole={onComplete ? 'button' : 'radio'} accessibilityState={onComplete ? undefined : { checked: on }} selected={on} disabled={busy} fullWidth onPress={() => choose(l.code)}>
                                <Text variant="caption" testID={`language-flag-${l.code}`} accessible={false} accessibilityElementsHidden importantForAccessibility="no">{l.flag}</Text>
                                <Text variant="caption" style={s.name} tone={on ? 'primary' : 'secondary'}>{l.name}</Text>
                            </Chip>;
                        const row = brand ? <Reveal index={i} active={reveal}>{chip}</Reveal> : chip;
                        return <View key={l.code} testID={`language-row-${l.code}`} onLayout={event => {
                            const { y, height } = event.nativeEvent.layout;
                            rows.current.set(l.code, { y, height });
                            revealInitial();
                        }}>{row}</View>;
                    })}
                </View>
                {failed ? <Text tone="danger" accessibilityRole="alert">{t('language.failed')}</Text> : null}
            </ScrollView>
            {more ? <View testID="language-more" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.fade}>
                {FADE_STEPS.map(opacity => <View key={opacity} style={[s.fadeStep, { opacity }]} />)}
                <View testID="language-more-cue" style={s.cue}><Text variant="title3" tone="secondary" accessible={false}>⌄</Text></View>
            </View> : null}
        </View>
        <View style={s.footer}><Button label={t('vibe.language.continue')} disabled={busy || status === 'loading'} onPress={() => void apply(picked)} /></View>
    </View>;
}
// Stepped bands of the screen colour, light to solid, stand in for a gradient (no gradient library in the app).
const FADE_STEPS = [0.2, 0.45, 0.7, 0.9] as const;
const LANGUAGE_FADE_CLEARANCE = 80;
const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    list: { flex: 1 },
    body: { flexGrow: 1, justifyContent: 'center', padding: ds.space.gutter, paddingBottom: ds.space.gutter + LANGUAGE_FADE_CLEARANCE, gap: ds.space.md },
    options: { gap: ds.space.md },
    name: { flexShrink: 1, textAlign: 'center' },
    fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    fadeStep: { height: ds.space.md, backgroundColor: p.bg },
    cue: { alignItems: 'center', backgroundColor: p.bg },
    footer: { padding: ds.space.gutter },
}));
