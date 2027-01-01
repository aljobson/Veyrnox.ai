import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { captureEvent } from '../lib/analytics/events';
import { browsePreAuthOnboarding, completePreAuthOnboarding, readPreAuthOnboarding, skipPreAuthOnboarding } from '../lib/preAuthOnboarding';
import { markWelcomeSeen } from '../lib/markWelcomeSeen';
import { readIntro, storeIntro, type IntroDraft } from '../lib/introDraft';
import { t } from '../lib/i18n';
import { OnboardingOffer } from './OnboardingOffer';
import { FirstRunQuestion } from './FirstRunQuestion';

export function PreAuthOneQuestion() {
    const router = useRouter();
    const navigation = useRef(router);
    useEffect(() => { navigation.current = router; }, [router]);
    const leaving = useRef(false);
    const alive = useRef(true);
    // Every save holds all the answers, so only the newest one's failure is worth reporting.
    const newestSave = useRef(0);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [draft, setDraft] = useState<IntroDraft | null>(null);
    const [error, setError] = useState<string>();
    useEffect(() => {
        let current = true;
        alive.current = true;
        void Promise.all([readPreAuthOnboarding(), readIntro('guest').catch(() => null)]).then(([saved, local]) => {
            if (!current) return;
            if (saved.completed) {
                if (saved.resume === 'preview') navigation.current.replace('/preview');
                else if (saved.pending && saved.role) navigation.current.replace({ pathname: '/sign-in', params: { from: 'onboarding' } });
                else navigation.current.replace('/sign-in');
                return;
            }
            setDraft(local?.exited ? null : local);
            captureEvent('onboarding_started', { cohort: 'new' });
            setLoading(false);
        });
        return () => { current = false; alive.current = false; };
    }, []);

    function change(next: IntroDraft) {
        if (leaving.current) return;
        setError(undefined);
        setDraft(next);
        const save = ++newestSave.current;
        void storeIntro('guest', next).catch(() => { if (alive.current && save === newestSave.current) setError(t('onboarding.intro.error')); });
    }
    async function transition(action: 'offer' | 'close' | 'review' | 'skip' | 'browse' | 'existing', answers?: IntroDraft) {
        if (leaving.current) return;
        leaving.current = true;
        newestSave.current += 1;
        setBusy(true);
        setError(undefined);
        try {
            if (action === 'offer' && answers) {
                const next = { ...answers, offer: true };
                await storeIntro('guest', next);
                if (!alive.current) return;
                captureEvent('onboarding_answered', { question: 'goal', answer: answers.goal });
                setDraft(next);
            } else if ((action === 'close' || action === 'review') && draft) {
                const { goal, role, destination, choice } = draft;
                const account = action === 'review' || goal === 'edit' || goal === 'publish';
                await completePreAuthOnboarding({ goal, role: role ?? null, destination: destination ?? null }, account ? 'sign-in' : 'preview',
                    action === 'review' ? undefined : choice === 'edit-music' ? '/beats' : choice === 'edit-video' ? '/editor' : choice === 'publish' ? '/publish' : undefined);
                // The completed handover is authoritative even if cleanup is interrupted.
                await storeIntro('guest', goal === 'video' && !account ? { ...draft, offer: false, exited: true } : null).catch(() => undefined);
                if (!alive.current) return;
                if (account) navigation.current.replace({ pathname: '/sign-in', params: { from: 'onboarding' } });
                else {
                    captureEvent('guest_browse_started', { source: 'result' });
                    navigation.current.replace({ pathname: '/try-create', params: { kind: goal === 'audio' ? 'song' : goal } });
                }
                return;
            } else {
                await storeIntro('guest', null);
                if (action === 'skip') await completePreAuthOnboarding({ goal: 'skipped', role: null, destination: null }, 'preview');
                else if (action === 'browse') await browsePreAuthOnboarding();
                else await skipPreAuthOnboarding();
                await markWelcomeSeen();
                if (!alive.current) return;
                if (action === 'existing') navigation.current.push({ pathname: '/sign-in', params: { from: 'existing' } });
                else { navigation.current.replace('/preview'); return; }
            }
        } catch {
            if (alive.current) setError(t('onboarding.intro.error'));
        }
        leaving.current = false;
        if (alive.current) setBusy(false);
    }
    if (draft?.offer) return <OnboardingOffer error={error} close={() => void transition('close')} signIn={() => void transition('review')} />;
    return <FirstRunQuestion loading={loading} busy={busy} draft={draft} error={error} onChange={change}
        onAnswer={(goal, _choice, answers) => void transition(goal === 'skipped' ? 'skip' : 'offer', answers)}
        onBrowse={() => void transition('browse')} onExisting={() => void transition('existing')} />;
}
