'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';
import { motionText } from '../_lib/motionText';
import { portraitOffer } from '../_lib/studioPortraits.mjs';
import { TemplatePhotoSlots } from './TemplatePhotoSlots';
import { TemplateGenerate } from './TemplateGenerate';
import { button, field } from './motionControls.js';

function PortraitInputs({ card, offer }) {
  const { t } = useI18n();
  const [photos, setPhotos] = useState(() => Array(card.slots.length).fill(null));
  const [busy, setBusy] = useState({});
  const [consent, setConsent] = useState(false);
  const [shape, setShape] = useState(card.aspect);
  const [resolution, setResolution] = useState(offer.initial.id);
  const { model, tiers, initial } = offer;
  const tier = tiers.find(item => item.id === resolution) || initial;
  const aspect = model.aspects.includes(shape) ? shape : card.aspect;
  const preset = { ...card, portraitTier: tier.id };
  return <div className="min-w-0">
    <h3 className="vx-display text-2xl">{card.name}</h3>
    <TemplatePhotoSlots count={card.slots.length} labels={card.slots} files={photos}
      onChange={(index, file) => {
        setConsent(false);
        setPhotos(previous => previous.map((old, i) => i === index ? file : old));
      }}
      onBusy={(index, value) => setBusy(previous => ({ ...previous, [index]: value }))} />
    <div className="mt-4 grid grid-cols-2 gap-3">
      <label className="min-w-0">{t('app.create.aspectHeading')}
        <select className={field} value={aspect} onChange={event => setShape(event.target.value)}>
          {model.aspects.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <label className="min-w-0">{t('app.create.resolutionHeading')}
        <select className={field} value={tier.id} onChange={event => setResolution(event.target.value)}>
          {tiers.map(item => <option key={item.id} value={item.id}>{item.label} · {item.price} cr</option>)}
        </select>
      </label>
    </div>
    <label className="mt-4 flex items-start gap-3 leading-6 text-vx-fg-body">
      <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}
        className="mt-1 size-5 shrink-0" />{t('app.templates.rightsConsent')}
    </label>
    <TemplateGenerate preset={preset} model={model} prompt={card.prompt} aspect={aspect} aspectOptions={model.aspects}
      unitCost={tier.price} photos={photos} requiredCount={card.slots.length}
      preparing={!consent || Object.values(busy).some(Boolean)} needsPhoto />
  </div>;
}

export function StudioPortrait({ card, catalog }) {
  const { t } = useI18n();
  const say = motionText(t);
  const [session, setSession] = useState(0);
  useEffect(() => {
    let owner = getStoredUserId();
    return onSessionChange(() => {
      if (owner === getStoredUserId()) return;
      owner = getStoredUserId();
      setSession(value => value + 1);
    });
  }, []);
  const offer = catalog.live && !catalog.loading && portraitOffer(card, catalog.models);
  return <section className="mt-5 grid gap-5 rounded-2xl border border-vx-border bg-vx-base p-4 text-sm md:grid-cols-2"
    data-testid="portrait-remix" aria-label={card.name}>
    <Image src={card.poster} alt={card.name} width={720} height={card.id === 'midnight-desktop' ? 960 : card.aspect === '9:16' ? 1280 : 720} unoptimized
      className="max-h-[min(60vh,36rem)] w-full rounded-xl object-contain" />
    {offer ? <PortraitInputs key={card.id + '-' + session} card={card} offer={offer} /> :
      <div role="status">{say(catalog.loading ? 'checking' : 'unpriced')}
        {!catalog.loading && <button type="button" className={button} onClick={catalog.reload}>{say('priceRetry')}</button>}
      </div>}
  </section>;
}
