'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { CatalogTemplateRun } from './CatalogTemplateRun.js';
import { TemplatePreview, TemplateStill } from './TemplatePreview.js';
import dynamic from 'next/dynamic';
import { StudioLoading } from './StudioGallery';
import {
  MUSIC_SAMPLE_PREVIEW_SECONDS,
  startMusicSamplePreview,
} from '../_lib/music/samplePreview.js';
import { templateReadyCardOffer } from '../_lib/templateCardOffer.js';
import { useTemplateSwapPrices } from '../_lib/useTemplateSwapPrices.js';
import { templateCatalogCredits } from '../_lib/templateCatalogPrice.js';
import { internalModelId } from '../../../lib/publicModelIds.js';
import { Icon } from './Icon';
import { PreviewFailed } from './PreviewFailed';
import { MusicPreviewWaveform } from './music/MusicPreviewWaveform.jsx';
import { musicPreviewClipFor } from '../../../lib/musicPreviewClips.js';
import { CRUN_TEMPLATE_SUBJECT_FILTERS, crunSubjectCopyKeys, crunSubjectFilterMatches } from '../../../lib/crunTemplateSubject.js';

// Keep the fragment target available while the browser loads the editing tools.
const MotionCollection = dynamic(() => import('./MotionCollection.js').then(mod => mod.MotionCollection), {
  ssr: false,
  loading: () => <StudioLoading editor />,
});

const PROVIDERS = [
  { id: 'kling', labelKey: 'app.templates.provider.kling', detailKey: 'app.templates.provider.klingDetail' },
  { id: 'seedance', labelKey: 'app.templates.provider.seedance', detailKey: 'app.templates.provider.seedanceDetail' },
  { id: 'vidu', labelKey: 'app.templates.provider.vidu', detailKey: 'app.templates.provider.viduDetail' },
  { id: 'suno', labelKey: 'app.templates.provider.suno', detailKey: 'app.templates.provider.sunoDetail' },
];

const CRUN_PROVIDERS = Object.freeze(['kling', 'seedance', 'vidu']);
const EMPTY_TEMPLATES = Object.freeze([]);

const DEFAULT_MUSIC_MIX = Object.freeze({ tempo: 1, drums: 100, bass: 100, melody: 100 });
// Cards per batch. Every card holds a poster and, once in view, a looping clip: the page used to mount all 61 ready
// cards and 50 live ones at once (8.1 MB, 2,365 nodes). The rest come a batch at a time on Show more.
export const READY_BATCH = 12;
export const REMOTE_PAGE_SIZE = 24;

const includesQuery = (item, query) => !query || [item.name, item.category, item.model, item.tag, ...(item.tags || [])]
  .filter(Boolean).join(' ').toLocaleLowerCase().includes(query);

function Empty({ query, t }) {
  return <p className="rounded-2xl border border-dashed border-vx-border p-8 text-center text-sm text-vx-fg-muted">{t('app.templates.empty', { query })}</p>;
}

// Suggests "Load more" only when the Load more button is actually shown.
function SubjectFilterEmpty({ label, hasMore, t }) {
  return <p data-testid="template-subject-empty" className="rounded-2xl border border-dashed border-vx-border p-8 text-center text-sm text-vx-fg-muted">{t(hasMore ? 'app.templates.subject.empty' : 'app.templates.subject.emptyComplete', { label })}</p>;
}

const validCreditPrice = value => Number.isInteger(value) && value > 0 ? value : null;

// Pet-only effects turn whoever is in the photo into an animal, so their badge is the warning colour.
function SubjectBadge({ subjectCategory, t }) {
  const subject = crunSubjectCopyKeys(subjectCategory);
  const label = t(subject.badge);
  return (
    <span data-subject={subject.subject}
      className={`inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${subject.petOnly ? 'bg-vx-warn text-vx-base shadow-lg' : 'border border-white/20 bg-black/75 text-white'}`}>
      {subject.petOnly && <Icon name="warning" size={11} />}
      <span className="sr-only">{t('app.templates.subject.badgeLabel', { subject: label })}</span>
      <span aria-hidden="true">{label}</span>
    </span>
  );
}

