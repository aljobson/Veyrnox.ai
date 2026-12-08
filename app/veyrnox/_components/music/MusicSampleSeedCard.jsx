'use client';

import { useI18n } from '../../../../components/I18nProvider';
import { ControlPopover } from '../create/ControlPopover';
import { MusicCreateIcon } from './MusicCreateIcon';
import { isDefaultMusicSampleMix, normalizeMusicSampleMix } from '../../../../lib/musicDiscover.js';

export function MusicSampleSeedCard({ seed, mix: rawMix, onRemove }) {
  const { t } = useI18n();
  if (!seed) return null;
  const mix = normalizeMusicSampleMix(rawMix);
  const shaped = rawMix && !isDefaultMusicSampleMix(mix);
  return (
    <section aria-label="Attached beat seed" className="flex items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-xs">
      <MusicCreateIcon name="musicNote" />
      <div className="min-w-0 flex-1"><p className="truncate"><strong>{seed.title}</strong> · {Math.round(seed.bpm * mix.tempo)} BPM · {seed.musicalKey}</p><p>{seed.creator}{seed.license ? ` · ${seed.license}` : ''}</p></div>
      <ControlPopover icon="question" iconOnly alignEnd label={t('app.music.suno.creditDetails')} closeLabel={t('authGate.close')}>
        <div className="space-y-2 text-sm"><p>{seed.creator}{seed.license ? ` · ${seed.license}` : ''}</p>{seed.attribution ? <p>{seed.attribution}</p> : null}<p>{t('app.music.suno.seedPreviewNote')}</p>{shaped ? <p>{t('app.music.suno.seedMix', mix)}</p> : null}</div>
      </ControlPopover>
      <button type="button" onClick={onRemove} aria-label={`Remove ${seed.title} seed`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"><MusicCreateIcon name="close" /></button>
    </section>
  );
}
