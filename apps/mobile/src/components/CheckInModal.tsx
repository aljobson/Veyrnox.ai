import { rawText } from '../lib/i18n/translate';
import { isCheckinStatus } from '../lib/responseShapes';
import { Text as StatusText } from './ui/Text';
import { Icon } from './ui/Icon';
import { useFirstRunPending } from '../lib/firstRunPending';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'expo-router';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { useBilling } from '../billing/BillingProvider';
import { appStorage, getCacheUser, subscribeCacheUser } from '../lib/appCache';
import { celebrateMoment } from '../lib/veyMotion';
import { claimCheckin, checkinErrorKey, isCheckinRefusal, type CheckinStatus } from '../lib/checkin';
import { announceCheckin, onCheckinOpenRequest } from '../lib/checkinEntry';
import { checkinStatusReader } from '../lib/checkinStatus';
import { type ApiClient } from '../lib/api';
import { touchTarget } from '../lib/a11y';
import { plural, t } from '../lib/i18n';
import { checkinRouteEligible, holdCheckinDialog } from '../lib/checkinVisibility';
import { useOptionalPromptsHeld } from '../lib/optionalPrompts';
import { colors } from '../theme';
import { modalSafePadding } from '../lib/modalLayout';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import { useReducedMotionResolved } from './ui/useReducedMotion';
import { modalAnimationType } from './ui/modalMotion';

const today = () => new Date().toISOString().slice(0, 10);
const dismissed = new Map<string, string>();
export function CheckInModal() {
    const firstRunPending = useFirstRunPending();
    const { api, status: authStatus } = useAuth();
    const [owner, setOwner] = useState(getCacheUser());
    useEffect(() => subscribeCacheUser(() => setOwner(getCacheUser())), []);
    if (firstRunPending || !owner || authStatus !== 'signedIn') return null;
    return <CheckInForUser key={owner} owner={owner} api={api} />;
}

