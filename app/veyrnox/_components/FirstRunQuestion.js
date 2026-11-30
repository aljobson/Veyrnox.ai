'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider';
import { ONE_QUESTION_GOALS, goalOnlyOnboarding, needsOneQuestion } from '../_lib/firstProfile';
import { dismissFirstRun, isFirstRunDismissed, saveDeviceAnswers, saveDeviceOnboarding, scheduleOnboardingReplay, setFirstRunHandoff } from '../_lib/firstProfileSync';
import { useFirstProfile } from '../_lib/useFirstProfile';
import { getStoredUserId } from '../../lib/authClient';
import { captureProductEvent } from '../../lib/analyticsClient';
import { deviceStorage, firstRunHandoverResolutionAfter, readFirstRunHandover } from '../../../lib/firstRunHandover';

function createHandoverGuard() {
  const suppressed = new Set();
  return (owner) => {
    if (owner && (readFirstRunHandover(deviceStorage(), owner)
      || firstRunHandoverResolutionAfter(deviceStorage(), owner, Date.now() - 24 * 60 * 60 * 1000))) suppressed.add(owner);
    return suppressed.has(owner);
  };
}
const subscribeHandover = (listener) => {
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
};

export function FirstRunQuestion() {
  const { t } = useI18n();
  const router = useRouter();
  const profile = useFirstProfile();
  const [closedFor, setClosedFor] = useState(null);
  const [handoverGuard] = useState(createHandoverGuard);
  const answered = useRef(new Set());
  const heading = useRef(null);
  const owner = profile.userId;
  const suppressed = useSyncExternalStore(subscribeHandover, () => handoverGuard(owner), () => false);
  const dismissed = closedFor === owner || isFirstRunDismissed(owner) || suppressed;
  const open = profile.signedIn && profile.ready && !profile.unresolved && !profile.uiComplete && !dismissed && needsOneQuestion(profile);
  useEffect(() => {
    if (!open) return;
    heading.current?.focus();
    captureProductEvent('onboarding_step', { step: 'questions', action: 'view' });
  }, [open, owner]);

  function answer(goal) {
    if (getStoredUserId() !== owner || answered.current.has(owner)) return;
    // A handover can arrive after the dialog rendered, before its button is pressed.
    if (handoverGuard(owner)) { setClosedFor(owner); return; }
    answered.current.add(owner);
    saveDeviceAnswers({ goal }, undefined, { goalOnly: true });
    const pending = goalOnlyOnboarding(goal, profile);
    saveDeviceOnboarding(owner, pending);
    void scheduleOnboardingReplay(owner, pending);
    setClosedFor(owner);
    captureProductEvent('onboarding_step', { step: 'questions', action: goal === 'skipped' ? 'skip' : 'next' });
    if (getStoredUserId() !== owner) return;
    if (goal === 'audio') router.push('/app/music/create');
    else if (goal === 'image' || goal === 'video') { setFirstRunHandoff(goal); router.push('/app/create'); }
  }

  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={t('app.create.firstRun.label')} data-testid="first-run-flow"
      onKeyDown={(event) => { if (event.key === 'Escape') { dismissFirstRun(owner); setClosedFor(owner); } }}
      className="vx-overlay vx-overlay-sheet fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div className="w-full max-w-[460px] rounded-[20px] border border-vx-border bg-vx-panel p-6 shadow-2xl">
        <h2 ref={heading} tabIndex={-1} data-testid="first-run-title" className="vx-display text-balance text-[28px] outline-none">{t('app.create.firstRun.makeTitle')}</h2>
        <p className="mt-2 text-sm text-vx-fg-muted">{t('app.create.firstRun.personalise')}</p>
        <div className="mt-5 grid gap-2" role="group" aria-label={t('app.create.firstRun.makeTitle')}>
          {ONE_QUESTION_GOALS.map((goal) => (
            <button key={goal} type="button" data-testid={`first-run-goal-${goal}`} onClick={() => answer(goal)}
              className="min-h-12 rounded-xl border border-vx-border px-4 py-3 text-start text-sm font-bold text-vx-fg-body vx-press hover:border-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent">
              {t(`app.create.firstGoal.${goal}`)}
            </button>
          ))}
        </div>
        <button type="button" data-testid="first-run-skip" onClick={() => answer('skipped')}
          className="mt-5 min-h-11 px-3 text-sm font-bold text-vx-fg-muted hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent">{t('app.create.firstGoal.skip')}</button>
      </div>
    </div>
  );
}
