'use client';

import Link from 'next/link';
import { useI18n } from '../../../../components/I18nProvider';
import { VOICE_TYPES, visibleStudios } from '../../_lib/audioStudios.mjs';
import { useCatalog } from '../../_lib/useCatalog';

const TYPES = [
  {
    key: 'track',
    href: '/app/music/create',
    label: 'Full track',
  },
  {
    key: 'sound-effect',
    href: '/app/music/sounds',
    label: 'Sound effect',
  },
];

export function MusicCreationTypeNav({ active }) {
  const { t } = useI18n();
  const { models, live } = useCatalog();
  const voices = visibleStudios(VOICE_TYPES, models, live);
  return (
    <nav aria-label="Creation type" className="flex gap-1 overflow-x-auto p-0.5">
      <p className="sr-only">What are you creating?</p>
      {TYPES.map((type) => {
        const selected = active === type.key;
        return (
          <Link
            key={type.key}
            href={type.href}
            aria-current={selected ? 'page' : undefined}
            className={`vx-press flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl px-3 text-sm font-bold ${selected ? 'bg-vx-panel-raised text-vx-fg' : 'text-vx-fg-muted hover:bg-vx-panel hover:text-vx-fg'}`}
          >
            {type.label}
          </Link>
        );
      })}
      {voices.map((type) => (
        <Link key={type.key} href={type.href} className="vx-press flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl px-3 text-sm font-bold text-vx-fg-muted hover:bg-vx-panel hover:text-vx-fg">
          {t(`app.audio.${type.key}.title`)}
        </Link>
      ))}
    </nav>
  );
}
