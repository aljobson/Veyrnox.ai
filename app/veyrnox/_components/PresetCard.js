'use client';
import { useI18n } from '../../../components/I18nProvider';
import { TemplateImage } from './TemplateImage';
import { MediaTile } from './MediaTile';
import { FILM_STUDIO_ENABLED } from '../_lib/filmStudioSwitch';
import { templateHref, presetTitle } from '../_lib/tokens.js';
import { templateCardOffer } from '../_lib/templateCardOffer.js';
import { useTemplateSwapPrices } from '../_lib/useTemplateSwapPrices.js';
import { isVideoTemplate } from '../_lib/templatePromptVisibility.js';

const DURATION_KEY = FILM_STUDIO_ENABLED ? 'mobile.templateDuration' : 'mobile.templateDurationNoFilm';

// Preset card: credited viral preview, monochrome chrome around it.
//
// Renders a Link, not a button. It used to be a <button onClick> and every
// caller omitted onClick, so every card in the public gallery and the studio
// Explore tab was focusable, cursor-pointer, hover-scaling — and completely
// inert, while the landing page sent people here with "Browse presets free".
// An onClick is still honoured for callers that want to intercept.
//
// The preview comes with the preset (`preset.clip`, from /api/templates or the
// server page that renders the card). Importing showcase.js here would put the
// whole template catalog into every page that shows a card.
export function PresetCard({ preset, clip = preset.clip ?? null, size = 'md', onClick, catalog, variant = 'standard', className = '' }) {
  const { t } = useI18n();
  // Same price and model as the template's page: a live person swap shows the swap offer, not the base model.
  const offer = templateCardOffer(preset, catalog, useTemplateSwapPrices());
  const sizes = {
    sm: { title: 'text-sm' },
    md: { title: 'text-sm sm:text-base' },
    lg: { title: 'text-sm sm:text-lg' },
  };
  const s = sizes[size];
  // The template's own page shows its prompt and inputs before anyone is
  // sent to the studio with them.
  const href = templateHref(preset);
  const trend = variant === 'trend';
  const roller = variant === 'roller' || trend;
  const title = presetTitle(preset.name);
  // The theme (or category) label: on the clip's corner badge when the card has a clip, else in the caption line.
  const categoryLabel = t.messages?.[`presets.cat.${preset.category}`] ?? null;
  const badge = clip ? categoryLabel : null;
  const ratio = clip?.aspectRatio || preset.previewAspect || '4 / 5';
  // Two cards share a row on a phone: a wide clip there keeps its own shape inside a tall frame, over a blurred copy.
  const [width, height] = String(ratio).split('/').map(Number);
  const wide = !roller && width >= height;
  return (
    <MediaTile
      href={href}
      clip={clip && { ...clip, objectFit: 'contain' }}
      onClick={onClick}
      playLabel={!roller && clip?.video ? t('mobile.templatePlay', { name: title }) : undefined}
      badge={badge}
      ariaLabel={t('mobile.templateOpen', { name: title })}
      className={`${roller ? 'h-full min-h-0' : 'block w-full'} text-start ${className}`}
      mediaClassName={`${roller ? 'h-full' : 'aspect-(--tile-ratio)'} ${wide ? 'max-sm:aspect-[9/16]' : ''} rounded-2xl`}
      ambient={wide}
      mediaStyle={{ background: preset.bg, ...(roller ? {} : { '--tile-ratio': ratio }) }}
      imageSizes={trend ? '(max-width: 639px) 48vw, 33vw' : roller ? '(max-width: 639px) 45vw, 220px' : '(max-width: 639px) 50vw, (max-width: 1023px) 50vw, 25vw'}
      footer={!roller &&
        <div className="pt-3">
          <div className="flex items-baseline gap-2 max-sm:flex-col max-sm:gap-1">
            <div className={`min-w-0 font-extrabold tracking-tight line-clamp-2 sm:block sm:truncate ${s.title}`}>{title}</div>
            <span aria-hidden className="vx-leader flex-1 text-vx-fg-muted max-sm:hidden" />
            <div className="shrink-0 font-vx-mono text-[14px] font-bold text-vx-money vx-num">{offer.credits ?? '—'} cr</div>
          </div>
          <div className="mt-0.5 text-vx-fg-muted text-xs line-clamp-2 sm:block sm:truncate">{preset.isNew && <span className="me-1.5 font-semibold text-vx-fg sm:hidden">{t('mobile.new')}</span>}{categoryLabel && !badge ? `${categoryLabel}${offer.model ? ' · ' : ''}` : ''}{offer.model}{offer.showDuration && preset.durationSeconds ? t(DURATION_KEY, { n: preset.durationSeconds }) : ''}</div>
          {!isVideoTemplate(preset) && <div className="mt-1 line-clamp-1 text-[11px] text-vx-fg-muted">{preset.promptPreview ?? preset.prompt}</div>}
        </div>
      }
    >
      {preset.kind === 'image' && <TemplateImage preset={preset} className="h-full w-full" photoNotice={!trend} />}
      {/* A roller tile is 128-144px wide: the source disclosure on the left
          and this chip on the right overlapped there (the "N" was cut off),
          so on the roller, and on a phone's half-width card, the flag moves
          into the caption instead. */}
      {preset.isNew && !roller && <span className="hidden absolute end-3 top-3 rounded-full bg-vx-base/80 px-2 py-0.5 text-xs font-semibold sm:block">{t('mobile.new')}</span>}
      {/* The caption is black in both themes, so the price keeps the dark
          theme's amber here: the light theme's reads 1.8:1 on it. */}
      {trend && (
        <>
          {offer.credits != null && <span className="absolute end-3 top-3 rounded-lg bg-black/65 px-2.5 py-1 text-xs font-semibold text-white">
            {offer.credits} cr
          </span>}
          <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/90 to-transparent px-3 pt-12 pb-4 text-white sm:px-4">
            <strong className="block truncate text-sm sm:text-lg">{title}</strong>
            <span className="block truncate text-xs text-white/85">{preset.photo?.required ? t('presets.use.photoRequiredShort') : offer.model}</span>
          </span>
        </>
      )}
      {roller && !trend && (
        <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-black/75 p-2.5 text-white [--vx-money:228_169_60]">
          <span className="min-w-0">
            <span className="block truncate text-[12px] font-extrabold tracking-tight">{title}</span>
            <span className="mt-0.5 block truncate font-vx-mono text-[11px] text-white/70">
              {preset.isNew && <span className="me-1.5 font-vx-body text-xs font-semibold text-white">{t('mobile.new')}</span>}
              {offer.showDuration && preset.durationSeconds ? t(DURATION_KEY, { n: preset.durationSeconds }) : offer.model}
            </span>
          </span>
          <span className="shrink-0 font-vx-mono text-[11px] font-bold text-vx-money">{offer.credits ?? '—'} cr</span>
        </span>
      )}
    </MediaTile>
  );
}

