import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { captureEvent } from '../lib/analytics/events';
import type { OneQuestionGoal, StoredDestination, StoredRole } from '../lib/firstProfile';
import { browsePreAuthOnboarding, completePreAuthOnboarding, readPreAuthOnboarding, savePreAuthAnswers, skipPreAuthOnboarding, type PreAuthAnswers } from '../lib/preAuthOnboarding';
import { markWelcomeSeen } from '../lib/markWelcomeSeen';
import { FirstRunQuestion } from './FirstRunQuestion';
import { FirstRunFollowUp } from './FirstRunFollowUp';

type Stage = 'goal' | 'role' | 'destination';
const TOTAL = 3;
const EMPTY: PreAuthAnswers = { role: null, goal: null, destination: null };

// Goal first (with the showcase clips), then who the person is and where they post. Each answer is saved as it is
// given, so closing the app mid-way resumes at the next open question.
export function firstOpenStage(answers: PreAuthAnswers): Stage | null {
    if (!answers.goal) return 'goal';
    if (!answers.role) return 'role';
    if (!answers.destination) return 'destination';
    return null;
}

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
            const next = firstOpenStage(restored);
            setAnswers(restored);
            if (next) setStage(next);
            else void finish(restored);
            captureEvent('onboarding_started', { cohort: 'new' });
            setLoading(false);
        });
        return () => { alive = false; };
    }, []);

    async function finish(done: PreAuthAnswers) {
        if (leaving.current) return;
        leaving.current = true; setBusy(true);
        const goal = done.goal;
        const needsAccount = goal === 'audio' || goal === 'edit';
        await completePreAuthOnboarding(done, needsAccount ? 'sign-in' : 'preview');
        if (!needsAccount) captureEvent('guest_browse_started', { source: 'result' });
        if (goal === 'image' || goal === 'video') navigation.current.replace({ pathname: '/try-create', params: { kind: goal } });
        else if (needsAccount) navigation.current.replace({ pathname: '/sign-in', params: { from: 'onboarding' } });
        else {
            await markWelcomeSeen();
            navigation.current.replace('/preview');
        }
        leaving.current = false; setBusy(false);
    }

    async function answer(key: Stage, value: OneQuestionGoal | StoredRole | StoredDestination) {
        if (leaving.current || busy) return;
        setBusy(true);
        captureEvent('onboarding_answered', { question: key, answer: value });
        const next = { ...answers, [key]: value } as PreAuthAnswers;
        setAnswers(next);
        await savePreAuthAnswers({ [key]: value });
        setBusy(false);
        // Move to the question after this one, so going Back and changing an answer walks forward again.
        if (key === 'goal') setStage('role');
        else if (key === 'role') setStage('destination');
        else await finish(next);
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

    if (stage === 'goal' || loading) {
        return <FirstRunQuestion loading={loading} busy={busy} progress={{ step: 1, total: TOTAL }} onAnswer={goal => { void answer('goal', goal); }} onBrowse={() => { void browse(); }} onExisting={() => { void existing(); }} />;
    }
    return <FirstRunFollowUp question={stage} step={stage === 'role' ? 2 : 3} total={TOTAL} busy={busy}
        onAnswer={value => { void answer(stage, value as StoredRole | StoredDestination); }}
        onBack={() => setStage(stage === 'destination' ? 'role' : 'goal')} />;
}
