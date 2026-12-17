'use client';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { splitLocalePath } from '../../../lib/i18n/locales.mjs';
import { usePathname } from 'next/navigation';
import { Icon } from '../_components/Icon';

const TABS = [
  { key: 'create',  href: '/m/create',  label: 'Create',  icon: 'sparkle' },
  { key: 'explore', href: '/m/explore', label: 'Explore', icon: 'compass' },
  { key: 'library', href: '/m/library', label: 'Library', icon: 'books' },
  { key: 'credits', href: '/m/credits', label: 'Credits', icon: 'coins' },
];

export function MobileTabs() {
  const { t: translate, href } = useI18n();
  const path = splitLocalePath(usePathname()).rest.replace(/^\/veyrnox/, '');
  return (
    <div className="shrink-0 border-t border-vx-border bg-vx-base pb-2 pt-2 px-3">
      <div className="flex justify-around">
        {TABS.map((t) => {
          const active = path.startsWith(t.href.replace(/^\/veyrnox/, ''));
          return (
            <Link
              key={t.key}
              href={href(t.href)}
              className={`flex flex-col items-center gap-1 min-w-14 py-1 ${
                active ? 'text-vx-fg' : 'text-vx-fg-muted'
              }`}
            >
              <Icon name={t.icon} size={20} className={active ? 'text-vx-accent' : ''} />
              <span className="text-xs font-semibold">{translate.label(t.label)}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function MobileJumps() {
  const { t: translate, href } = useI18n();
  const path = splitLocalePath(usePathname()).rest.replace(/^\/veyrnox/, '');
  const jumps = [
    { href: '/m/create',  label: 'Create' },
    { href: '/m/job',     label: 'Job' },
    { href: '/m/explore', label: 'Explore' },
    { href: '/m/library', label: 'Library' },
    { href: '/m/credits', label: 'Credits' },
  ];
  return (
    <div className="flex gap-1.5 flex-wrap justify-center py-4 px-3">
      {jumps.map((j) => {
        const active = path === j.href.replace(/^\/veyrnox/, '');
        return (
          <Link
            key={j.href}
            href={href(j.href)}
            className={`text-xs font-semibold px-3.5 py-2 rounded-full border ${
              active
                ? 'bg-vx-accent text-vx-accent-ink border-transparent'
                : 'border-vx-border text-vx-fg-muted'
            }`}
          >
            {j.label === 'Job' ? translate('mobile.job') : translate.label(j.label)}
          </Link>
        );
      })}
    </div>
  );
}
