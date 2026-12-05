'use client';
import { useI18n } from '../../../../../components/I18nProvider';
import { BEAT_ACTIONS } from '../../../_lib/music/beat/beatActionLabels.mjs';
import { clipToMidi } from '../../../_lib/music/beat/beatMidiFile.mjs';
import { quantiseNotes } from '../../../_lib/music/beat/beatMidiOps.mjs';
import { button } from './beatStyles';

// Extra actions for a selected MIDI clip: tidy its timing, or take it out as a .mid file.
export default function BeatClipMenu({ region, doc, snap, edit, announce }) {
  const { t } = useI18n();
  const clip = doc.clips?.[region.clipId];
  if (!clip) return null;
  function exportMidi() {
    const bytes = clipToMidi(clip, doc.tempo.bpm, clip.name);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/midi' }));
    const link = document.createElement('a');
    link.href = url; link.download = `${(clip.name || 'clip').replace(/[^\w .-]+/g, '').trim() || 'clip'}.mid`;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce?.(t('app.music.beat.menu.midiExported'));
  }
  return <div className="flex flex-wrap gap-2" role="group" aria-label={t('app.music.beat.menu.clip')}>
    <button className={button} onClick={() => edit((d) => quantiseNotes(d, region.clipId, [], snap), { label: BEAT_ACTIONS.a46, regionId: region.id })}>{t('app.music.beat.menu.quantise')}</button>
    <button className={button} onClick={exportMidi}>{t('app.music.beat.menu.exportMidi')}</button>
  </div>;
}
