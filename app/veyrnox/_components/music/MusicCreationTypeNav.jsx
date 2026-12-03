'use client';

import Link from 'next/link';
import { useI18n } from '../../../../components/I18nProvider';
import { VOICE_TYPES, visibleStudios } from '../../_lib/audioStudios.mjs';
import { useCatalog } from '../../_lib/useCatalog';
import { MusicCreateIcon } from './MusicCreateIcon';

const TYPES = [
  {
    key: 'track',
    href: '/app/music/create',
    label: 'Full track',
    icon: 'song',
  },
  {
    key: 'music-video',
    href: '/app/music/videos/new',
    label: 'Music video',
    icon: 'video',
  },
  {
    key: 'sound-effect',
    href: '/app/music/sounds',
    label: 'Sound effect',
    icon: 'genre',
  },
];

export function MusicCreationTypeNav({ active }) {
  const { t } = useI18n();
  const { models, live } = useCatalog();
  const voices = visibleStudios(VOICE_TYPES, models, live);
  return (
    <nav aria-label="Creation type" className="flex gap-1 overflow-x-auto rounded-2xl border border-vx-border bg-vx-panel/70 p-1">
      <p className="sr-only">What are you creating?</p>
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
            {type.label}
          </Link>
        );
      })}
      {voices.map((type) => (
        <Link key={type.key} href={type.href} className="vx-press flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-bold text-vx-fg-muted hover:bg-vx-base hover:text-vx-fg">
          <MusicCreateIcon name="voice" className="h-4 w-4" />
          {t(`app.audio.${type.key}.title`)}
        </Link>
      ))}
    </nav>
  );
}
