'use client';
import { PromptBox } from './PromptBox';
import { useReducedMotion } from '../_lib/useReducedMotion';
import { sourceList, publicSlotMax, editSlotSource, moveSlotSource, generationSlotKind, generationMimeTypes } from '../../../lib/generationSourceSlots.mjs';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider';
import { pluralKey } from '../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { writeStudioDraft } from '../_lib/landingDraft';
import { creativeFeatureExample, creativeFeatureExampleAssetPath, translatedCreativeFeature } from '../_lib/creativeFeatures';
import { gatewayFetch } from '../_lib/gateway';
import { generationFileProblem, generationFileType } from '../_lib/editorGenerationUploads.mjs';
import { readCreativeScriptFile } from '../_lib/creativeScriptUpload.mjs';
import { useCatalog } from '../_lib/useCatalog';
import { LibraryPicker } from './LibraryPicker';
import { SourcePickers } from './SourcePickers';

const card = 'rounded-2xl border border-vx-border bg-vx-panel';

export default function CreativeFeatureStudio({ feature }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const reducedMotion = useReducedMotion();
  const copy = translatedCreativeFeature(feature, t);
  const example = creativeFeatureExample(feature.slug);
  const exampleAsset = creativeFeatureExampleAssetPath(feature.slug);
  const [brief, setBrief] = useState('');
  const [sources, setSources] = useState({});
  const [libraryFor, setLibraryFor] = useState(null);
  const [scriptSource, setScriptSource] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [sourcesConverting, setSourcesConverting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [error, setError] = useState('');
  const objectUrls = useRef(new Set());
  const prompt = `${copy.prompt}${brief.trim()}`.trim();
  const catalog = useCatalog();
  const selectedModel = catalog.models.find(model => model.id === feature.model);
  const credits = catalog.live && Number.isFinite(selectedModel?.credits) && selectedModel.credits >= 0 ? selectedModel.credits : null;
  const priceLabel = catalog.loading ? t('app.create.checkingPrices')
    : credits === null ? t('app.create.pricesUnavailable')
      : t(pluralKey(t, locale, 'app.create.credits', credits), { count: credits.toLocaleString(localeTag(locale)) });
  const media = useMemo(() => Object.fromEntries(feature.media.map(slot => [slot, { ...selectedModel?.media?.[slot], required: true }])), [feature.media, selectedModel]);
  const hasUpload = feature.media.length > 0 || feature.scriptUpload;

  useEffect(() => () => {
    objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.current.clear();
  }, []);

  function pickSource(slot, file, asset = null, index) {
    if (file) {
      const problem = generationFileProblem(slot, file);
      if (problem) {
        setError(t('app.features.error.file'));
        return;
      }
    }
    setSources((previous) => {
      const prior = sourceList(previous[slot])[index ?? (publicSlotMax(media[slot]) === 1 ? 0 : -1)];
      if (prior?.previewUrl) {
        URL.revokeObjectURL(prior.previewUrl);
        objectUrls.current.delete(prior.previewUrl);
      }
      const next = { ...previous };
      if (file) {
        const previewUrl = URL.createObjectURL(file);
        objectUrls.current.add(previewUrl);
        return editSlotSource(previous, slot, { file, previewUrl, label: file.name, mimeType: generationFileType(file) }, index, publicSlotMax(media[slot]));
      }
      return editSlotSource(next, slot, asset ? { assetId: asset.id, previewUrl: asset.url, label: asset.label } : null, index, publicSlotMax(media[slot]));
    });
    setError('');
  }

  async function pickScript(file) {
    if (!file) {
      setScriptSource(null);
      setBrief('');
        setError('');
      return;
    }
    const result = await readCreativeScriptFile(file);
    if (result.problem) {
      setScriptSource(null);
        setError(t(`app.features.error.script.${result.problem}`));
      return;
    }
    setScriptSource({ name: file.name, size: file.size });
    setBrief(result.text);
    setError('');
  }

  async function uploadSource(slot, source, index) {
    setUploadProgress(t('app.features.uploading', { current: index + 1, total: feature.media.length }));
    const signed = await gatewayFetch('/uploads', {
      method: 'POST',
      body: JSON.stringify({ content_type: source.mimeType, size_bytes: source.file.size }),
    });
    const response = await fetch(signed.upload_url, {
      method: 'PUT',
      headers: signed.headers || { 'Content-Type': signed.content_type },
      body: source.file,
    });
    if (!response.ok) throw new Error('upload_failed');
    return [slot, { sourceKey: signed.key, label: source.label, mimeType: source.mimeType }];
  }

  async function launch() {
    if (feature.blocked || sourcesConverting) return;
    if (!brief.trim() && feature.input !== 'Production note') {
      setError(t('app.features.error.required', { input: copy.input.toLowerCase() }));
      return;
    }
    if (feature.scriptUpload && !scriptSource) {
      setError(t('app.features.error.script.required'));
      return;
    }
    if (!catalog.live || !selectedModel || feature.media.some((slot) => !sourceList(sources[slot]).length || sourceList(sources[slot]).length > publicSlotMax(media[slot]))) {
      setError(t('app.features.error.sources'));
      return;
    }
    setUploading(true);
    setError('');
    let uploadedSources = {};
    try {
      const uploaded = [];
      for (let index = 0; index < feature.media.length; index += 1) {
        const slot = feature.media[index];
        for (const source of sourceList(sources[slot])) uploaded.push(source.assetId ? [slot, { assetId: source.assetId, label: source.label }] : await uploadSource(slot, source, index));
      }
      for (const [slot, source] of uploaded) uploadedSources = editSlotSource(uploadedSources, slot, source, undefined, publicSlotMax(media[slot]));
    } catch {
      setError(t('app.features.error.upload'));
      setUploading(false);
      setUploadProgress('');
      return;
    }
    if (!writeStudioDraft(window.sessionStorage, {
      prompt: prompt || t('app.features.defaultPrompt', { title: copy.title.toLowerCase() }),
      model: feature.model,
      aspect: feature.kind === 'video' ? '9:16' : '1:1',
      durationSeconds: feature.kind === 'video' ? 5 : undefined,
      sources: uploadedSources,
      consent: hasUpload ? true : undefined,
    })) {
      setError(t('app.features.error.handoff'));
      setUploading(false);
      setUploadProgress('');
      return;
    }
    router.push(`/app/create?model=${encodeURIComponent(feature.model)}&recipe=${encodeURIComponent(feature.slug)}`);
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <header className={`${card} p-6 sm:p-8`}>
          <div className="flex flex-wrap items-center gap-2 font-vx-mono text-[10px] font-bold uppercase tracking-[0.14em] text-vx-accent">
            <span>{copy.group}</span><span aria-hidden="true">·</span><span>{feature.kind}</span>
          </div>
          <h1 className="vx-display mt-4 text-[42px] leading-[0.95] sm:text-[58px]">{copy.title}</h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-vx-fg-muted">{t(feature.blocked ? 'app.features.guardedGuide' : 'app.features.guide')}</p>
        </header>

        {example && <section className={`${card} overflow-hidden`}>
          <div className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
            <div><p className="font-vx-mono text-[10px] font-bold uppercase tracking-[0.14em] text-vx-accent">{t('app.features.example')}</p><h2 className="mt-1 text-xl font-black">{t('app.features.exampleTitle')}</h2></div>
          </div>
          {example.kind === 'video'
            ? <video controls autoPlay={!reducedMotion} muted loop={!reducedMotion} playsInline preload="metadata" poster={example.posterUrl} referrerPolicy="no-referrer" src={exampleAsset} className="aspect-video w-full bg-black object-contain" aria-label={t('app.features.exampleAria', { title: copy.title })} />
            : <img loading="lazy" referrerPolicy="no-referrer" src={exampleAsset} alt={t('app.features.exampleAria', { title: copy.title })} className="max-h-[520px] w-full bg-black object-contain" />}
          {!exampleAsset.startsWith('/') && <p className="px-5 py-3 text-[11px] leading-4 text-vx-fg-faint sm:px-6">{t('app.features.exampleNote')}</p>}
        </section>}

        {!feature.blocked && <><section className={`${card} p-5 sm:p-6`}>
          <div className="flex items-start justify-between gap-4">
            <div><p className="font-vx-mono text-[10px] font-bold uppercase tracking-[0.14em] text-vx-accent">{t('app.features.brief')}</p><h2 className="mt-1 text-xl font-black">{copy.input}</h2></div>
            <span className="font-vx-mono text-[10px] text-vx-fg-faint">{brief.length}/1000</span>
          </div>
          <PromptBox enhance disabled={feature.blocked} value={brief} maxLength={1000} rows={7} onChange={(event) => { setBrief(event.target.value); setError(''); }} placeholder={copy.placeholder} aria-label={copy.input} />
        </section>

        <section className={`${card} p-5 sm:p-6`}>
          <p className="font-vx-mono text-[10px] font-bold uppercase tracking-[0.14em] text-vx-accent">{t('app.features.sources')}</p>
          <h2 className="mt-1 text-xl font-black">{t('app.features.sourcesTitle')}</h2>
          {feature.media.length > 0 && <SourcePickers media={media} sources={sources} onPick={pickSource} onConvertingChange={setSourcesConverting} onReorder={(slot, from, to) => { setSources(prev => moveSlotSource(prev, slot, from, to)); }} onDraw={null} onLibrary={setLibraryFor} />}
          {feature.scriptUpload && <div className="mt-4 rounded-xl border border-vx-field bg-vx-base p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-black">{t('app.features.scriptUpload')}</p>
                <p className="mt-1 text-xs leading-5 text-vx-fg-muted">{t('app.features.scriptUploadHelp')}</p>
              </div>
              <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-vx-accent px-5 text-xs font-black text-vx-accent hover:bg-vx-accent/10">
                {scriptSource ? t('app.features.scriptReplace') : t('app.features.scriptChoose')}
                <input data-testid="source-upload-script" type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" className="sr-only" onChange={(event) => {
                  const file = event.currentTarget.files?.[0] || null;
                  event.currentTarget.value = '';
                  void pickScript(file);
                }} />
              </label>
            </div>
            {scriptSource && <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-vx-border px-3 py-2">
              <span className="min-w-0 truncate text-xs font-bold">{scriptSource.name}</span>
              <button type="button" onClick={() => { void pickScript(null); }} className="shrink-0 text-xs font-bold text-vx-danger underline underline-offset-4">{t('app.features.scriptRemove')}</button>
            </div>}
          </div>}
          {libraryFor && <LibraryPicker kind={generationSlotKind(libraryFor)} mimeTypes={generationMimeTypes(generationSlotKind(libraryFor))} onClose={() => setLibraryFor(null)} onPick={asset => { pickSource(libraryFor, null, asset); setLibraryFor(null); }} />}
          <p className="mt-4 text-xs leading-5 text-vx-fg-muted">{t('app.features.uploadSafety')}</p>
        </section></>}
      </div>

      <aside className="space-y-5 xl:sticky xl:top-24">
        {!feature.blocked && <section className={`${card} p-5`}>
          <p className="font-vx-mono text-[10px] font-bold uppercase tracking-[0.14em] text-vx-accent">{t('app.features.workflow')}</p>
          <ol className="mt-4 space-y-4">
            {copy.steps.map((step, index) => <li key={step} className="flex gap-3 text-sm leading-5"><span className="font-vx-mono text-xs font-bold text-vx-accent">0{index + 1}</span><span>{step}</span></li>)}
          </ol>
        </section>}

        <section className={`${card} p-5`}>
          {feature.blocked ? <><p className="text-sm font-black text-vx-danger">{t('app.features.safeguard')}</p><p className="mt-2 text-xs leading-5 text-vx-fg-muted">{copy.blockedReason}</p><Link href={feature.alternativeHref} className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-full border border-vx-accent px-5 text-sm font-black text-vx-accent">{copy.alternativeLabel}</Link></> : <><p className="font-vx-mono text-[10px] font-bold uppercase tracking-[0.14em] text-vx-fg-muted">{t('app.features.liveModel')}</p><p className="mt-2 text-sm font-black">{copy.title}</p><p role="status" className="mt-2 text-sm text-vx-fg-muted">{priceLabel}</p>{error && <p role="alert" className="mt-4 rounded-xl border border-vx-danger/35 bg-vx-danger/[0.06] px-4 py-3 text-xs leading-5 text-vx-danger">{error}</p>}{uploadProgress && <p role="status" className="mt-4 text-xs font-bold text-vx-accent">{uploadProgress}</p>}<button type="button" disabled={uploading || sourcesConverting} onClick={launch} className="mt-5 min-h-12 w-full rounded-full bg-vx-accent px-5 text-sm font-black text-vx-accent-ink hover:bg-vx-accent-hover disabled:cursor-wait disabled:opacity-60">{uploading ? t('app.features.uploadingAction') : t('app.features.continue')}</button><p className="mt-3 text-center text-[11px] leading-4 text-vx-fg-faint">{t('app.features.finalReview')}</p></>}
        </section>

        <Link href="/app/features" className="block text-center text-xs font-bold text-vx-accent underline underline-offset-4">{t('app.features.browse')}</Link>
      </aside>
    </div>
  );
}