function ReadyCard({ item, badge, offer, t }) {
  const { credits } = offer;
  const name = item.name?.trim() || item.category?.trim() || badge || t('app.templates.metaTitle');
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-vx-border bg-vx-panel">
      <div className="relative aspect-[3/4] overflow-hidden bg-vx-base sm:aspect-[4/3]">
        {item.video ? <TemplatePreview src={item.video} poster={item.poster} name={name} />
          : <TemplateStill key={item.poster} name={name}>
            {item.poster ? <img src={item.poster} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" /> : null}
          </TemplateStill>}
        {badge && <span className="absolute start-3 top-3 rounded-full border border-white/20 bg-black/75 px-2.5 py-1 text-xs font-semibold text-white">{badge}</span>}
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <h3 className="text-base font-bold leading-tight wrap-anywhere">{name}</h3>
        <p className="mt-1 text-xs text-vx-fg-muted">{[item.category, offer.model, offer.showDuration && item.durationSeconds ? `${item.durationSeconds}s` : ''].filter(Boolean).join(' · ')}</p>
        {credits ? <p className="mt-3 text-sm font-bold text-vx-money">{t('app.templates.price', { count: credits })}</p> : <p className="mt-3 text-sm font-bold text-vx-fg-muted">{offer.pending ? <><span aria-hidden="true">— </span>{t('app.create.checkingPrices')}</> : t('app.templates.priceUnavailable')}</p>}
        <div className="mt-auto flex flex-wrap gap-2 pt-4 max-sm:flex-col max-sm:[&>*]:justify-center max-sm:[&>*]:px-2">
          {/* The clip at full size, uncropped. The card shows it cut to the card's shape. */}
          {item.video && <a href={item.video} target="_blank" rel="noreferrer" className="vx-press inline-flex min-h-11 items-center rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-accent">{t('app.templates.openPreview')}</a>}
          {credits || offer.pending ? <Link href={`/presets/${encodeURIComponent(item.id)}`} className="vx-press inline-flex min-h-11 items-center rounded-full bg-vx-accent px-5 text-sm font-extrabold text-vx-accent-ink">{t('app.templates.openTemplate')}</Link>
            : <button type="button" disabled className="inline-flex min-h-11 items-center rounded-full border border-vx-border px-5 text-sm font-extrabold opacity-50">{t('app.templates.openTemplate')}</button>}
        </div>
      </div>
    </li>
  );
}

