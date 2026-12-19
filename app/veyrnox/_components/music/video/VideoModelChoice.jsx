'use client';

import { useCatalog } from '../../../_lib/useCatalog';
import { MUSIC_VIDEO_MODEL, MUSIC_VIDEO_MODELS } from '../../../_lib/music/video/model.mjs';
import { Money, useVideoText } from './VideoParts';

/**
 * The models a shot can be made with, each with its price for one shot. The price is the catalog's, the one Create a
 * Video shows; the receipt's quote stays the price that is charged. With `choice` off only the default is listed.
 */
export function VideoModelChoice({ choice, value, onChoose }) {
  const { t, credits } = useVideoText();
  const { models } = useCatalog();
  const price = (id) => {
    const found = models.find((model) => model.id === id);
    return found ? <Money>{t('app.music.video.model.perShot', { price: credits(found.credits) })}</Money> : null;
  };
  const row = 'flex min-h-12 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border px-4 py-2 text-start text-sm';
  return (
    <>
      <p className="text-sm leading-6 text-vx-fg-body">{t('app.music.video.model.panel')}</p>
      <div role="group" aria-label={t('app.music.video.model.label')} className="mt-3 space-y-2">
        {choice ? MUSIC_VIDEO_MODELS.map((model) => (
          <button key={model.id} type="button" aria-pressed={value === model.id} onClick={() => onChoose(model.id)}
            className={`${row} border-vx-border-boost hover:border-vx-fg-muted focus-visible:outline-2 focus-visible:outline-vx-accent aria-pressed:border-vx-accent`}>
            <span className="font-bold text-vx-fg">{model.name}</span>{price(model.id)}
          </button>
        )) : <p className={`${row} border-vx-border`}><span className="font-bold text-vx-fg">{MUSIC_VIDEO_MODEL.name}</span>{price(MUSIC_VIDEO_MODEL.id)}</p>}
      </div>
    </>
  );
}
