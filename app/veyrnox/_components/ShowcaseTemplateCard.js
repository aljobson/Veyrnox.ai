'use client';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { MediaTile } from './MediaTile';
import { templateHref, presetTitle } from '../_lib/tokens.js';
import { templateCardOffer } from '../_lib/templateCardOffer.js';
import { useTemplateSwapPrices } from '../_lib/useTemplateSwapPrices.js';

export function ShowcaseTemplateCard({ preset, catalog }) {
  const { t } = useI18n();
  const offer = templateCardOffer(preset, catalog, useTemplateSwapPrices());
  const title = presetTitle(preset.name);
  return <MediaTile
    href={templateHref(preset)}
    ariaLabel={t('home.templates.open', { name: title, n: offer.credits ?? '—' })}
    clip={preset.clip && { ...preset.clip, objectFit: 'contain' }}
    imageSizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 25vw"
    className="block text-start w-full"
    mediaClassName="rounded-2xl"
    ambient
    mediaStyle={{ background: preset.bg, aspectRatio: '4 / 5' }}
    footer={<div className="pt-3 flex items-baseline justify-between gap-3">
      <div className="min-w-0">
        <div className="font-black tracking-tight text-[15px]">{title}</div>
        <div className="mt-0.5 text-vx-fg-muted truncate text-xs">{offer.model}</div>
      </div>
      <div className="shrink-0 font-vx-mono font-bold text-vx-money vx-num text-[13px]">{offer.credits ?? '—'} cr</div>
    </div>}
  />;
}
