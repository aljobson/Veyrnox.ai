'use client';
import dynamic from 'next/dynamic';
import { useCinemaPreview } from '../social-cinema/preview.js';
import { useId, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';

import { buildReminder, dayStamp, motionLink } from '../_lib/motionReminder.mjs';
import { discoveryCopy } from '../../../lib/i18n/messages/motion/workshop.mjs';
import { CAMPAIGNS, editorLink, posterFor } from '../_lib/motionEvents.mjs';
import { MotionEvents, useEventsCopy } from './MotionEvents';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { HomeCollections } from './HomeCollections';
import { StudioHomeLinks } from './StudioHomeLinks';

// Goal collections the Templates page already understands (motionDiscovery.mjs `goals`).
const HomeShowcase = dynamic(()=>import('./StudioShelf.js'),{ssr:false});
const GOALS = ['viral', 'marketing', 'presenter', 'shop', 'design', 'business', 'season'];
// Each occasion opens the goal whose templates fit it best.
const OCCASIONS = [
  { id: 'launch', goal: 'marketing' },
  { id: 'sale', goal: 'shop' },
  { id: 'season', goal: 'season' },
  { id: 'talk', goal: 'presenter' },
  { id: 'event', goal: 'business' },
  { id: 'trend', goal: 'viral' },
];

const AGENT_MODEL_ID = 'video-agent';

function GoalLinks({ say }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label={say('goalsLabel')}>
      {GOALS.map((goal) => (
        <li key={goal}>
          <Link
            href={motionLink(goal)}
            data-testid={`motion-goal-${goal}`}
            className="inline-flex min-h-11 items-center rounded-full border border-vx-border bg-vx-panel px-4 text-sm font-semibold transition-[border-color,scale] duration-150 ease-(--vx-ease-out) hover:border-vx-accent active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-vx-accent"
          >
            {say('goal.'+goal)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function CampaignRow() {
  const { say } = useEventsCopy();
  return (
    <section aria-label={say('campaignsTitle')} className="mt-4">
      <h3 className="mb-2 text-sm font-semibold">{say('campaignsTitle')}</h3>
      <ul aria-label={say('campaignsLabel')} data-testid="motion-campaigns" className="flex snap-x gap-3 overflow-x-auto pb-2">
        {CAMPAIGNS.map((campaign) => {
          const poster = posterFor(campaign.template);
          return (
            <li key={campaign.id} className="w-48 shrink-0 snap-start overflow-hidden rounded-2xl border border-vx-border bg-vx-panel sm:w-56">
              {poster && <video controls muted playsInline preload="none" poster={poster}
                src={motionMedia(campaign.template)+'.mp4'} aria-label={say('campaign.'+campaign.id+'.name')}
                className="aspect-[4/5] w-full bg-black object-cover" />}
              <Link
                href={editorLink(campaign.template)}
                data-testid={`motion-campaign-${campaign.id}`}
                prefetch={false} className="block hover:text-vx-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vx-accent"
              >
                <span className="block p-3">
                  <span className="block text-xs font-semibold text-vx-accent">{say('kind.' + campaign.kind)}</span>
                  <span className="mt-0.5 block text-sm font-bold">{say("campaign." + campaign.id + ".name")}</span>
                  <span className="mt-1 block text-xs text-vx-fg-muted">{say("campaign." + campaign.id + ".idea")}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function EventPlanner({ say }) {
  const fieldId = useId();
  const [occasionId, setOccasionId] = useState(OCCASIONS[0].id);
  const [eventDay, setEventDay] = useState('');
  const occasion = OCCASIONS.find((entry) => entry.id === occasionId) || OCCASIONS[0];
  const occasionName = say('occasion.'+occasion.id);

  const today = dayStamp(new Date());
  const ready = /^\d{4}-\d{2}-\d{2}$/.test(eventDay) && eventDay.replaceAll('-', '') >= today;
  function download() {
    if (!ready) return;
    const link = `${window.location.origin}${motionLink(occasion.goal)}`;
    const body = buildReminder({
      title: say('reminderTitle', { occasion: occasionName }),
      description: say('reminderBody', { link }),
      eventDay,
    });
    const url = URL.createObjectURL(new Blob([body], { type: 'text/calendar;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `veyrnox-ai-${occasion.id}-reminder.ics`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-labelledby={`${fieldId}-title`} className="rounded-2xl border border-vx-border bg-vx-panel p-4">
      <h3 id={`${fieldId}-title`} className="text-base font-bold">{say('plannerTitle')}</h3>
      <p className="mt-1 text-sm text-vx-fg-muted">{say('plannerBody')}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label htmlFor={`${fieldId}-occasion`} className="text-xs font-semibold text-vx-fg-muted">
          {say('occasion')}
          <select
            id={`${fieldId}-occasion`}
            value={occasionId}
            onChange={(event) => setOccasionId(event.target.value)}
            className="mt-1 block min-h-11 rounded-xl border border-vx-border bg-vx-base px-3 text-sm text-vx-fg"
          >
            {OCCASIONS.map((entry) => <option key={entry.id} value={entry.id}>{say('occasion.'+entry.id)}</option>)}
          </select>
        </label>
        <label htmlFor={`${fieldId}-date`} className="text-xs font-semibold text-vx-fg-muted">
          {say('date')}
          <input
            id={`${fieldId}-date`}
            type="date" min={today.slice(0,4) + '-' + today.slice(4,6) + '-' + today.slice(6)} suppressHydrationWarning
            value={eventDay}
            onChange={(event) => setEventDay(event.target.value)}
            className="mt-1 block min-h-11 rounded-xl border border-vx-border bg-vx-base px-3 text-sm text-vx-fg"
          />
        </label>
        <button
          type="button"
          data-testid="motion-planner-download"
          disabled={!ready}
          onClick={download}
          className="min-h-11 rounded-xl bg-vx-accent px-4 text-sm font-bold text-vx-base focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-40"
        >
          {say('download')}
        </button>
        <Link href={motionLink(occasion.goal)} data-testid="motion-planner-open" className="inline-flex min-h-11 items-center text-sm font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent">
          {say('openMatching')}
        </Link>
      </div>
    </section>
  );
}

function AgentSpotlight({ say, agent, locale }) {
  const price = new Intl.NumberFormat(locale || undefined).format(agent.credits);
  return (
    <section aria-labelledby="motion-agent-title" className="rounded-2xl border border-vx-border bg-vx-panel p-4">
      <h3 id="motion-agent-title" className="text-base font-bold">{say('agentTitle')}</h3>
      <p className="mt-1 text-sm text-vx-fg-muted">{say('agentBody')}</p>
      <p data-testid="motion-agent-price" className="mt-2 text-xs font-semibold text-vx-fg-body">{say('agentPrice', { credits: price })}</p>
      <Link href="/app/video-agent" data-testid="motion-agent-open" className="mt-3 inline-flex min-h-11 items-center font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent">
        {say('agentOpen')}
      </Link>
    </section>
  );
}

export function MotionDiscoveryRail({ models = [], live = false }) {
  const { t, locale } = useI18n();
  const say = (key, vars) => tOr(t, 'app.explore.motion.' + key, discoveryCopy[key], vars);
  // The agent has no fallback catalog row, so it shows only once the live catalog lists it with a price.
  const profiles = useCinemaPreview();
  const agent = live ? models.find((model) => model.id === AGENT_MODEL_ID) : null;
  const showAgent = agent?.takesPlan && !agent.gated && Number.isSafeInteger(agent.credits) && agent.credits > 0;
  return (
    <section aria-labelledby="motion-rail-title" className="mb-10" data-testid="motion-discovery-rail">
      <h2 id="motion-rail-title" className="vx-display text-balance text-[24px] sm:text-[28px]">{say('title')}</h2>
      <StudioHomeLinks />
      <div className="mt-3"><GoalLinks say={say} /></div>
      <HomeShowcase models={models} live={live} />
      <CampaignRow />
      <HomeCollections />
      <details className="group mt-3">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-bold text-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent">
          {say('more')}
        </summary>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <EventPlanner say={say} />
          {showAgent && <AgentSpotlight say={say} agent={agent} locale={locale} />}
        </div>
        {profiles && <Link href="/social-cinema#profile-title" className="me-5 inline-flex min-h-11 items-center text-sm font-bold text-vx-accent underline">
          {say('joinProfile')}
        </Link>}
        <Link href="/social-cinema" data-testid="motion-cinema-link" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent">
          {say('cinema')}
        </Link>
      </details>
      <MotionEvents />
    </section>
  );
}
