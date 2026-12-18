import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { captureEvent } from '../lib/analytics/events';
import type { OneQuestionGoal } from '../lib/firstProfile';
import { browsePreAuthOnboarding, completePreAuthOnboarding, readPreAuthOnboarding, savePreAuthAnswers, skipPreAuthOnboarding, type PreAuthAnswers } from '../lib/preAuthOnboarding';
import { markWelcomeSeen } from '../lib/markWelcomeSeen';
import { FirstRunQuestion } from './FirstRunQuestion';


type Stage = 'goal';
const TOTAL = 3;
const EMPTY: PreAuthAnswers = { role: null, goal: null, destination: null };

// Old answers survive the transition to the shorter flow.
export function firstOpenStage(answers: PreAuthAnswers): Stage | null {
    if (!answers.goal) return 'goal';
    return null;
}

export function PreAuthOneQuestion() {
    const router = useRouter();
    const navigation = useRef(router);
    useEffect(() => { navigation.current = router; }, [router]);
    const leaving = useRef(false);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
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
            const next = firstOpenStage(restored);
            setAnswers(restored);
            if (!next) void finish(restored);
            captureEvent('onboarding_started', { cohort: 'new' });
            setLoading(false);
        });
        return () => { alive = false; };
    }, []);

    async function finish(done: PreAuthAnswers) {
        if (leaving.current) return;
        leaving.current = true; setBusy(true);
        const goal = done.goal;
        const needsAccount = goal === 'edit' || goal === 'publish';
        await completePreAuthOnboarding(done, needsAccount ? 'sign-in' : 'preview');
        if (!needsAccount) captureEvent('guest_browse_started', { source: 'result' });
        if (goal === 'image' || goal === 'video' || goal === 'audio') navigation.current.replace({ pathname: '/try-create', params: { kind: goal === 'audio' ? 'song' : goal } });
        else if (needsAccount) navigation.current.replace({ pathname: '/sign-in', params: { from: 'onboarding' } });
        else {
            await markWelcomeSeen();
            navigation.current.replace('/preview');
        }
        leaving.current = false; setBusy(false);
    }

    async function answer(key: Stage, value: OneQuestionGoal) {
        if (leaving.current || busy) return;
        setBusy(true);
        captureEvent('onboarding_answered', { question: key, answer: value });
        const next = { ...answers, [key]: value } as PreAuthAnswers;
        setAnswers(next);
        await savePreAuthAnswers({ [key]: value });
        setBusy(false);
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

    return <FirstRunQuestion loading={loading} busy={busy} progress={{ step: 1, total: TOTAL }} onAnswer={goal => { void answer('goal', goal); }} onBrowse={() => { void browse(); }} onExisting={() => { void existing(); }} />;
}
