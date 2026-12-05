'use client';
import { BEAT_ACTIONS } from '../../../_lib/music/beat/beatActionLabels.mjs';
import { useI18n } from '../../../../../components/I18nProvider';
import { automationControl } from '../../../_lib/music/beat/beatMixControls.mjs';
import * as ops from '../../../_lib/music/beat/beatOps.mjs';
import { button } from './beatStyles';

// A card-per-track view of the same beat. Nothing here is stored separately: every control edits the
// track the Studio view edits, through the same ops, so the two views always agree.
const tone = { drums: 'from-vx-hue-rose/70 to-vx-hue-rose/30', audio: 'from-vx-hue-sky/70 to-vx-hue-sky/30', midi: 'from-vx-hue-iris/70 to-vx-hue-iris/30' };
const icon = { drums: 'M5 10h14v6c0 3-14 3-14 0z M5 10c0-3 14-3 14 0 M9 7l-2-4 M15 7l2-4', audio: 'M4 12h2l2-6 3 12 3-10 2 4h4', midi: 'M4 6h16v12H4z M8 6v7 M12 6v7 M16 6v7' };
const kindOf = (kind) => (kind === 'drums' || kind === 'midi' ? kind : 'audio');

function Layer({ track, doc, edit, selected, onSelect, recording }) {
  const { t } = useI18n();
  const gain = automationControl(track, 'gain', doc.view, recording);
  function field(op, value, label, key) {
    edit((d) => op(d, track.id, value), { liveMix: [ops.setTrackMute, ops.setTrackSolo, ops.setTrackGain].includes(op), label, trackId: track.id, key: key && `${track.id}:${key}` });
  }
  const pill = `${button} min-h-9 min-w-9 rounded-full px-0 py-1 text-xs`;
  return <li className="flex items-stretch gap-2">
    <div className="flex flex-col justify-center gap-2 rounded-full bg-vx-panel p-1.5">
      <button data-beat-live className={`${pill} ${track.mute ? 'bg-vx-accent text-vx-accent-ink' : ''}`} aria-label={t('app.music.beat.labels.l44', { p0: track.name })} aria-pressed={track.mute}
        onClick={() => field(ops.setTrackMute, !track.mute, `${track.mute ? 'unmute' : 'mute'} ${track.name}`)}>{t('app.music.beat.ui.m')}</button>
      <button data-beat-live className={`${pill} ${track.solo ? 'bg-vx-accent text-vx-accent-ink' : ''}`} aria-label={t('app.music.beat.labels.l45', { p0: track.name })} aria-pressed={track.solo}
        onClick={() => field(ops.setTrackSolo, !track.solo, `${track.solo ? 'unsolo' : 'solo'} ${track.name}`)}>{t('app.music.beat.ui.s.3')}</button>
    </div>
    <div className={`relative flex min-h-28 min-w-0 flex-1 items-center gap-4 overflow-hidden rounded-2xl bg-gradient-to-r p-4 text-vx-fg ${tone[track.kind] || tone.audio} ${selected ? 'ring-2 ring-vx-accent' : ''} ${track.mute ? 'opacity-60' : ''}`}>
      <span aria-hidden="true" className="grid size-16 shrink-0 place-items-center rounded-2xl bg-vx-base/50"><svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={icon[track.kind] || icon.audio} /></svg></span>
      <div className="min-w-0 flex-1">
        <button data-beat-read className="block max-w-full truncate text-start text-lg font-black uppercase tracking-wide focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent" aria-pressed={selected} onClick={onSelect}>{track.name}</button>
        <p className="text-sm text-vx-fg-body">{t(`app.music.beat.layers.kind.${kindOf(track.kind)}`)} · {track.regions.length}</p>
        <input data-beat-live className="mt-2 w-full max-w-xs accent-vx-accent focus-visible:outline-vx-accent" type="range" min="0" max="100" value={track.gain * 100} disabled={gain.disabled}
          aria-label={t('app.music.beat.labels.l7', { p0: track.name })} onChange={(e) => field(ops.setTrackGain, Number(e.target.value) / 100, BEAT_ACTIONS.a55, 'gain')} />
      </div>
    </div>
  </li>;
}

export default function BeatLayers({ doc, edit, editTrackId, setEditTrackId, ai, onAi, recording = false }) {
  const { t } = useI18n();
  const full = doc.tracks.length >= 16;
  const add = [button, 'inline-flex', 'items-center', 'gap-2'].join(' ');
  return <section aria-label={t('app.music.beat.layers.title')} className="mx-auto w-full max-w-4xl space-y-5 py-4">
    <header className="text-center"><h2 className="font-vx text-4xl font-black">{t('app.music.beat.layers.title')}</h2>
      <p className="mt-1 text-vx-fg-muted">{t('app.music.beat.layers.subtitle')}</p></header>
    <ul className="space-y-3">{doc.tracks.map((track) => <Layer key={track.id} track={track} doc={doc} edit={edit} recording={recording}
      selected={track.id === editTrackId} onSelect={() => setEditTrackId(track.id)} />)}</ul>
    <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-dashed border-vx-border/60 p-6">
      {ai?.generate && <button className={`${add} bg-vx-accent text-vx-accent-ink hover:bg-vx-accent-hover`} disabled={full} onClick={() => onAi({ op: 'generate' })}>{t('app.music.beat.ui.generate')}</button>}
      <button className={add} disabled={full} onClick={() => edit((d) => ops.addTrack(d, '808'), { label: BEAT_ACTIONS.a3 })}>{t('app.music.beat.ui.add.drum.track')}</button>
      <button className={add} disabled={full} onClick={() => edit((d) => ops.addAudioTrack(d), { label: BEAT_ACTIONS.a3 })}>{t('app.music.beat.ui.add.audio.track')}</button>
      {full && <p className="w-full text-center text-xs">{t('app.music.beat.ui.a.song.can.have.at.most.16.tracks')}</p>}
    </div>
  </section>;
}