function ProviderCard({ item, providerId, provider, runs, t }) {
  const name = item.name?.trim() || item.category?.trim() || t('app.templates.effect', { provider });
  const input = item.maxInputCount === 0 ? t('app.templates.image.none')
    : item.minInputCount !== item.maxInputCount ? t('app.templates.image.range', { min: item.minInputCount, max: item.maxInputCount })
      : item.inputCount ? t(item.inputCount === 1 ? 'app.templates.image.one' : 'app.templates.image.other', { count: item.inputCount }) : item.inputRequirement;
  const validPrices = item.prices?.filter(entry => Number.isInteger(entry.credits) && entry.credits > 0) || [];
  const price = validPrices.length ? validPrices.map(entry => [entry.resolution, entry.credits].filter(Boolean).join(' · ')).join(' / ')
    : Number.isInteger(item.credits) && item.credits > 0 ? `${item.credits}` : null;
  const hasVideo = item.previewKind === 'video' && item.previewUrl;
  const stillPreview = item.coverUrl || (item.previewKind === 'image' ? item.previewUrl : null);
  return (
    <li className="flex min-h-64 flex-col overflow-hidden rounded-2xl border border-vx-border bg-vx-panel">
      <div className="relative aspect-[3/4] overflow-hidden bg-vx-base sm:aspect-[4/3]">
        {hasVideo ? <TemplatePreview src={item.previewUrl} poster={item.coverUrl} name={name} />
          : <TemplateStill key={stillPreview} name={name} aria-label={t('app.templates.previewUnavailable', { name })}>
            {stillPreview ? <img src={stillPreview} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" /> : null}
          </TemplateStill>}
        {/* One wrapping row: provider at the start, subject at the end; on a narrow card the subject drops under the provider. */}
        <div data-testid="template-card-badges" className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-1.5">
          <span className="max-w-full rounded-full border border-white/20 bg-black/75 px-2.5 py-1 text-xs font-semibold text-white">{t('app.templates.effect', { provider })}</span>
          <SubjectBadge subjectCategory={item.subjectCategory} t={t} />
        </div>
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold leading-tight wrap-anywhere">{name}</h3>
          {item.tag && <span className="text-[10px] font-bold text-vx-fg-muted">{item.tag}</span>}
        </div>
        <p className="mt-1 text-xs text-vx-fg-muted">{item.category}</p>
        {input && <p className="mt-4 text-sm leading-6 text-vx-fg-body">{t('app.templates.input', { input })}</p>}
        {item.requirements?.length > 0 && <p className="mt-3 line-clamp-3 text-xs leading-5 text-vx-fg-muted">{item.requirements.slice(0, 3).map(part => `${part.label}: ${part.value}`).join(' · ')}</p>}
        {price ? <p className="mt-3 text-sm font-bold text-vx-money">{t('app.templates.customerCredits', { price })}</p> : <p className="mt-3 text-sm font-bold text-vx-fg-muted">{t('app.templates.priceUnavailable')}</p>}
        <div className="mt-auto flex flex-wrap gap-2 pt-5 max-sm:flex-col max-sm:[&>*]:justify-center max-sm:[&>*]:px-2">
          {item.previewUrl && <a href={item.previewUrl} target="_blank" rel="noreferrer" className="vx-press inline-flex min-h-11 items-center rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-accent">{t('app.templates.openPreview')}</a>}
          {price ? <CatalogTemplateRun item={item} provider={providerId} runs={runs} t={t} /> : <button type="button" disabled className="inline-flex min-h-11 items-center rounded-full bg-vx-accent px-4 text-sm font-extrabold text-vx-accent-ink opacity-50">{t('app.templates.useTemplate')}</button>}
        </div>
      </div>
    </li>
  );
}

function SunoCard({ item, credits, playing, progress, failed, onSeek, onToggle, t }) {
  const clip = musicPreviewClipFor(item.id);
  return (
    <li className="overflow-hidden rounded-2xl border border-vx-border bg-vx-panel">
      <img src={item.artwork} alt="" loading="lazy" decoding="async" className="aspect-[4/3] w-full bg-vx-base object-cover" />
      <div className="p-4">
        <span className="text-sm font-semibold text-vx-accent">{t('app.templates.sunoStart')}</span>
        <h3 className="mt-2 text-base font-black">{item.name}</h3>
        <p className="mt-1 text-xs text-vx-fg-muted">{t('app.templates.sunoMeta', { category: item.category, bpm: item.bpm, key: item.musicalKey })}</p>
        {failed ? <div className="mt-4"><PreviewFailed name={item.name} onRetry={onToggle} /></div> : clip ? <div className="mt-4"><MusicPreviewWaveform peaks={clip.peaks} progress={progress} label={t('app.templates.audioProgress', { name: item.name })} title={item.name} seconds={clip.seconds} playing={playing} onSeek={onSeek} /></div> : (
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-vx-base" role="progressbar" aria-label={t('app.templates.audioProgress', { name: item.name })} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress * 100)}>
            <span className="block h-full rounded-full bg-vx-accent transition-[width] duration-100" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
        <button type="button" aria-pressed={playing} aria-label={t(playing ? 'app.templates.pauseAudio' : 'app.templates.playAudio', { name: item.name })} onClick={onToggle} className="vx-press mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-vx-border px-4 text-sm font-extrabold hover:border-vx-accent">
          <Icon name={playing ? 'pause' : 'play'} size={14} />
          <span>{playing ? t('app.templates.pausePreview') : t('app.templates.listenPreview', { seconds: clip?.seconds || MUSIC_SAMPLE_PREVIEW_SECONDS })}</span>
        </button>
        {credits ? <p className="mt-3 text-sm font-bold text-vx-money">{t('app.templates.price', { count: credits })}</p> : <p className="mt-3 text-sm font-bold text-vx-fg-muted">{t('app.templates.priceUnavailable')}</p>}
        {credits ? <Link href={`/app/music/create?sample=${encodeURIComponent(item.id)}`} className="vx-press mt-4 inline-flex min-h-11 items-center rounded-full bg-vx-accent px-5 text-sm font-extrabold text-vx-accent-ink">{t('app.templates.useSuno')}</Link>
          : <button type="button" disabled className="mt-4 inline-flex min-h-11 items-center rounded-full border border-vx-border px-5 text-sm font-extrabold opacity-50">{t('app.templates.useSuno')}</button>}
      </div>
    </li>
  );
}

export function TemplateCatalog({ kling, seedance, suno }) {
  const { t } = useI18n();
  const [provider, setProvider] = useState('kling');
  const [query, setQuery] = useState('');
  const [crunPreviewCount, setCrunPreviewCount] = useState(null);
  const [modelPrices, setModelPrices] = useState({});
  const [catalog, setCatalog] = useState([]);
  const swaps = useTemplateSwapPrices();
  const [remote, setRemote] = useState({ kling: null, seedance: null, vidu: null });
  const [loading, setLoading] = useState(null);
  const [error, setError] = useState({});
  const [playingPreview, setPlayingPreview] = useState(null);
  const [previewProgress, setPreviewProgress] = useState(0);
  const [audioError, setAudioError] = useState('');
  const [failedPreview, setFailedPreview] = useState(null);
  const [readyShown, setReadyShown] = useState(READY_BATCH);
  const [subjectFilter, setSubjectFilter] = useState('all');
  const requested = useRef(new Set());
  // Accepted template runs by catalog id. Held here so a card that leaves the list (search, another tab) and comes
  // back still opens on its own job rather than a fresh form.
  const [runs] = useState(() => new Map());
  const stopPreviewRef = useRef(null);
  const needle = query.trim().toLocaleLowerCase();

  useEffect(() => {
    let live = true;
    fetch('/api/template-catalog?summary=1')
      .then(response => response.ok ? response.json() : null)
      .then(body => {
        if (live && Number.isInteger(body?.total) && body.total >= 0) setCrunPreviewCount(body.total);
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    fetch('/api/catalog')
      .then(response => response.ok ? response.json() : null)
      .then(body => {
        if (!live || !Array.isArray(body?.models)) return;
        setCatalog(body.models);
        setModelPrices(Object.fromEntries(body.models
          .map(model => [internalModelId(model.id), validCreditPrice(Number(model.credits))])
          .filter(([, credits]) => credits)));
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  const loadRemote = useCallback(async (kind, page = 1) => {
    setLoading(kind);
    setError(current => ({ ...current, [kind]: '' }));
    try {
      const response = await fetch(`/api/template-catalog?provider=${kind}&page=${page}&page_size=${REMOTE_PAGE_SIZE}`);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'catalog_unavailable');
      setRemote(current => {
        const previous = page === 1 ? [] : current[kind]?.templates || [];
        const byId = new Map([...previous, ...(body.templates || [])].map(item => [item.catalogId || item.id, item]));
        return { ...current, [kind]: { ...body, templates: [...byId.values()] } };
      });
    } catch {
      setError(current => ({ ...current, [kind]: t('app.templates.unavailable') }));
    } finally {
      setLoading(current => current === kind ? null : current);
    }
  }, [t]);

  useEffect(() => {
    if (!CRUN_PROVIDERS.includes(provider) || remote[provider] || error[provider] || loading === provider || requested.current.has(provider)) return;
    requested.current.add(provider);
    queueMicrotask(() => { void loadRemote(provider, 1); });
  }, [provider, remote, error, loading, loadRemote]);

  const stopSunoPreview = useCallback(() => {
    stopPreviewRef.current?.();
    stopPreviewRef.current = null;
    setPlayingPreview(null);
    setPreviewProgress(0);
  }, []);

  useEffect(() => () => stopPreviewRef.current?.(), []);

  const toggleSunoPreview = useCallback((item) => {
    if (playingPreview === item.id) {
      stopSunoPreview();
      return;
    }
    stopSunoPreview();
    setAudioError('');
    setFailedPreview(null);
    try {
      setPlayingPreview(item.id);
      stopPreviewRef.current = startMusicSamplePreview(item, DEFAULT_MUSIC_MIX, setPreviewProgress, () => {
        stopPreviewRef.current = null;
        setPlayingPreview(null);
        setPreviewProgress(0);
      }, () => {
        stopSunoPreview();
        setFailedPreview(item.id);
      });
    } catch {
      setPlayingPreview(null);
      setAudioError(t('app.templates.audioUnavailable'));
    }
  }, [playingPreview, stopSunoPreview, t]);

  const local = provider === 'kling' ? kling : provider === 'seedance' ? seedance : provider === 'suno' ? suno : EMPTY_TEMPLATES;
  const visibleLocal = useMemo(() => local.filter(item => includesQuery(item, needle)), [local, needle]);
  const shownLocal = visibleLocal.slice(0, readyShown);
  const moreReady = visibleLocal.length > shownLocal.length && (
    <button type="button" data-testid="template-catalog-more-ready" onClick={() => setReadyShown(count => count + READY_BATCH)} className="vx-press mt-6 min-h-11 rounded-full border border-vx-border px-6 text-sm font-bold hover:border-vx-accent">
      {t('app.templates.showMoreReady', { shown: shownLocal.length, total: visibleLocal.length })}
    </button>
  );
  const searchedRemote = (remote[provider]?.templates || []).filter(item => includesQuery(item, needle));
  const visibleRemote = searchedRemote.filter(item => crunSubjectFilterMatches(subjectFilter, item.subjectCategory));
  const hasMoreRemote = Boolean(remote[provider] && remote[provider].templates.length < remote[provider].total);
  const creditsFor = item => templateCatalogCredits(item, modelPrices);

  const info = PROVIDERS.find(item => item.id === provider);
  return (
    <section className="mt-10" data-testid="template-catalog">
      <MotionCollection />
      {crunPreviewCount !== null && (
        <p className="mb-5 text-xs font-semibold text-vx-fg-muted" data-testid="crun-template-count">
          {t('app.templates.crunSummary', { count: crunPreviewCount.toLocaleString() })}
        </p>
      )}
      <nav aria-label={t('app.templates.providerLabel')} className="flex flex-wrap gap-2" role="tablist">
        {PROVIDERS.map(item => (
          <button key={item.id} type="button" role="tab" aria-selected={provider === item.id} onClick={() => { stopSunoPreview(); setProvider(item.id); setQuery(''); setReadyShown(READY_BATCH); setSubjectFilter('all'); }}
            className="vx-press inline-flex min-h-11 items-center rounded-full border border-vx-border px-5 text-sm font-bold text-vx-fg-body hover:border-vx-accent aria-selected:border-vx-accent aria-selected:bg-vx-accent aria-selected:text-vx-accent-ink">
            {t(item.labelKey)}
          </button>
        ))}
      </nav>
      <div className="mt-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="vx-display text-[30px] sm:text-[38px]">{t('app.templates.heading', { provider: t(info.labelKey) })}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-vx-fg-muted">{t(info.detailKey)}</p>
        </div>
        <label className="block w-full max-w-sm">
          <span className="sr-only">{t('app.templates.searchLabel', { provider: t(info.labelKey) })}</span>
          <input type="search" value={query} onChange={event => { setQuery(event.target.value); setReadyShown(READY_BATCH); }} placeholder={t('app.templates.searchPlaceholder', { provider: t(info.labelKey) })}
            className="min-h-11 w-full rounded-xl border border-vx-field bg-vx-panel px-4 text-sm outline-none focus:border-vx-accent focus:ring-2 focus:ring-vx-accent/30" />
        </label>
      </div>

      {CRUN_PROVIDERS.includes(provider) && (
        <>
          <div className="mb-4 mt-8 flex items-end justify-between gap-3">
            <div><h3 className="text-xl font-black">{t('app.templates.readyCount', { count: visibleLocal.length })}</h3></div>
          </div>
          {visibleLocal.length ? <><ul data-testid="template-catalog-ready" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">{shownLocal.map(item => <ReadyCard key={item.id} item={item} badge={t('app.templates.ready')} offer={templateReadyCardOffer(item, modelPrices, swaps, catalog)} t={t} />)}</ul>{moreReady}</>
            : needle ? <Empty query={query} t={t} />
              : <p className="rounded-2xl border border-dashed border-vx-border p-8 text-center text-sm text-vx-fg-muted">{t('app.templates.noLocal')}</p>}
          <div className="mb-4 mt-12">
            <h3 className="text-xl font-black">{remote[provider] ? t('app.templates.liveIndexCount', { count: remote[provider].total }) : t('app.templates.liveIndex')}</h3>
          </div>
          {remote[provider] && (
            <div role="group" aria-label={t('app.templates.subject.filterLabel')} data-testid="template-subject-filter" className="mb-5 flex flex-wrap gap-2">
              {CRUN_TEMPLATE_SUBJECT_FILTERS.map(filter => {
                const count = searchedRemote.filter(item => crunSubjectFilterMatches(filter.id, item.subjectCategory)).length;
                return (
                  <button key={filter.id} type="button" aria-pressed={subjectFilter === filter.id} data-subject-filter={filter.id} onClick={() => setSubjectFilter(filter.id)}
                    className={`vx-press inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-bold aria-pressed:border-vx-accent aria-pressed:bg-vx-accent aria-pressed:text-vx-accent-ink ${filter.id === 'pets' ? 'border-vx-warn/60 text-vx-fg-body hover:border-vx-warn' : 'border-vx-border text-vx-fg-body hover:border-vx-accent'}`}>
                    {filter.id === 'pets' && <Icon name="warning" size={13} />}
                    {t('app.templates.subject.filterCount', { label: t(filter.labelKey), count })}
                  </button>
                );
              })}
            </div>
          )}
          {error[provider] && <div role="status" className="mb-4 rounded-xl border border-vx-money/40 bg-vx-money/5 px-4 py-3 text-sm text-vx-fg-body">{error[provider]} <button type="button" className="ms-2 min-h-11 font-bold text-vx-accent underline" onClick={() => loadRemote(provider, 1)}>{t('app.templates.retry')}</button></div>}
          {!remote[provider] && loading === provider ? <p role="status" className="rounded-2xl border border-dashed border-vx-border p-8 text-center text-sm text-vx-fg-muted">{t('app.templates.loadingIndex', { provider: t(info.labelKey) })}</p>
            : visibleRemote.length ? <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">{visibleRemote.map(item => <ProviderCard key={item.catalogId || item.id} runs={runs} item={item} providerId={provider} provider={t(info.labelKey)} t={t} />)}</ul>
              : remote[provider] && (searchedRemote.length ? <SubjectFilterEmpty hasMore={hasMoreRemote} label={t(CRUN_TEMPLATE_SUBJECT_FILTERS.find(filter => filter.id === subjectFilter)?.labelKey || 'app.templates.subject.filter.all')} t={t} />
                : <Empty query={query} t={t} />)}
          {hasMoreRemote && (
            <button type="button" disabled={loading === provider} onClick={() => loadRemote(provider, remote[provider].page + 1)} className="vx-press mt-6 min-h-11 rounded-full border border-vx-border px-6 text-sm font-bold hover:border-vx-accent disabled:opacity-50">
              {loading === provider ? t('app.templates.loading') : t('app.templates.loadMore', { loaded: remote[provider].templates.length, total: remote[provider].total })}
            </button>
          )}
        </>
      )}

      {provider === 'suno' && audioError ? <p role="alert" className="mt-6 rounded-xl border border-vx-danger/40 bg-vx-danger/5 px-4 py-3 text-sm text-vx-danger">{audioError}</p> : null}
      {provider === 'suno' && (visibleLocal.length ? <><ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{shownLocal.map(item => <SunoCard key={item.id} item={item} credits={creditsFor(item)} playing={playingPreview === item.id} progress={playingPreview === item.id ? previewProgress : 0} failed={failedPreview === item.id} onSeek={fraction => stopPreviewRef.current?.seek?.(fraction)} onToggle={() => toggleSunoPreview(item)} t={t} />)}</ul>{moreReady}</> : <div className="mt-8"><Empty query={query} t={t} /></div>)}
    </section>
  );
}
