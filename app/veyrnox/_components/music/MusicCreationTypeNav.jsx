'use client';

import Link from 'next/link';
import { useI18n } from '../../../../components/I18nProvider';
import { MusicCreateIcon } from './MusicCreateIcon';

const TYPES = [
  {
    key: 'track',
    href: '/app/music/create',
    labelKey: 'app.create.workflow.song.label',
    icon: 'song',
  },
  {
    key: 'music-video',
    href: '/app/music/videos/new',
    labelKey: 'app.music.video.new.title',
    icon: 'video',
  },
];

export function MusicCreationTypeNav({ active }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t('app.music.beat.shell.nav')} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-vx-border bg-vx-panel/70 p-1">
      <p className="sr-only">{t('app.music.beat.shell.nav')}</p>
      {TYPES.map((type) => {
        const selected = active === type.key;
        return (
          <Link
            key={type.key}
            href={type.href}
            aria-current={selected ? 'page' : undefined}
            className={`vx-press flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-bold ${selected ? 'bg-vx-panel-raised text-vx-fg ring-1 ring-inset ring-vx-border-boost' : 'text-vx-fg-muted hover:bg-vx-base hover:text-vx-fg'}`}
          >
            <MusicCreateIcon name={type.icon} className="h-4 w-4" />
            {t(type.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
