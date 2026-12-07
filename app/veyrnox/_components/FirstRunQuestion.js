'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider';
import { Icon } from './Icon';
import { PreviewToggle } from './PreviewToggle';
import { usePreviewsPaused } from '../_lib/previewMotion';
import { JOURNEY_STEPS, ONE_QUESTION_CHOICES, goalOnlyOnboarding, journeyStartFor, needsOneQuestion } from '../_lib/firstProfile';
import { dismissFirstRun, isFirstRunDismissed, saveDeviceAnswers, saveDeviceOnboarding, scheduleOnboardingReplay, setFirstRunHandoff } from '../_lib/firstProfileSync';
import { useFirstProfile } from '../_lib/useFirstProfile';
import { getStoredUserId } from '../../lib/authClient';
import { captureProductEvent } from '../../lib/analyticsClient';
import { deviceStorage, firstRunHandoverResolutionAfter, readFirstRunHandover } from '../../../lib/firstRunHandover';

const PREVIEW_ORDER = ['video', 'image', 'audio', 'edit-video', 'edit-music'];
const MOTION_PREVIEWS = {
  image: {
    src: '/showcase/viral-flash-comic.mp4',
    poster: '/showcase/viral-flash-comic.jpg',
  },
  video: {
    src: '/showcase/viral-modern-montage.mp4',
    poster: '/showcase/viral-modern-montage.jpg',
  },
  audio: {
    src: '/showcase/creator-community-nightlife-dj-set.mp4',
    poster: '/showcase/creator-community-nightlife-dj-set.jpg',
  },
  'edit-video': {
    src: '/showcase/creator-edit-the-sky.mp4',
    poster: '/showcase/creator-edit-the-sky.jpg',
  },
  'edit-music': {
    src: '/showcase/creator-community-music-video-duo.mp4',
    poster: '/showcase/creator-community-music-video-duo.jpg',
  },
};
// Where an edit button lands; the make buttons keep their own hand-off below.
const EDIT_DESTINATION = { 'edit-video': '/app/editor', 'edit-music': '/app/music/beats' };
const SKIP = { id: 'skipped', goal: 'skipped' };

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
  const [previewGoal, setPreviewGoal] = useState('video');
  const [hoveredGoal, setHoveredGoal] = useState(null);
  const [previewPointerInside, setPreviewPointerInside] = useState(false);
  const [previewFocusInside, setPreviewFocusInside] = useState(false);
  const previewHeld = previewPointerInside || previewFocusInside;
  const [motionAllowed, setMotionAllowed] = useState(true);
  const previewsPaused = usePreviewsPaused();
  const answered = useRef(new Set());
  const heading = useRef(null);
  const previewVideo = useRef(null);
  const owner = profile.userId;
  const suppressed = useSyncExternalStore(subscribeHandover, () => handoverGuard(owner), () => false);
  const dismissed = closedFor === owner || isFirstRunDismissed(owner) || suppressed;
  const open = profile.signedIn && profile.ready && !profile.unresolved && !profile.uiComplete && !dismissed && needsOneQuestion(profile);
  useEffect(() => {
    setPreviewPointerInside(false);
    setPreviewFocusInside(false);
    setHoveredGoal(null);
    setPreviewGoal('video');
  }, [open, owner]);
  useEffect(() => {
    if (!open) return;
    heading.current?.focus();
    captureProductEvent('onboarding_step', { step: 'questions', action: 'view' });
  }, [open, owner]);
  useEffect(() => {
    if (!open || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => setMotionAllowed(!preference.matches);
    syncMotion();
    preference.addEventListener?.('change', syncMotion);
    return () => preference.removeEventListener?.('change', syncMotion);
  }, [open]);
  useEffect(() => {
    if (!open || !motionAllowed || previewHeld || previewsPaused) return undefined;
    const timer = setInterval(() => {
      setPreviewGoal(goal => PREVIEW_ORDER[(PREVIEW_ORDER.indexOf(goal) + 1) % PREVIEW_ORDER.length]);
    }, 5000);
    return () => clearInterval(timer);
  }, [open, motionAllowed, previewHeld, previewsPaused]);
  useEffect(() => {
    const video = previewVideo.current;
    if (!video) return;
    if (!motionAllowed || previewsPaused) {
      video.pause();
      if (!motionAllowed) video.currentTime = 0;
      return;
    }
    void video.play().catch(() => {});
  }, [open, motionAllowed, previewGoal, previewsPaused]);

  function answer({ id, goal }) {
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
    else if (EDIT_DESTINATION[id]) router.push(EDIT_DESTINATION[id]);
    else if (goal === 'image' || goal === 'video') { setFirstRunHandoff(goal); router.push('/app/create'); }
  }

  if (!open) return null;
  const preview = MOTION_PREVIEWS[previewGoal];
  const previewChoice = ONE_QUESTION_CHOICES.find(({ id }) => id === previewGoal) ?? ONE_QUESTION_CHOICES[1];
  const journeyStart = journeyStartFor(previewGoal);
  return (
    <div role="dialog" aria-modal="true" aria-label={t('app.create.firstRun.label')} data-testid="first-run-flow"
      onKeyDown={(event) => { if (event.key === 'Escape') { dismissFirstRun(owner); setClosedFor(owner); } }}
      className="vx-overlay vx-overlay-sheet fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/70 p-3 sm:items-center sm:p-6">
      <div className="grid max-h-[calc(100dvh-1.5rem)] w-full max-w-[980px] overflow-y-auto rounded-[28px] border border-white/10 bg-vx-panel shadow-2xl sm:max-h-[calc(100dvh-3rem)] lg:grid-cols-[minmax(0,.86fr)_minmax(0,1.14fr)]">
        <div className="flex flex-col justify-center p-6 sm:p-8 lg:p-10">
          <p className="font-vx-mono text-[10px] font-bold tracking-[0.16em] text-vx-accent">{t('app.create.firstRun.firstFrame')}</p>
          <h2 ref={heading} tabIndex={-1} data-testid="first-run-title" className="vx-display mt-3 text-balance text-[32px] outline-none sm:text-[42px]">{t('app.create.firstRun.makeTitle')}</h2>
          <p className="mt-3 max-w-[42ch] text-sm leading-6 text-vx-fg-muted">{t('app.create.firstRun.personalise')}</p>
          <div className="mt-6 grid gap-2" role="group" aria-label={t('app.create.firstRun.makeTitle')}
            onPointerEnter={() => setPreviewPointerInside(true)}
            onPointerLeave={() => { setPreviewPointerInside(false); setHoveredGoal(null); }}
            onFocus={() => setPreviewFocusInside(true)}
            onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { setPreviewFocusInside(false); setHoveredGoal(null); } }}>
            {ONE_QUESTION_CHOICES.map((choice) => (
              <button key={choice.id} type="button" data-testid={`first-run-goal-${choice.id}`} onClick={() => answer(choice)}
                onPointerEnter={() => { setHoveredGoal(choice.id); setPreviewGoal(choice.id); }}
                onFocus={() => { setHoveredGoal(choice.id); setPreviewGoal(choice.id); }}
                data-previewing={hoveredGoal === choice.id ? 'true' : undefined}
                className="vx-onboarding-goal min-h-12 rounded-xl border border-vx-border px-4 py-3 text-start text-sm font-bold text-vx-fg-body vx-press hover:border-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent data-[previewing=true]:border-vx-accent data-[previewing=true]:bg-vx-accent/10 data-[previewing=true]:text-vx-fg">
                {t(`app.create.firstGoal.${choice.copyKey}`)}
              </button>
            ))}
          </div>
          <button type="button" data-testid="first-run-skip" onClick={() => answer(SKIP)}
            className="mt-5 min-h-11 w-fit px-3 text-sm font-bold text-vx-fg-muted hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent">{t('app.create.firstGoal.skip')}</button>
        </div>
        <div data-testid="first-run-motion-preview" className="vx-onboarding-stage relative order-first min-h-[260px] overflow-hidden bg-[#06100f] lg:order-none lg:min-h-[620px]">
          <PreviewToggle className="absolute end-4 top-4 z-10 min-h-11 bg-vx-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent" />
          <video key={preview.src} ref={previewVideo} src={preview.src} poster={preview.poster}
            autoPlay={motionAllowed && !previewsPaused} muted loop playsInline preload="metadata" aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover opacity-80" />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(4,12,11,.1),rgba(4,12,11,.62))]" />
          <div aria-hidden="true" className="vx-onboarding-grid absolute inset-0" />
          <div aria-hidden="true" className="vx-onboarding-wireframe pointer-events-none absolute start-1/2 top-1/2 h-[58%] w-[68%]">
            <span className="vx-onboarding-frame vx-onboarding-frame-back" />
            <span className="vx-onboarding-frame vx-onboarding-frame-mid" />
            <span className="vx-onboarding-frame vx-onboarding-frame-front" />
            <span className="vx-onboarding-orbit" />
          </div>
          <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7">
            <p className="font-vx-mono text-[10px] font-bold tracking-[0.18em] text-[#7ff1dc]">{t('app.create.firstRun.motionStudy')}</p>
            <p className="mt-2 text-2xl font-black tracking-[-0.03em] sm:text-3xl">{t(`app.create.firstGoal.${previewChoice.copyKey}`)}</p>
            <p className="mt-4 text-xs font-bold text-white/70">{t('app.create.firstRun.journey.title')}</p>
            <ol data-testid="first-run-journey" aria-label={t('app.create.firstRun.journey.title')} className="mt-2 flex flex-wrap items-center gap-2">
              {JOURNEY_STEPS.map((step, index) => {
                const current = step === journeyStart;
                return (
                  <li key={step} aria-current={current ? 'step' : undefined} className="flex items-center gap-2">
                    {index > 0 && <span aria-hidden="true" className="text-white/50"><Icon name="arrowRight" size={14} className="rtl:-scale-x-100" /></span>}
                    <span className={`rounded-full border px-3 py-1 text-xs font-bold transition-colors duration-200 ${current ? 'border-[#7ff1dc] bg-[#7ff1dc]/15 text-white' : 'border-white/25 text-white/75'}`}>
                      {t(`app.create.firstRun.journey.${step}`)}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
