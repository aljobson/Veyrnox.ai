'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { pluralKey } from '../../../lib/i18n/translate.mjs';
import { createTemplatesFor } from '../_lib/createTemplates.js';
import { effectiveTemplateKind, runnableTemplates } from '../_lib/runnableTemplates.js';
import { presetCredits, presetTitle } from '../_lib/tokens.js';
import { useTemplateCards } from '../_lib/useTemplates.js';
import { Modal } from './Modal';
import { VxAudio } from './AudioBar';
import { Icon } from './Icon';

// A video template's preview plays in place with its own controls (sound on); the poster shows until it is played or if the clip fails to load.
function VideoPreview({ src, poster, title }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <img src={poster} alt={title} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />;
  return <video src={src} poster={poster} controls playsInline preload="none" aria-label={title} onError={() => setFailed(true)} className="absolute inset-0 h-full w-full bg-black object-cover" />;
}

// Video starts are the gallery's video templates (/api/templates cards, each using the person's own photo); a card's poster is its preview.
function videoStarts(cards) {
  return (cards || []).filter((card) => card.kind !== 'image').map((card) => ({ ...card, previewImage: card.clip?.poster || card.previewImage, previewVideo: card.clip?.video }));
}

/** Runnable starts for Create's selected medium: the gallery's video templates, curated image and audio ones; audio also links to Music Discover. */
export function TemplatePicker({ models, goal, selectedKind, onPick, onClose, galleryCards, busy = false, error = '' }) {
  const { t, locale } = useI18n();
  const firstChoice = useRef(null);
  const closeButton = useRef(null);
  const kind = effectiveTemplateKind(goal, selectedKind) || 'video';
  const gallery = useTemplateCards();
  const cards = galleryCards ?? (gallery.ready ? gallery.templates : gallery.failed ? [] : null);
  const loading = kind === 'video' && !cards;
  const rows = useMemo(() => runnableTemplates(kind === 'video' ? videoStarts(cards) : createTemplatesFor(kind), models, kind).map(({ preset, model }) => ({
    preset, model, credits: presetCredits(preset, models),
  })), [kind, models, cards]);
  const initialFocusRef = rows.length ? firstChoice : closeButton;

  return (
    <Modal onCancel={onClose} initialFocusRef={initialFocusRef} aria-labelledby="create-template-picker-title" data-testid="create-template-picker" className="items-center justify-center p-4">
      <div className="w-full max-w-[920px] max-h-[85dvh] overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="font-vx-mono text-[10px] tracking-[0.14em] text-vx-accent">{t('app.create.templates.title')} · {t(`app.create.goal.${kind}`)}</div>
            <h2 id="create-template-picker-title" className="mt-1 text-xl font-extrabold text-vx-fg">{rows.length ? `${t('app.create.templates.title')} · ${rows.length}` : t('app.create.templates.title')}</h2>
          </div>
          <button ref={closeButton} type="button" onClick={onClose} aria-label={t('authGate.close')} className="grid min-h-11 min-w-11 place-items-center text-vx-fg-muted hover:text-vx-fg"><Icon name="close" /></button>
        </div>
        {loading ? <p role="status" data-testid="create-template-picker-loading" className="mt-4 text-sm text-vx-fg-muted">{t('app.create.templates.loading')}</p> : rows.length ? <p className="mt-2 max-w-2xl text-sm leading-6 text-vx-fg-muted">{t('app.create.templates.help')}</p> : (
          <div data-testid="create-template-picker-empty" className="mt-4 rounded-xl border border-dashed border-vx-border p-6 text-center">
            <p className="mx-auto max-w-xl text-sm leading-6 text-vx-fg-body">{t(kind === 'video' ? 'app.create.templates.videoGallery' : 'app.create.templates.empty')}</p>
            {kind === 'video' && <Link href="/app/templates" onClick={onClose} className="vx-press mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-vx-accent px-5 text-sm font-extrabold text-vx-accent-ink">{t('app.create.templates.openGallery')}</Link>}
          </div>
        )}
        {error && <p role="alert" data-testid="create-template-picker-error" className="mt-3 rounded-xl border border-vx-danger/40 bg-vx-danger/5 px-3 py-2 text-sm font-bold text-vx-danger">{error}</p>}

        {rows.length > 0 && <ul className="mt-5 grid gap-4 sm:grid-cols-3">
          {rows.map(({ preset, model, credits }, index) => {
            const title = presetTitle(preset.name);
            return (
              <li key={preset.id} className="overflow-hidden rounded-2xl border border-vx-border bg-vx-base">
                <div className="relative aspect-[4/3] overflow-hidden" style={{ background: preset.bg }}>
                  {kind === 'video'
                    ? <VideoPreview src={preset.previewVideo} poster={preset.previewImage} title={title} />
                    : <img src={preset.previewImage} alt={title} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
                </div>
                {kind === 'audio' && preset.previewAudio && (
                  <div className="border-b border-vx-border px-3 py-3">
                    <VxAudio preload="metadata" src={preset.previewAudio} aria-label={preset.previewTitle} className="h-10 w-full" />
                    <p className="mt-2 text-[11px] leading-4 text-vx-fg-muted">
                      {t('musicDiscover.lic.template.note')}
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-vx-fg-muted">
                      {preset.previewAttribution}{' · '}
                      <a href={preset.previewSourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{t('musicDiscover.lic.source')}</a>{' · '}
                      <a href={preset.previewLicenseUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{preset.previewLicense}</a>
                    </p>
                  </div>
                )}
                <div className="p-3">
                  <h3 className="text-sm font-extrabold text-vx-fg">{title}</h3>
                  <p className="mt-1 font-vx-mono text-[10px] text-vx-fg-muted">
                    {model.name}
                    {Number.isFinite(credits) ? ` · ${t(pluralKey(t, locale, 'model.credits', credits), { n: credits })}` : ''}
                  </p>
                  {kind !== 'video' && <p className="mt-2 line-clamp-3 text-xs leading-5 text-vx-fg-body">{preset.prompt ?? preset.promptPreview}</p>}
                  <button ref={index === 0 ? firstChoice : undefined} type="button" onClick={() => onPick(preset)} disabled={busy}
                    aria-label={t('app.create.templates.use', { title })} data-testid={`create-template-${preset.id}`}
                    className="vx-press mt-3 min-h-11 w-full rounded-full bg-vx-accent px-4 text-sm font-extrabold text-vx-accent-ink disabled:cursor-wait disabled:opacity-60">
                    {t('app.create.templates.use', { title })}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>}

        {kind === 'video' && rows.length > 0 && <div className="mt-4 text-right text-xs"><Link href="/app/templates" onClick={onClose} className="font-bold text-vx-accent underline underline-offset-2">{t('app.create.templates.openGallery')}</Link></div>}
        {kind === 'audio' && <div className="mt-4 text-right text-xs"><Link href="/app/music/sounds" className="font-bold text-vx-accent underline underline-offset-2">{t('app.audio.sounds.open')}</Link></div>}
      </div>
    </Modal>
  );
}
