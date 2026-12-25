'use client';
import Link from 'next/link';
import { useId } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { homeLinksCopy } from '../../../lib/i18n/messages/motion/homeLinks.mjs';
import { communityCopy } from '../../../lib/i18n/messages/motion/community.mjs';
import { useEditorEnabled } from './EditorFlag';
import { useProjectsEnabled } from './ProjectsFlag';

// Every href is a route that exists in source. Editor and Projects follow the
// same server switches the Studio nav reads, so a closed area never gets a link.
// Social Cinema stays with the rail's own link, and Home's start cards already
// carry plain Create, Chat and Smart Cut.
const LINKS = [
  { id: 'createVideo', href: '/app/create?workflow=video' },
  { id: 'createImage', href: '/app/create?workflow=image' },
  { id: 'workflows', href: '/app/templates?tools=motion#motion-templates' },
  { id: 'tools', href: '/app/tools' },
  { id: 'editor', href: '/app/editor', flag: 'editor' },
  { id: 'projects', href: '/app/projects', flag: 'projects' },
  { id: 'templates', href: '/app/templates' },
  { id: 'events', href: '#motion-events', sameApp: true },
  { id: 'plans', href: '/pricing' },
  { id: 'guides', href: '/guides' },
];
// First and accented: the community entry is the way into Social Cinema.
const COMMUNITY = { id: 'community', href: '/social-cinema#community' };

const linkClass = 'inline-flex min-h-11 items-center rounded-full border border-vx-border bg-vx-panel px-4 text-sm font-semibold transition-[border-color,scale] duration-150 ease-(--vx-ease-out) hover:border-vx-accent active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-vx-accent';

export function StudioHomeLinks() {
  const { t } = useI18n();
  const titleId = useId();
  const editorEnabled = useEditorEnabled();
  const projectsEnabled = useProjectsEnabled();
  const open = { editor: editorEnabled, projects: projectsEnabled };
  const tr = key => tOr(t, 'app.explore.motion.community.' + key, communityCopy[key]);
  const say = (key) => tOr(t, 'app.explore.motion.home.' + key, homeLinksCopy[key]);
  return (
    <nav aria-labelledby={titleId} data-testid="home-quick-launch" className="mt-3">
      <p id={titleId} className="text-xs font-semibold text-vx-fg-muted">{say('title')}</p>
      <ul aria-label={say('label')} className="mt-2 flex flex-wrap gap-2">
        <li>
          <Link prefetch={false} href={COMMUNITY.href} data-testid="home-launch-community" className={`${linkClass} border-vx-accent bg-vx-accent/10 text-vx-accent`}>
            {tr('homeLink')}
          </Link>
        </li>
        {LINKS.filter((link) => !link.flag || open[link.flag]).map((link) => (
          <li key={link.id}>
            {link.sameApp
              ? <a href={link.href} data-testid={`home-launch-${link.id}`} className={linkClass}>{say(link.id)}</a>
              : <Link prefetch={false} href={link.href} data-testid={`home-launch-${link.id}`} className={linkClass}>{say(link.id)}</Link>}
          </li>
        ))}
      </ul>
    </nav>
  );
}
