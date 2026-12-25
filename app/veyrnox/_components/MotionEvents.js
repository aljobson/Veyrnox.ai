'use client';
import { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';

import { buildReminder } from '../_lib/motionReminder.mjs';
import {
  CATEGORIES, EVENTS, editorLink, planEvents, posterFor, visibleEvents,
} from '../_lib/motionEvents.mjs';
import { eventsCopy } from '../../../lib/i18n/messages/motion/events.mjs';

const SELECTION_KEY = 'veyrnox-motion-event';
const ANCHOR = '#motion-events';
const ANCHOR_ID = 'motion-events';

const chip = 'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold transition-[border-color,scale] duration-150 ease-(--vx-ease-out) active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-vx-accent';
const chipOff = 'border-vx-border bg-vx-panel hover:border-vx-accent';
const chipOn = 'border-vx-accent bg-vx-accent text-vx-accent-ink';

export function useEventsCopy() {
  const { t, locale } = useI18n();
  const say = (key, vars) => tOr(t, 'app.explore.motion.events.' + key, eventsCopy[key], vars);
  return { say, locale };
}

function readSelection() {
  try {
    return window.sessionStorage.getItem(SELECTION_KEY);
  } catch {
    // Storage can be blocked in private windows; the browser still works without it.
    return null;
  }
}

function saveSelection(id) {
  try {
    window.sessionStorage.setItem(SELECTION_KEY, id);
  } catch {
    // Selection simply is not remembered when storage is blocked.
  }
}

function saveCalendarFile(filename, body) {
  const url = URL.createObjectURL(new Blob([body], { type: 'text/calendar;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function formatDay(date, locale) {
  return new Intl.DateTimeFormat(locale || undefined, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

function countdown(say, daysAway) {
  if (daysAway === 0) return say('today');
  if (daysAway === 1) return say('tomorrow');
  return say('inDays', { count: new Intl.NumberFormat().format(daysAway) });
}

function remind(say, event) {
  if (!event.occurrence) return;
  const link = `${window.location.origin}${editorLink(event.template)}`;
  saveCalendarFile(`veyrnox-ai-${event.id}-reminder.ics`, buildReminder({
    title: say('reminderTitle', { name: say("event." + event.id + ".name") }),
    description: say('reminderBody', { link }),
    eventDay: event.occurrence.iso,
  }));
}

function ChoiceGroup({ label, value, options, onChange, testPrefix }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          data-testid={`${testPrefix}-${id}`}
          onClick={() => onChange(id)}
          className={`${chip} ${value === id ? chipOn : chipOff}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function EventRow({ say, locale, event, selected, onSelect }) {
  const name = say("event." + event.id + ".name");
  const { occurrence } = event;
  return (
    <li className={`flex items-stretch gap-2 rounded-xl border bg-vx-panel ${selected ? 'border-vx-accent' : 'border-vx-border'}`}>
      <button
        type="button"
        aria-pressed={selected}
        data-testid={`motion-event-${event.id}`}
        onClick={() => onSelect(event.id)}
        className="min-h-11 grow rounded-xl px-3 py-2 text-start focus-visible:outline-2 focus-visible:outline-vx-accent"
      >
        <span className="block text-sm font-bold">{name}</span>
        <span className="block text-xs text-vx-fg-muted">
          {occurrence ? `${formatDay(occurrence.date, locale)} · ${countdown(say, occurrence.daysAway)}` : say('anytime')}
        </span>
      </button>
      {occurrence && (
        <button
          type="button"
          aria-label={say('remindLabel', { name })}
          data-testid={`motion-event-remind-${event.id}`}
          onClick={() => remind(say, event)}
          className="my-1 me-1 min-h-11 shrink-0 rounded-lg px-3 text-xs font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent"
        >
          {say('remind')}
        </button>
      )}
    </li>
  );
}

function EventPreview({ say, locale, event, headingId }) {
  const poster = posterFor(event.template);
  const name = say("event." + event.id + ".name");
  const { occurrence } = event;
  return (
    <div aria-live="polite" data-testid="motion-event-preview" className="overflow-hidden rounded-2xl border border-vx-border bg-vx-panel">
      <div className="relative aspect-video bg-vx-base">
        {poster && <img src={poster} alt="" width={640} height={360} loading="lazy" decoding="async" className="h-full w-full object-cover" />}
        <span className="pointer-events-none absolute start-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-white">Veyrnox.ai</span>
      </div>
      <div className="p-4">
        <h4 id={headingId} className="text-xs font-semibold uppercase tracking-wide text-vx-fg-muted">{say('previewTitle')}</h4>
        <p className="mt-1 text-lg font-bold">{name}</p>
        <p className="text-sm text-vx-fg-body">{say("event." + event.id + ".idea")}</p>
        <p className="mt-2 text-xs font-semibold text-vx-fg-muted">
          {occurrence ? `${formatDay(occurrence.date, locale)} · ${countdown(say, occurrence.daysAway)}` : say('anytimeNote')}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Link href={editorLink(event.template)} data-testid="motion-event-use" className="inline-flex min-h-11 items-center rounded-xl bg-vx-accent px-4 text-sm font-bold text-vx-accent-ink focus-visible:outline-2 focus-visible:outline-vx-accent">
            {say('use')}
          </Link>
          {occurrence && (
            <button
              type="button"
              aria-label={say('remindLabel', { name })}
              data-testid="motion-event-preview-remind"
              onClick={() => remind(say, event)}
              className="min-h-11 text-sm font-bold text-vx-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-vx-accent"
            >
              {say('remind')}
            </button>
          )}
        </div>
        {occurrence && <p className="mt-2 text-xs text-vx-fg-muted">{say('reminderNote')}</p>}
      </div>
    </div>
  );
}

export function MotionEvents() {
  const { say, locale } = useEventsCopy();
  const uid = useId();
  const [today, setToday] = useState(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('upcoming');
  const [category, setCategory] = useState('all');
  const [selectedId, setSelectedId] = useState('');

  // Today and the remembered selection are read after mount so server and client markup match.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const now = new Date();
      const stored = readSelection();
      const restored = stored && planEvents(EVENTS, now).find((event) => event.id === stored);
      setToday(now);
      if (restored) {
        setSelectedId(restored.id);
        setOpen(true);
        if (!visibleEvents([restored], { view: 'upcoming' }).length) setView('all');
      }
      if (window.location.hash === ANCHOR) setOpen(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const plan = useMemo(() => (today ? planEvents(EVENTS, today) : []), [today]);
  const list = visibleEvents(plan, { category, view });
  const previewed = list.find((event) => event.id === selectedId) || list[0] || null;

  function select(id) {
    setSelectedId(id);
    saveSelection(id);
  }

  return (
    <section id={ANCHOR_ID} aria-labelledby={`${uid}-title`} data-testid="motion-events" className="mt-6 scroll-mt-24 rounded-2xl border border-vx-border bg-vx-panel/40 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${uid}-title`} className="text-base font-bold">{say('eventsTitle')}</h3>
          <p className="mt-1 max-w-prose text-sm text-vx-fg-muted">{say('eventsBody')}</p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${uid}-panel`}
          data-testid="motion-events-toggle"
          onClick={() => setOpen((value) => !value)}
          className={`${chip} ${open ? chipOn : chipOff} font-bold`}
        >
          {open ? say('hide') : say('browse')}
        </button>
      </div>
      <div id={`${uid}-panel`} hidden={!open} className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-3">
          <ChoiceGroup label={say('viewLabel')} value={view} onChange={setView} testPrefix="motion-events-view"
            options={[['upcoming', say('view.upcoming')], ['all', say('view.all')]]} />
          <ChoiceGroup label={say('categoryLabel')} value={category} onChange={setCategory} testPrefix="motion-events-category"
            options={['all', ...CATEGORIES].map((id) => [id, say('cat.' + id)])} />
          {!today && <p className="text-sm text-vx-fg-muted">{say('pending')}</p>}
          {today && list.length === 0 && <p data-testid="motion-events-empty" className="text-sm text-vx-fg-muted">{say('empty')}</p>}
          {list.length > 0 && (
            <ul aria-label={say('listLabel')} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {list.map((event) => (
                <EventRow key={event.id} say={say} locale={locale} event={event} selected={previewed?.id === event.id} onSelect={select} />
              ))}
            </ul>
          )}
          <p className="text-xs text-vx-fg-muted">{say('dateNote')}</p>
        </div>
        {previewed && <EventPreview say={say} locale={locale} event={previewed} headingId={`${uid}-preview`} />}
      </div>
    </section>
  );
}
