'use client';
import { useSyncExternalStore } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { BEAT_ACTIONS } from '../../../_lib/music/beat/beatActionLabels.mjs';
import { upgradeBeatToV5 } from '../../../_lib/music/beat/beatDocument.mjs';
import { setRegionMute } from '../../../_lib/music/beat/beatRegionMute.mjs';
import { getBeatWriteVersion, subscribeBeatWrites } from '../../../_lib/music/beat/beatCompatibility.mjs';
import { button } from './beatStyles';

// ADR-0393: mute one clip. Hidden until version 5 writes are on (beatV5Writes), because older readers still play a muted clip.
export default function BeatClipMute({ region, edit }) {
  const { t } = useI18n();
  const writesV5 = useSyncExternalStore(subscribeBeatWrites, () => getBeatWriteVersion() === 5, () => false);
  if (!writesV5) return null;
  const muted = region.mute === true;
  return <button className={button} aria-pressed={muted}
    onClick={() => edit((d) => setRegionMute(d.version === 5 ? d : upgradeBeatToV5(d), region.id, !muted),
      { label: muted ? BEAT_ACTIONS.a62 : BEAT_ACTIONS.a61, regionId: region.id,
        message: t(muted ? 'app.music.beat.menu.clipUnmuted' : 'app.music.beat.menu.clipMuted') })}>
    {t(muted ? 'app.music.beat.menu.unmuteClip' : 'app.music.beat.menu.muteClip')}
  </button>;
}
