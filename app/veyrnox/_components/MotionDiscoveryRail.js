'use client';
import { useId, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';

// Goal collections the Templates page already understands (motionDiscovery.mjs `goals`).
const GOALS = ['viral', 'marketing', 'presenter', 'shop', 'design', 'business', 'season'];
const GOAL_NAMES = {
  viral: 'Go viral', marketing: 'Marketing', presenter: 'Presenter', shop: 'Shop',
  design: 'Design', business: 'Business', season: 'Season',
};

// Each occasion opens the goal whose templates fit it best.
const OCCASIONS = [
  { id: 'launch', goal: 'marketing', name: 'Product launch' },
  { id: 'sale', goal: 'shop', name: 'Sale or promotion' },
  { id: 'season', goal: 'season', name: 'Holiday or season' },
  { id: 'talk', goal: 'presenter', name: 'Talk or announcement' },
  { id: 'event', goal: 'business', name: 'Business event' },
  { id: 'trend', goal: 'viral', name: 'Trend or challenge' },
];

const REMINDER_LEAD_DAYS = 7;
const AGENT_MODEL_ID = 'video-agent';
const pad = (n) => String(n).padStart(2, '0');

export function motionLink(goal) {
  return `/app/templates?collection=motion-all&goal=${encodeURIComponent(goal)}#motion-templates`;
}

// All-day dates need no time zone: both ends are local calendar days.
function dayStamp(date) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function parseDay(value) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function escapeText(text) {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function buildReminder({ title, description, eventDay, now = new Date() }) {
  const event = parseDay(eventDay);
  const lead = new Date(event.getFullYear(), event.getMonth(), event.getDate() - REMINDER_LEAD_DAYS);
  const remindOn = lead < new Date(now.getFullYear(), now.getMonth(), now.getDate()) ? event : lead;
  const end = new Date(remindOn.getFullYear(), remindOn.getMonth(), remindOn.getDate() + 1);
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Veyrnox.ai//Motion planner//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:motion-${dayStamp(event)}-${stamp}@veyrnox.ai`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${dayStamp(remindOn)}`,
    `DTEND;VALUE=DATE:${dayStamp(end)}`,
    `SUMMARY:${escapeText(title)}`,
    `DESCRIPTION:${escapeText(description)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n') + '\r\n';
}

function GoalLinks({ t }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label={tOr(t, 'app.explore.motion.goalsLabel', 'Motion template goals')}>
      {GOALS.map((goal) => (
        <li key={goal}>
          <Link
            href={motionLink(goal)}
            data-testid={`motion-goal-${goal}`}
            className="inline-flex min-h-11 items-center rounded-full border border-vx-border bg-vx-panel px-4 text-sm font-semibold transition-[border-color,scale] duration-150 ease-(--vx-ease-out) hover:border-vx-accent active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-vx-accent"
          >
            {tOr(t, `app.explore.motion.goal.${goal}`, GOAL_NAMES[goal])}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function EventPlanner({ t }) {
  const fieldId = useId();
  const [occasionId, setOccasionId] = useState(OCCASIONS[0].id);
  const [eventDay, setEventDay] = useState('');
  const occasion = OCCASIONS.find((entry) => entry.id === occasionId) || OCCASIONS[0];
  const occasionName = tOr(t, `app.explore.motion.occasion.${occasion.id}`, occasion.name);

  const today = dayStamp(new Date());
  const ready = /^\d{4}-\d{2}-\d{2}$/.test(eventDay) && eventDay.replaceAll('-', '') >= today;
  function download() {
    if (!ready) return;
    const link = `${window.location.origin}${motionLink(occasion.goal)}`;
    const body = buildReminder({
      title: tOr(t, 'app.explore.motion.reminderTitle', 'Make motion templates for {occasion}', { occasion: occasionName }),
      description: tOr(t, 'app.explore.motion.reminderBody', 'Find matching templates at {link}', { link }),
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
      <h3 id={`${fieldId}-title`} className="text-base font-bold">{tOr(t, 'app.explore.motion.plannerTitle', 'Plan around a date')}</h3>
      <p className="mt-1 text-sm text-vx-fg-muted">{tOr(t, 'app.explore.motion.plannerBody', 'Save a reminder for seven days before your event. For events less than a week away, the reminder falls on the event date.')}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label htmlFor={`${fieldId}-occasion`} className="text-xs font-semibold text-vx-fg-muted">
          {tOr(t, 'app.explore.motion.occasion', 'Occasion')}
          <select
            id={`${fieldId}-occasion`}
            value={occasionId}
            onChange={(event) => setOccasionId(event.target.value)}
            className="mt-1 block min-h-11 rounded-xl border border-vx-border bg-vx-base px-3 text-sm text-vx-fg"
          >
            {OCCASIONS.map((entry) => <option key={entry.id} value={entry.id}>{tOr(t, `app.explore.motion.occasion.${entry.id}`, entry.name)}</option>)}
          </select>
        </label>
        <label htmlFor={`${fieldId}-date`} className="text-xs font-semibold text-vx-fg-muted">
          {tOr(t, 'app.explore.motion.date', 'Date')}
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
          {tOr(t, 'app.explore.motion.download', 'Download reminder')}
        </button>
        <Link href={motionLink(occasion.goal)} data-testid="motion-planner-open" className="inline-flex min-h-11 items-center text-sm font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent">
          {tOr(t, 'app.explore.motion.openMatching', 'Open matching templates')}
        </Link>
      </div>
    </section>
  );
}

function AgentSpotlight({ t, agent, locale }) {
  const price = new Intl.NumberFormat(locale || undefined).format(agent.credits);
  return (
    <section aria-labelledby="motion-agent-title" className="rounded-2xl border border-vx-border bg-vx-panel p-4">
      <h3 id="motion-agent-title" className="text-base font-bold">{tOr(t, 'app.explore.motion.agentTitle', 'Let the video agent plan it')}</h3>
      <p className="mt-1 text-sm text-vx-fg-muted">{tOr(t, 'app.explore.motion.agentBody', 'Write a short brief and review the plan. You see the exact price before you approve.')}</p>
      <p data-testid="motion-agent-price" className="mt-2 text-xs font-semibold text-vx-fg-body">{tOr(t, 'app.explore.motion.agentPrice', 'Catalog price {credits} credits', { credits: price })}</p>
      <Link href="/app/video-agent" data-testid="motion-agent-open" className="mt-3 inline-flex min-h-11 items-center font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent">
        {tOr(t, 'app.explore.motion.agentOpen', 'Open the video agent')}
      </Link>
    </section>
  );
}

export function MotionDiscoveryRail({ models = [], live = false }) {
  const { t, locale } = useI18n();
  // The agent has no fallback catalog row, so it shows only once the live catalog lists it with a price.
  const agent = live ? models.find((model) => model.id === AGENT_MODEL_ID) : null;
  const showAgent = agent?.takesPlan && !agent.gated && Number.isSafeInteger(agent.credits) && agent.credits > 0;
  return (
    <section aria-labelledby="motion-rail-title" className="mb-10" data-testid="motion-discovery-rail">
      <h2 id="motion-rail-title" className="vx-display text-balance text-[24px] sm:text-[28px]">{tOr(t, 'app.explore.motion.title', 'Motion templates for your goal')}</h2>
      <div className="mt-3"><GoalLinks t={t} /></div>
      <details className="group mt-3">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-bold text-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent">
          {tOr(t, 'app.explore.motion.more', 'Plan ahead and more ways to start')}
        </summary>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <EventPlanner t={t} />
          {showAgent && <AgentSpotlight t={t} agent={agent} locale={locale} />}
        </div>
        <Link href="/social-cinema" data-testid="motion-cinema-link" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent">
          {tOr(t, 'app.explore.motion.cinema', 'Watch what creators published in Social Cinema')}
        </Link>
      </details>
    </section>
  );
}