function CheckInForUser({ owner, api }: { owner: string; api: ApiClient }) {
    const reducedMotion = useReducedMotionResolved();
    const insets = useOptionalSafeAreaInsets();
    const reader = useMemo(() => checkinStatusReader(api, owner), [api, owner]);
    const [status, setStatus] = useState<CheckinStatus | null>(null);
    // `due`: today's invitation is owed. It appears only on the screens made for it (Explore, Credits), so a file
    // browser is never interrupted; it waits for the person to arrive there. `asked`: the person opened it by hand.
    const [due, setDue] = useState(false);
    const [asked, setAsked] = useState(false);
    const onRoute = checkinRouteEligible(usePathname());
    // Before a new account's first result only the invitation waits (ADR-0380). Opening it by hand and claiming never do.
    const held = useOptionalPromptsHeld();
    // The server itself has the plan, so its answer about the check-in can have changed.
    const { generationConfirmed, publishConfirmed } = useBilling();
    const member = generationConfirmed || publishConfirmed;
    const wasMember = useRef(member);
    const open = asked || (due && onRoute && !held);
    const setOpen = (value: boolean) => { setDue(value); setAsked(value); };
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let live = true;
        if (member && !wasMember.current) reader.renew();
        wasMember.current = member;
        async function load() {
            try {
                const next = await reader.read();
                const saved = await appStorage.get(`checkin.${owner}`).catch(() => null);
                if (!live || owner !== getCacheUser()) return;
                setStatus(next); announceCheckin(owner, next); setError(null);
                setDue(!!next && !next.claimed_today && saved !== today() && dismissed.get(owner) !== today());
            } catch { /* A display-storage failure does not trigger another API read. */ }
        }
        void load();
        const poll = () => { if (reader.due()) void load(); };
        const sub = AppState.addEventListener('change', state => { if (state === 'active') poll(); });
        const timer = setInterval(poll, 60_000);
        return () => { live = false; sub.remove(); clearInterval(timer); };
    }, [reader, owner, member]);
    useEffect(() => onCheckinOpenRequest(() => {
        if (owner !== getCacheUser()) return;
        const next = reader.peek();
        if (next) { setStatus(next); setAsked(true); }
    }), [reader, owner]);
    function remember() {
        if (!owner) return;
        dismissed.set(owner, today());
        void appStorage.set(`checkin.${owner}`, today()).catch(() => {});
    }
    function close() { remember(); setOpen(false); }
    async function claim() {
        if (busy) return;
        setBusy(true); setError(null);
        try {
            const result = await claimCheckin(api);
            if (owner !== getCacheUser()) return;
            if (!result) { reader.stop(); announceCheckin(owner, null); setOpen(false); setStatus(null); return; }
            remember(); setOpen(false); celebrateMoment(t('checkin.claimed'));
            if (status) {
                const next = { ...status, claimed_today: true, streak: result.streak };
                reader.update(next); setStatus(next); announceCheckin(owner, next);
            }
        } catch (err) {
            if (owner !== getCacheUser()) return;
            if (isCheckinRefusal(err)) {
                reader.stop(); announceCheckin(owner, null); setOpen(false); setStatus(null);
            } else setError(checkinErrorKey(err));
        }
        finally { setBusy(false); }
    }
    useLayoutEffect(() => {
        if (open && isCheckinStatus(status)) return holdCheckinDialog();
    }, [open, status]);
    if (!isCheckinStatus(status)) return null;
    const day = status.claimed_today ? Math.min(status.streak, 6) : status.next_day;
    return <Modal visible={open} transparent animationType={modalAnimationType(reducedMotion, 'fade')} onRequestClose={close} accessibilityViewIsModal>
        <View style={[styles.backdrop, modalSafePadding(insets, 24)]} onAccessibilityEscape={close}><ScrollView style={styles.scroll} contentContainerStyle={styles.card}>
            <Text accessibilityRole="header" style={styles.title}>{t('checkin.title')}</Text>
            <Text style={styles.body}>{t('checkin.copy')}</Text>
            <View style={styles.grid}>
                {status.rewards.map((credits, i) => <View key={i} accessibilityState={{ selected: day === i + 1 }}
                    style={[styles.tile, day === i + 1 && styles.current, i + 1 < day && styles.past]}>
                    <Text style={styles.body}>{i === 5 ? t('checkin.lastDay') : t('checkin.day', { day: i + 1 })}</Text>
                    <Text style={styles.amount}>{plural('checkin.credits', credits, { credits })}</Text>
                    <View style={styles.tick} accessible={status.claimed_today && day === i + 1}
                        accessibilityLabel={rawText(status.claimed_today && day === i + 1 ? t('checkin.claimed') : undefined)}>
                        {status.claimed_today && day === i + 1 ? <Icon name="check" size={20} tint={colors.accent} /> : null}
                    </View>
                </View>)}
            </View>
            <StatusText variant="inherit" accessibilityLiveRegion="polite" style={styles.message}>{error ? t(error) : status.claimed_today ? t('checkin.claimed') : ''}</StatusText>
            {status.claimed_today ? null : <Pressable accessibilityRole="button" accessibilityLabel={t('checkin.claim')} accessibilityState={{ disabled: busy }} disabled={busy} onPress={claim} style={styles.primary}>
                <Text style={styles.primaryText}>{t(busy ? 'checkin.claiming' : 'checkin.claim')}</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel={t('checkin.close')} onPress={close} style={styles.close}><Text style={styles.body}>{t('checkin.close')}</Text></Pressable>
        </ScrollView></View>
    </Modal>;
}
const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center' },
    scroll: { width: '100%', maxWidth: 720, flexGrow: 0 },
    card: { backgroundColor: colors.surface, borderRadius: 16, padding: 20, gap: 14, borderWidth: 1, borderColor: colors.border },
    title: { color: colors.text, fontSize: 20, fontWeight: '700' },
    body: { color: colors.body, fontSize: 14 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tile: { width: '30%', flexGrow: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 8, alignItems: 'center' },
    current: { borderColor: colors.accent }, past: { opacity: 0.5 },
    amount: { color: colors.text, fontWeight: '700', marginTop: 8 },
    tick: { minHeight: 22, justifyContent: 'center' },
    message: { color: colors.body, minHeight: 44 },
    primary: { ...touchTarget, backgroundColor: colors.accent, borderRadius: 12, alignItems: 'center' },
    primaryText: { color: colors.accentInk, fontWeight: '700' },
    close: { ...touchTarget, alignItems: 'center' },
});
