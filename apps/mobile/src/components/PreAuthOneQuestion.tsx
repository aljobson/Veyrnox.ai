import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { captureEvent } from '../lib/analytics/events';
import type { OneQuestionGoal } from '../lib/firstProfile';
import { browsePreAuthOnboarding, completePreAuthOnboarding, readPreAuthOnboarding, savePreAuthAnswers, skipPreAuthOnboarding, type PreAuthAnswers } from '../lib/preAuthOnboarding';
import { markWelcomeSeen } from '../lib/markWelcomeSeen';
import { OnboardingOffer } from './OnboardingOffer';
import { FirstRunQuestion } from './FirstRunQuestion';
import { FirstRunFollowUp } from './FirstRunFollowUp';


type Stage = 'goal' | 'destination' | 'role';
const TOTAL = 3;
const EMPTY: PreAuthAnswers = { role: null, goal: null, destination: null };

export function PreAuthOneQuestion() {
    const router = useRouter();
    const navigation = useRef(router);
    useEffect(() => { navigation.current = router; }, [router]);
    const leaving = useRef(false);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [stage, setStage] = useState<Stage>('goal');
    const [answers, setAnswers] = useState<PreAuthAnswers>(EMPTY);
    useEffect(() => {
        let alive = true;
        void readPreAuthOnboarding().then(saved => {
            if (!alive) return;
            if (saved.completed) {
                if (saved.resume === 'preview') navigation.current.replace('/preview');
                else if (saved.pending && saved.role) navigation.current.replace({ pathname: '/sign-in', params: { from: 'onboarding' } });
                else navigation.current.replace('/sign-in');
                return;
            }
            const restored = { role: saved.role, goal: saved.goal, destination: saved.destination };
            // Back reopens the goal picker even when an earlier goal is saved.
            setAnswers(restored);
            if (restored.goal && !saved.reopened) {
                if (restored.role) void finish(restored);
                else setStage(restored.destination ? 'role' : 'destination');
            }
            captureEvent('onboarding_started', { cohort: 'new' });
            setLoading(false);
        });
        return () => { alive = false; };
    }, []);

    const [offer, setOffer] = useState<PreAuthAnswers | null>(null);
    function finish(done: PreAuthAnswers) {
        if (done.goal === 'skipped') return proceed(done);
        setOffer(done);
    }

    async function proceed(done: PreAuthAnswers, review = false) {
        setOffer(null);
        if (leaving.current) return;
        leaving.current = true; setBusy(true);
        const goal = done.goal;
        const needsAccount = review || goal === 'edit' || goal === 'publish';
        await completePreAuthOnboarding(done, needsAccount ? 'sign-in' : 'preview');
        if (!needsAccount) captureEvent('guest_browse_started', { source: 'result' });
        if (!review && (goal === 'image' || goal === 'video' || goal === 'audio')) navigation.current.replace({ pathname: '/try-create', params: { kind: goal === 'audio' ? 'song' : goal } });
        else if (needsAccount) navigation.current.replace({ pathname: '/sign-in', params: { from: 'onboarding' } });
        else {
            await markWelcomeSeen();
            navigation.current.replace('/preview');
        }
        leaving.current = false; setBusy(false);
    }

    async function answer(key: Stage, value: OneQuestionGoal | string) {
        if (leaving.current || busy) return;
        setBusy(true);
        captureEvent('onboarding_answered', { question: key, answer: value });
        const next = { ...answers, [key]: value } as PreAuthAnswers;
        setAnswers(next);
        await savePreAuthAnswers({ [key]: value });
        setBusy(false);
        if (key === 'goal') {
            if (value === 'skipped') await finish(next);
            else setStage('destination');
            return;
        }
        if (key === 'destination') {
            setStage('role');
            return;
        }
        await finish(next);
    }

    async function existing() {
        if (leaving.current) return;
        leaving.current = true; setBusy(true);
        await Promise.all([skipPreAuthOnboarding(), markWelcomeSeen()]);
        navigation.current.push({ pathname: '/sign-in', params: { from: 'existing' } });
        leaving.current = false; setBusy(false);
    }

    async function browse() {
        if (leaving.current) return;
        leaving.current = true; setBusy(true);
        await Promise.all([browsePreAuthOnboarding(), markWelcomeSeen()]);
        navigation.current.replace('/preview');
        leaving.current = false; setBusy(false);
    }

    if (offer) return <OnboardingOffer close={() => void proceed(offer)} signIn={() => void proceed(offer, true)} />;
    if (stage === 'destination') return <FirstRunFollowUp question="destination" step={2} total={TOTAL} busy={busy} onAnswer={value => { void answer('destination', value); }} onBack={() => setStage('goal')} />;
    if (stage === 'role') return <FirstRunFollowUp question="role" step={3} total={TOTAL} busy={busy} onAnswer={value => { void answer('role', value); }} onBack={() => setStage('destination')} />;
    return <FirstRunQuestion loading={loading} busy={busy} progress={{ step: 1, total: TOTAL }} onAnswer={goal => { void answer('goal', goal); }} onBrowse={() => { void browse(); }} onExisting={() => { void existing(); }} />;
}
