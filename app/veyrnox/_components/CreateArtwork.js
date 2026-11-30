'use client';
import { useI18n } from '../../../components/I18nProvider';

const ARTWORK = { image: '/examples/first-run-image.webp', video: '/examples/first-run-video.webp' };

export const hasCreateArtwork = kind => Object.hasOwn(ARTWORK, kind);

/** The picture for the chosen kind (ADR-0380). Our own drawing of the example prompt, not a model's output. */
export function CreateArtwork({ kind, className = '' }) {
  const { t } = useI18n();
  if (!hasCreateArtwork(kind)) return null;
  return (
    <figure data-testid="create-artwork" data-kind={kind} className={`relative overflow-hidden bg-vx-panel ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small local file, no optimiser in front of it */}
      <img src={ARTWORK[kind]} alt="" width={1280} height={720} className="h-full w-full object-cover" />
      <figcaption className="absolute bottom-2 start-2 rounded-xl bg-vx-base/90 px-2 py-1 font-vx-mono text-[11px] text-vx-fg-body">{t('app.create.receipt.artwork')}</figcaption>
    </figure>
  );
}
