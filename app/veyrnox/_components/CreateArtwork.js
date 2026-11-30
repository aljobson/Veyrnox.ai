'use client';
import { CREATE_ARTWORK } from '../_lib/createArtwork.mjs';
import { useI18n } from '../../../components/I18nProvider';

export const hasCreateArtwork = kind => Object.hasOwn(CREATE_ARTWORK, kind);

/** The picture for the chosen kind (ADR-0380), captioned with the model that made it. */
export function CreateArtwork({ kind, className = '' }) {
  const { t } = useI18n();
  if (!hasCreateArtwork(kind)) return null;
  const { src, width, height, model } = CREATE_ARTWORK[kind];
  return (
    <figure data-testid="create-artwork" data-kind={kind} className={`relative overflow-hidden bg-vx-panel ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small local file, no optimiser in front of it */}
      <img src={src} alt="" width={width} height={height} className="h-full w-full object-cover" />
      <figcaption className="absolute bottom-2 start-2 rounded-xl bg-vx-base/90 px-2 py-1 font-vx-mono text-[11px] text-vx-fg-body">{t('app.create.receipt.artwork', { model })}</figcaption>
    </figure>
  );
}
