'use client';
import { publicSlotMax } from '../../../lib/generationSourceSlots.mjs';
import { Icon } from './Icon';
import { pluralKey } from '../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { useI18n } from '../../../components/I18nProvider';

import { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { getStoredSession, getStoredUserId, onSessionChange } from '../../lib/authClient';
import { useCatalog } from '../_lib/useCatalog';
import { gatewayFetch } from '../_lib/gateway';
import { REVEAL_SAVED_ODDLING } from '../../../lib/savedOddlingHelp.js';
import { beginJourney, journeyHandoff, publishJourneyView } from '../_lib/veyJourneyStore';
import { OddlingActionBar } from './OddlingActionBar';
import { OddlingCatalog } from './OddlingCatalog';
import { OddlingExplore, OddlingHeroStrip, useOddlingExplore } from './OddlingExplore';
import { useGalleryMotionAllowed } from './OddlingGalleryPreview';
import { OddlingHistory } from './OddlingHistory';
import { OddlingMotionPanel } from './OddlingMotionPanel';
import { OddlingPreview } from './OddlingPreview';
import { OddlingReferenceUpload } from './OddlingReferenceUpload';
import { OddlingSheet } from './OddlingSheet';
import { OddlingStorySections } from './OddlingStorySections';
import { chip, segment } from './oddlingStyles';
import {
  CHARACTER_GROUPS,
  ODDLING_ARCHETYPES,
  writeOddlingDraft,
} from '../_lib/character';
import { writeStudioDraft } from '../_lib/landingDraft';
import { writeOddlingChatHandoff } from '../_lib/oddlingChatHandoff';
import { childSafePicks, isChildPicks } from '../_lib/characterChildren';
import { changeCharacterPick } from '../_lib/characterOptions';
import { CATEGORY_FOCUS, previewFocus } from '../_lib/oddlingCatalog';
import { parseOddlingDeepLink, withoutDeepLink } from '../_lib/oddlingExplore';
import {
  ODDLING_MOTIONS,
  ODDLING_SCENES,
  buildOddlingStudioPrompt,
  buildOddlingDirection,
  buildOddlingAnimationPrompt,
  animationModel,
  freshOddlingPicks,
  oddlingPortrait,
  oddlingPortraitModel,
  oddlingCreditState,
  randomizeOddlingAll,
  randomizeOddlingStyle,
  readOddlingLibrary,
  saveOddlingToLibrary,
} from '../_lib/oddlingStudio';

const LOOK_IDS = new Set(CHARACTER_GROUPS.map((group) => group.id));
const PORTRAIT_INVALIDATING_KEYS = new Set([...LOOK_IDS, 'oddling_rule']);

export default function OddlingStudio() {
  const { t, locale } = useI18n();
  const translation = useRef(t);
  translation.current = t;
  const number = value => locale === 'en' ? value : Number(value).toLocaleString(localeTag(locale));
  const router = useRouter();
  const builderScroll = useRef(null);
  const explore = useOddlingExplore();
  const motionAllowed = useGalleryMotionAllowed();
  const { models, live: catalogLive } = useCatalog();
  const videoModel = animationModel(models);
  const [portraitId, setPortraitId] = useState('');
  const portrait = oddlingPortrait(portraitId);
  const [mode, setMode] = useState('portrait');
  const [chosenPicks, setPicks] = useState(freshOddlingPicks);
  // A child shows, saves and sends only what a child may have; the other choices come back with an adult age.
  const picks = useMemo(() => childSafePicks(chosenPicks), [chosenPicks]);
  const [focus, setFocus] = useState('body');
  const child = isChildPicks(picks);
  const [motionId, setMotionId] = useState(ODDLING_MOTIONS[0].id);
  const [scene, setScene] = useState(ODDLING_SCENES[0]);
  const [attached, setReferences] = useState([]);
  const references = child ? [] : attached;
  const reference = references[0] || null;
  const [typedNote, setReferenceNote] = useState('');
  const referenceNote = child ? '' : typedNote;
  // No photo goes with a child character. It is removed, not hidden, so an adult age does not bring it back.
  if (child && (attached.length || typedNote)) { setReferences([]); setReferenceNote(''); }
  const [workspace, setWorkspace] = useState('explore');
  const [library, setLibrary] = useState([]);
  const [sheet, setSheet] = useState(null);
  const [notice, setNotice] = useState('');
  const [highlightedPassportId, setHighlightedPassportId] = useState(null);
  const [loadedPassportId, setLoadedPassportId] = useState(null);
  const [session, setSession] = useState(null);
  const [balance, setBalance] = useState(null);
  const [handingOff, setHandingOff] = useState(null);
  useEffect(() => { publishJourneyView({ route: '/app/oddlings', loadedId: loadedPassportId }); }, [loadedPassportId]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSession(getStoredSession()), 0);
    const unsubscribe = onSessionChange(setSession);
    return () => { window.clearTimeout(timer); unsubscribe(); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadBalance() {
      if (!session) { setBalance(null); return; }
      try {
        const result = await gatewayFetch('/balance');
        if (!cancelled) setBalance(typeof result?.balance === 'number' ? result.balance : null);
      } catch {
        if (!cancelled) setBalance(null);
      }
    }
    loadBalance();
    window.addEventListener('veyrnox:balance-changed', loadBalance);
    return () => { cancelled = true; window.removeEventListener('veyrnox:balance-changed', loadBalance); };
  }, [session]);

  useEffect(() => {
    const reveal = (event) => {
      const items = readOddlingLibrary(window.localStorage);
      if (!items.some(({ id }) => id === event.detail?.id)) return;
      setLibrary(items);
      setWorkspace('history');
      setHighlightedPassportId(event.detail.id);
    };
    window.addEventListener(REVEAL_SAVED_ODDLING, reveal);
    return () => window.removeEventListener(REVEAL_SAVED_ODDLING, reveal);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setLibrary(readOddlingLibrary(window.localStorage)), 0);
    return () => window.clearTimeout(timer);
  }, []);

  // /app/oddlings?oddling=<cast id> loads that character and opens its sheet.
  // Only a built-in id counts, and the page shows the character's own name,
  // never the parameter. The link is applied once: the parameter is then taken
  // out of the address (same entry, no navigation), so a remount, a reload or
  // Back from Create does not open the sheet over the builder again.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const linked = parseOddlingDeepLink(window.location.search);
      if (!linked) return;
      setPicks({ ...linked.picks });
      setPortraitId(linked.id);
      setNotice(translation.current('app.oddlings.loaded',{name:linked.name}));
      setSheet(linked);
      try { window.history.replaceState(window.history.state, '', withoutDeepLink(window.location)); } catch { /* the sheet is open; the address keeps the parameter */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const promptPreview = mode === 'motion'
    ? buildOddlingAnimationPrompt(portraitId, motionId)
    : buildOddlingStudioPrompt({ picks, mode, motionId, scene, referenceNote, hasReference: !!reference });
  const portraitModel = oddlingPortraitModel(models, { reference: !!reference });
  const generationModel = mode === 'motion' ? videoModel : portraitModel;
  const referenceMax = publicSlotMax(oddlingPortraitModel(models, { reference: true })?.media?.image);
  const generationCost = catalogLive && typeof generationModel?.credits === 'number' ? generationModel.credits : null;
  const creditState = session ? oddlingCreditState(balance, generationCost) : null;
  const lowCredits = creditState?.low;
  const insufficientCredits = creditState?.insufficient;

  function setPick(key, value) {
    setPicks((current) => changeCharacterPick(current, key, value));
    if (PORTRAIT_INVALIDATING_KEYS.has(key)) setPortraitId('');
    if (LOOK_IDS.has(key)) setFocus(previewFocus(key, value));
    setNotice('');
  }

  // On a wide screen the builder scrolls inside its own panel, so both have to go back to the top.
  function scrollToBuilder() {
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    window.setTimeout(() => {
      window.scrollTo({ top: 0, behavior });
      builderScroll.current?.scrollTo({ top: 0, behavior });
    }, 0);
  }

  // Clears the look (every character choice) and keeps the name, voice and show the person typed.
  function clearLook() {
    setPicks((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !LOOK_IDS.has(key))));
    setFocus('body');
    setPortraitId('');
    setNotice('');
  }

  function startFresh() {
    setPicks(freshOddlingPicks());
    setFocus('body');
    setPortraitId('');
    setLoadedPassportId(null);
    setReferences([]);
    setReferenceNote('');
    setMode('portrait');
    setMotionId(ODDLING_MOTIONS[0].id);
    setScene(ODDLING_SCENES[0]);
    setSheet(null);
    setNotice(t('app.oddlings.freshStarted'));
    scrollToBuilder();
  }

  function loadOddling(oddling) {
    setLoadedPassportId(null);
    setPicks({ ...oddling.picks });
    setFocus('body');
    setPortraitId(oddling.id || '');
    setSheet(null);
    setNotice(t('app.oddlings.loaded',{name:oddling.name}));
    // The sheet's dialog hands focus back to its card as it closes, which scrolls
    // the card into view; scroll to the builder after that has happened.
    scrollToBuilder();
  }

  function animateOddling(oddling) {
    loadOddling(oddling);
    setMode('motion');
    setNotice(t('app.oddlings.animateNotice',{name:oddling.name}));
  }

  function randomize() {
    setPicks((current) => randomizeOddlingStyle(current));
    setFocus('body');
    setPortraitId('');
    setNotice(t("app.oddlings.remixed"));
  }

  function surprise() {
    setPicks((current) => randomizeOddlingAll(current));
    setFocus('body');
    setPortraitId('');
    setNotice(t("app.oddlings.randomized"));
  }

  function save() {
    const savedAt = Date.now();
    writeOddlingDraft(window.localStorage, picks, savedAt);
    const result = saveOddlingToLibrary(window.localStorage, picks, motionId, savedAt);
    if (result.ok) {
      setLibrary(result.items);
      setNotice(t("app.oddlings.saved"));
    } else {
      setNotice(t("app.oddlings.saveBlocked"));
    }
  }

  function uploadReference(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) { setNotice(t("app.oddlings.imageTypes")); return; }
    if (file.size > 2 * 1024 * 1024) { setNotice(t("app.oddlings.referenceLimit")); return; }
    if (referenceMax > 1 && references.length >= referenceMax) { setNotice(t(pluralKey(t, locale, 'app.create.sources.overLimit', referenceMax), { count: referenceMax })); return; }
    setReferences(current => [...(referenceMax === 1 ? [] : current), { file, name: file.name, mimeType: file.type }]);
    setNotice(t("app.oddlings.referenceAdded"));
  }

  function removeReference(index) {
    setReferences(current => current.filter((_, position) => position !== index));
    if (references.length === 1) setReferenceNote('');
    setNotice('');
  }

  function moveReference(from, to) {
    const reorder = current => { const next = [...current]; next.splice(to, 0, next.splice(from, 1)[0]); return next; };
    setReferences(reorder);
  }

  async function uploadReferenceSource(file) {
    const upload = await gatewayFetch('/uploads', {
      method: 'POST',
      body: JSON.stringify({ content_type: file.type, size_bytes: file.size }),
    });
    const response = await fetch(upload.upload_url, {
      method: 'PUT',
      headers: upload.headers || { 'Content-Type': upload.content_type },
      body: file,
    });
    if (!response.ok) throw new Error('upload_failed');
    return upload.key;
  }

  async function continueToCreate() {
    if (!generationModel || !catalogLive || generationCost == null) {
      setNotice(t("app.oddlings.waitPrice")); return;
    }
    if (mode === 'motion' && !portrait) {
      setNotice(t("app.oddlings.chooseCharacter")); return;
    }
    if (reference && !session) {
      setNotice(t('app.oddlings.signInForUpload'));
      window.dispatchEvent(new CustomEvent('veyrnox:auth-required'));
      return;
    }
    if (references.length > referenceMax) { setNotice(t(pluralKey(t, locale, 'app.create.sources.overLimit', referenceMax), { count: referenceMax })); return; }
    setHandingOff('create');
    const model = generationModel.id;
    const prompt = mode === 'motion'
      ? buildOddlingAnimationPrompt(portraitId, motionId)
      : buildOddlingDirection({ mode, motionId, scene, referenceNote, hasReference: !!reference });
    try {
      const uploadedReferences = [];
      for (const item of references) uploadedReferences.push({ sourceKey: await uploadReferenceSource(item.file), mimeType: item.mimeType, label: item.name });
      writeOddlingDraft(window.localStorage, picks);
      const result = saveOddlingToLibrary(window.localStorage, picks, motionId);
      if (result.ok) setLibrary(result.items);
      const written = writeStudioDraft(window.sessionStorage, {
        prompt, model, aspect: '9:16', oddlingPicks: picks,
        ...(uploadedReferences.length ? { sources: { image: uploadedReferences } } : {}),
        ...(mode === 'motion' ? { durationSeconds: 5 } : {}),
      });
      if (!written) { setNotice(t("app.oddlings.handoffFailed")); setHandingOff(null); return; }
      if (mode !== 'motion' && result.ok) {
        beginJourney(result.item.id);
        journeyHandoff(result.item.id);
      } else if (mode !== 'motion') journeyHandoff(loadedPassportId);
      let destination = `/app/create?model=${encodeURIComponent(model)}&oddling=1&passport=1`;
      if (mode === 'motion' && portraitId) destination += '&oddlingPhoto=' + encodeURIComponent(portraitId) + '&motion=' + encodeURIComponent(motionId);
      router.push(destination);
    } catch {
      setHandingOff(null);
      setNotice(t('app.oddlings.uploadFailed'));
    }
  }

  function continueToChat() {
    const ownerId = getStoredUserId();
    if (!ownerId) { window.dispatchEvent(new CustomEvent('veyrnox:auth-required')); return; }
    writeOddlingDraft(window.localStorage, picks);
    const result = saveOddlingToLibrary(window.localStorage, picks, motionId);
    if (result.ok) setLibrary(result.items);
    const launchId = writeOddlingChatHandoff(window.sessionStorage, {
      ownerId, picks, mode, scene, referenceNote, portraitId, motionId,
    });
    if (!launchId) { setNotice(t('app.oddlings.chatHandoffFailed')); return; }
    setHandingOff('chat');
    router.push(`/app/chat?skill=oddling-continuity&skill=storyboard&skill=prompt-writer&skill=bring-to-life&oddling=${encodeURIComponent(launchId)}`);
  }

  function loadPassport(item) {
    loadOddling({ name: item.name, hook: item.picks.oddling_obsession || t("app.oddlings.savedOddling"), picks: item.picks });
    setMode('portrait');
    setMotionId(item.motionId || ODDLING_MOTIONS[0].id);
    setLoadedPassportId(item.id);
  }

  const creditWarning = lowCredits ? {
    insufficient: insufficientCredits,
    message: t(mode === 'motion' ? 'app.oddlings.balanceAnimation' : 'app.oddlings.balancePortrait', { balance: number(balance), cost: number(generationCost) }),
  } : null;
  const motionPrice = catalogLive && videoModel
    ? t('app.oddlings.priceLine', { model: videoModel.name, credits: t(pluralKey(t, locale, 'app.editor.generation.credits', videoModel.credits), { count: number(videoModel.credits) }) })
    : t('app.oddlings.loadingPrice');

  const castCount = (key, kind) => {
    const count = ODDLING_ARCHETYPES.filter((item) => item.kind === kind).length;
    return t(pluralKey(t, locale, key, count), { count: number(count) });
  };
  const humanCount = castCount('app.oddlings.humans', 'human');
  const beingCount = castCount('app.oddlings.beings', 'creature');

  return (
    <>
      <div data-oddling-studio className={`grid min-h-[calc(100dvh-4rem)] items-start gap-3 p-2 sm:p-3 lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] ${mode === 'portrait' ? 'xl:grid-cols-[740px_minmax(0,1fr)]' : 'xl:grid-cols-[400px_minmax(0,1fr)]'}`}>
        <header className="@container min-w-0 px-2 pt-3 text-center lg:col-start-2 lg:row-start-1 lg:pt-5">
          <p className="text-sm font-semibold text-vx-accent">{humanCount} · {beingCount}</p>
          {/* The builder decides how wide this column is, so the column caps the size. The longest word, in German, is 9.05em: at 10.5cqi it still fits. */}
          <h1 className="vx-display mx-auto mt-2 max-w-3xl text-[min(2.25rem,10.5cqi)] sm:text-[min(3rem,10.5cqi)] xl:text-[min(3.75rem,10.5cqi)]">{t("app.oddlings.libraryTitle")}</h1>
        </header>
        <aside data-assistant-target="oddlings.builder" data-assistant-loaded-passport={loadedPassportId || undefined} className="flex min-w-0 flex-col rounded-2xl border border-vx-border bg-vx-panel lg:sticky lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:top-[4.75rem] lg:h-[calc(100dvh-5.5rem-var(--vx-notice-room,0px))] xl:data-[preview=true]:grid xl:data-[preview=true]:grid-cols-[minmax(0,1fr)_350px] xl:data-[preview=true]:grid-rows-[minmax(0,1fr)_auto]" data-preview={mode === 'portrait'}>
          {/* Pinned above the choices on a phone, a full-height column beside them on a wide screen, so every pick is seen as it is made. */}
          {mode === 'portrait' && <OddlingPreview picks={picks} focus={focus} onFocus={setFocus} className="sticky top-16 z-20 h-[min(19rem,38dvh)] shrink-0 rounded-t-2xl lg:relative lg:top-0 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:h-full xl:rounded-s-none xl:rounded-e-2xl" />}
          <div ref={builderScroll} className="space-y-2 p-3 max-lg:[&_:is(a,button,input,select,summary,textarea,[data-assistant-target])]:scroll-mt-[min(19rem,38dvh)] lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:[scrollbar-width:thin]">
            <div className="grid grid-cols-2 rounded-full bg-vx-base p-1" role="tablist" aria-label={t("app.oddlings.creationMode")}>
              <button type="button" role="tab" aria-selected={mode === 'portrait'} onClick={() => setMode('portrait')} className={segment(mode === 'portrait')}>{t("app.oddlings.create")}</button>
              <button type="button" role="tab" aria-selected={mode === 'motion'} onClick={() => setMode('motion')} className={segment(mode === 'motion')}>{t("app.oddlings.motion")}</button>
            </div>
            {mode === 'motion' && <div className="relative overflow-hidden rounded-xl bg-black">
              <Image src="/oddlings/oddling-hair-parade.webp" alt="" width={1600} height={800} priority sizes="(max-width: 1024px) 100vw, 400px" className="h-32 w-full object-cover object-[50%_12%] sm:h-40 lg:h-32" />
              <div className="absolute inset-0 bg-linear-to-t from-black/90 via-black/20 to-transparent" />
              <h2 data-testid="oddling-title" className="vx-display absolute inset-x-0 bottom-0 p-3.5 text-2xl text-white">{t("app.oddlings.title")}</h2>
            </div>}

            {mode === 'motion' && <OddlingMotionPanel portrait={portrait} motionId={motionId} onMotion={setMotionId} priceLine={motionPrice} />}
            {!child && <OddlingReferenceUpload references={references} max={referenceMax} onAdd={uploadReference} onRemove={removeReference} onMove={moveReference} note={referenceNote} onNote={setReferenceNote} />}
            {child && <p className="rounded-xl border border-vx-border bg-vx-base p-3.5 text-xs leading-relaxed text-vx-fg-body">{t('app.oddlings.childMode')}</p>}
            {mode === 'portrait' && <OddlingCatalog picks={picks} onPick={setPick} onOpen={(id) => setFocus(CATEGORY_FOCUS[id] || previewFocus(id))} />}
            <OddlingStorySections mode={mode} picks={picks} onPick={setPick} scene={scene} onScene={setScene} />

            <details data-assistant-target="oddlings.prompt" className="rounded-xl border border-vx-border bg-vx-base p-3.5">
              <summary className="cursor-pointer text-sm font-semibold text-vx-fg-muted">{t("app.oddlings.promptPreview")}</summary>
              <p className="mt-3 break-words text-xs leading-relaxed text-vx-fg-body">{promptPreview}</p>
            </details>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={save} className={chip(true)}>{t("app.oddlings.save")}</button>
              <button type="button" onClick={randomize} className={chip(false)}>{t("app.oddlings.randomize")}</button>
              <button type="button" onClick={startFresh} className={chip(false)}>{t('app.oddlings.startFresh')}</button>
              <button type="button" disabled={!!handingOff} data-assistant-target="oddlings.chat" onClick={continueToChat} className={`${chip(false)} whitespace-normal disabled:opacity-50`}>
                {handingOff === 'chat' ? t('app.oddlings.openingChat') : t('app.oddlings.refineChat')}
              </button>
            </div>
          </div>
          <OddlingActionBar mode={mode} picks={picks} onPick={setPick} onClear={clearLook} onSurprise={surprise} onContinue={continueToCreate}
            handingOff={handingOff} cost={generationCost} modelName={generationModel?.name} creditWarning={creditWarning} notice={notice} />
        </aside>

        <section aria-label={t("app.oddlings.library")} className="min-w-0 @container px-2 pb-16 pt-3 sm:px-4 lg:col-start-2 lg:row-start-2">
          <div className="inline-flex rounded-full border border-vx-border bg-vx-panel p-1 @max-[17rem]:*:px-2.5 @max-[17rem]:[&_svg]:hidden" role="tablist" aria-label={t("app.oddlings.workspace")}>
            <button type="button" role="tab" aria-selected={workspace === 'explore'} onClick={() => setWorkspace('explore')} className={segment(workspace === 'explore')}><Icon name="gridFour" size={16} />{t("label.Explore")}</button>
            <button type="button" role="tab" data-assistant-target="oddlings.history" aria-selected={workspace === 'history'} onClick={() => setWorkspace('history')} className={segment(workspace === 'history')}><Icon name="history" size={16} />{t('app.oddlings.history', { count: number(library.length) })}</button>
          </div>
          {workspace === 'explore' ? (
            <>
              <div className="mt-4"><OddlingHeroStrip onSheet={setSheet} playing={explore.previewsPlaying && motionAllowed} /></div>
              <p className="mx-auto mt-6 max-w-xl text-center text-sm leading-relaxed text-vx-fg-body">{t("app.oddlings.exploreIntro")}</p>
              <OddlingExplore explore={explore} onSheet={setSheet} onRecreate={loadOddling} onAnimate={animateOddling} />
            </>
          ) : <OddlingHistory items={library} highlightedId={highlightedPassportId} onLoad={loadPassport} />}
        </section>
      </div>
      {sheet && <OddlingSheet oddling={sheet} onClose={() => setSheet(null)} onRecreate={loadOddling} onAnimate={animateOddling} />}
    </>
  );
}
