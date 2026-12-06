// Standard MIDI File (type 0) writer for one clip. Pure: notes in, bytes out.
// Beat notes are [startTick, lengthTicks, pitch, velocity] at 960 ticks per quarter note.
export const MIDI_PPQ = 960;

function varLen(value) {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) bytes.unshift((v & 0x7f) | 0x80);
  return bytes;
}
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const text = (s) => [...s].map((c) => c.charCodeAt(0) & 0x7f);

export function clipToMidi(clip, bpm, name = 'Clip') {
  const tempo = Math.round(60000000 / Math.max(20, Math.min(400, Number(bpm) || 120)));
  const events = [];
  for (const [start, length, pitch, velocity] of clip.notes || []) {
    const p = Math.max(0, Math.min(127, pitch)), v = Math.max(1, Math.min(127, velocity));
    events.push({ at: start, order: 1, bytes: [0x90, p, v] });
    events.push({ at: start + Math.max(1, length), order: 0, bytes: [0x80, p, 0] });
  }
  events.sort((a, b) => a.at - b.at || a.order - b.order);
  const label = text(String(name).slice(0, 40));
  const track = [0, 0xff, 0x03, label.length, ...label, 0, 0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255];
  let last = 0;
  for (const e of events) { track.push(...varLen(e.at - last), ...e.bytes); last = e.at; }
  track.push(...varLen(Math.max(0, clip.lengthTicks - last)), 0xff, 0x2f, 0);
  return Uint8Array.from([...text('MThd'), ...u32(6), 0, 0, 0, 1, (MIDI_PPQ >> 8) & 255, MIDI_PPQ & 255, ...text('MTrk'), ...u32(track.length), ...track]);
}
