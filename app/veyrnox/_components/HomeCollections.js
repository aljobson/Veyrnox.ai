'use client';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { homeCollectionsCopy } from '../../../lib/i18n/messages/motion/homeLinks.mjs';
import { editorLink } from '../_lib/motionEvents.mjs';
import { remixMedia } from '../_lib/remixMedia.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';

// A fragment survives Back and reload without storing the visitor's searches or drafts.
const readHash = () => window.location.hash;
const serverHash = () => '';
function subscribe(update) {
  window.addEventListener('hashchange', update);
  window.addEventListener('popstate', update);
  return () => {
    window.removeEventListener('hashchange', update);
    window.removeEventListener('popstate', update);
  };
}

export function HomeCollections() {
  const { t } = useI18n();
  const hash = useSyncExternalStore(subscribe, readHash, serverHash);
  const { title, starter, groups } = homeCollectionsCopy;
  const active = groups.find(group => hash === '#studio-' + group.id) || groups[0];
  const say = (id, fallback) => tOr(t, 'app.explore.collections.' + id, fallback);
  const heading = say('title', title);
  return (
    <section aria-label={heading} data-testid="home-collections" className="mt-6">
      <h3 className="mb-3 text-lg font-bold">{heading}</h3>
      <nav aria-label={heading} className="mb-3 flex flex-wrap gap-2">
        {groups.map(({ id, label }) => (
          <a key={id} id={'studio-' + id} href={'#studio-' + id}
            aria-current={active.id === id ? 'location' : undefined}
            className="inline-flex min-h-11 scroll-mt-32 items-center rounded-full border border-vx-border px-4 text-sm font-semibold hover:border-vx-accent aria-[current=location]:border-vx-accent aria-[current=location]:text-vx-accent">
            {say(id, label)}
          </a>
        ))}
      </nav>
      <ul key={active.id} aria-label={say(active.id, active.label)} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {active.clips.map(([id, name, draft]) => {
          const media = motionMedia(id);
          const preview = draft && remixMedia(draft);
          const label = say(draft || id, name);
          const href = draft ? '/app/templates?studioCard=' + draft + '#motion-templates' : editorLink(id);
          return media && (
            <li key={id} className="overflow-hidden rounded-2xl border border-vx-border bg-vx-panel">
              <video muted playsInline controls preload="none" className="aspect-video w-full bg-black object-cover"
                aria-label={label} src={preview?.src || media + '.mp4'} poster={preview?.poster || media + '.jpg'} />
              <Link href={href} prefetch={false} className="block min-h-12 p-3 text-sm font-semibold hover:text-vx-accent">
                {label}
                {draft && <span className="block text-xs font-normal text-vx-fg-muted">{say('starter', starter)}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
