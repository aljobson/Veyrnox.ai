import { getSavedTakeStrict, listSavedTakesInRange, listSavedTakesStrict, putSavedTake } from '../instrumentTakeDb.js';
export const BEAT_TAKE_BYTES = 1000000000;
// `meta` holds every take's small lifecycle row (no audio). Audio is loaded lazily per take
// into `audio` (review P9-002), so opening a beat never reads every recording on the device.
let meta = new Map(), audio = new Map(), partials = new Map(), hydrated, storageEpoch = 0;
let storage = {
  listState: () => listSavedTakesStrict('beatTakeState'), putState: (row, check) => putSavedTake('beatTakeState', row, check),
  get: id => getSavedTakeStrict('beatTakes', id), put: (row, check) => putSavedTake('beatTakes', row, check),
  listChunksFor: id => listSavedTakesInRange('beatTakeChunks', `${id}:`, `${id}:￿`), putChunk: (row, check) => putSavedTake('beatTakeChunks', row, check),
};
const listeners = new Set();
export const subscribeBeatTakes = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach(fn => fn());
const META_FIELDS = ['id', 'beatId', 'label', 'sampleRate', 'length', 'createdAt', 'state', 'pending'];
const metaOf = row => Object.fromEntries(META_FIELDS.filter(k => row[k] !== undefined).map(k => [k, k === 'length' ? row.length ?? row.samples.length : row[k]]));
/** Metadata plus samples when this take's audio is loaded. */
export function getBeatTake(id) {
  const m = meta.get(id);
  if (!m) return null;
  return audio.has(id) ? { ...m, samples: audio.get(id) } : { ...m };
}
export const beatTakes = () => [...meta.keys()].map(getBeatTake);
export const beatTakeBytes = () => [...meta.values()].reduce((n, m) => n + (m.length || 0) * 4, 0);
export function configureBeatTakeStorage(adapter) { storage = adapter; storageEpoch += 1; meta = new Map(); audio = new Map(); partials = new Map(); hydrated = null; }
export function hydrateBeatTakes() {
  const target = storage, epoch = storageEpoch;
  return hydrated ||= Promise.resolve(target.listState()).then(states => {
    if (target !== storage || epoch !== storageEpoch) return;
    for (const row of states || []) if (row?.id && row.sampleRate > 0 && row.length > 0 && !meta.has(row.id)) meta.set(row.id, metaOf(row));
    emit();
  }).catch(error => { if (target === storage && epoch === storageEpoch) hydrated = null; throw error; });
}
function assemble(chunks, length) {
  const samples = new Float32Array(length);
  for (const chunk of chunks) samples.set(chunk.samples.subarray(0, Math.max(0, length - chunk.offset)), chunk.offset);
  return samples;
}
/** Load one take's audio (a whole row, or its checkpoint chunks). Throws if the device store cannot be read. */
export async function loadBeatTake(id) {
  const target = storage, epoch = storageEpoch;
  await hydrateBeatTakes();
  if (target !== storage || epoch !== storageEpoch) return null;
  const m = meta.get(id);
  if (!m) return null;
  if (!audio.has(id)) {
    const row = await target.get(id);
    if (target !== storage || epoch !== storageEpoch) return null;
    if (row?.samples?.length) audio.set(id, row.samples.length === m.length ? row.samples : row.samples.subarray(0, m.length));
    else {
      const chunks = (await target.listChunksFor(id)).filter(c => c?.takeId === id && c.samples?.length);
      if (target !== storage || epoch !== storageEpoch) return null;
      if (!chunks.length) return null;
      audio.set(id, assemble(chunks, m.length));
    }
  }
  return getBeatTake(id);
}
let writes = Promise.resolve();
function write(work) { const result = writes.catch(() => {}).then(work); writes = result; return result; }
const saveError = () => new Error('Could not save recorded audio on this device. Keep this page open and try again.');
function checkSize(bytes) { if (bytes > BEAT_TAKE_BYTES) throw new Error('Recorded takes use 1 GB on this device. Free storage before recording.'); }
async function saveMeta(next, check = () => {}, target = storage, epoch = storageEpoch) {
  check();
  if (target !== storage || epoch !== storageEpoch) throw new Error('account_changed');
  if (!await target.putState(next, check)) throw saveError();
  check();
  if (target !== storage || epoch !== storageEpoch) throw new Error('account_changed');
  meta.set(next.id, next);
}
export function appendBeatTake(row, offset, check = () => {}) {
  const target = storage, epoch = storageEpoch;
  const assertSession = () => {
    if (target !== storage || epoch !== storageEpoch) throw new Error('account_changed');
    check();
  };
  return write(async () => {
    assertSession();
    await hydrateBeatTakes();
    assertSession();
    const old = meta.get(row.id)?.length || 0, length = Math.max(old, offset + row.samples.length);
    checkSize(beatTakeBytes() + (length - old) * 4);
    const { samples, ...rest } = row;
    if (!await target.putChunk({ ...rest, samples, id: `${row.id}:${offset}`, takeId: row.id, offset }, assertSession)) throw saveError();
    assertSession();
    partials.set(row.id, Math.max(partials.get(row.id) || 0, offset + samples.length));
    audio.delete(row.id);
    await saveMeta(metaOf({ ...rest, length, state: meta.get(row.id)?.state ?? row.state }), assertSession, target, epoch);
    return row;
  });
}
export function putBeatTake(row, check = () => {}) {
  const target = storage, epoch = storageEpoch;
  const assertSession = () => {
    if (target !== storage || epoch !== storageEpoch) throw new Error('account_changed');
    check();
  };
  return write(async () => {
    assertSession();
    await hydrateBeatTakes();
    assertSession();
    if (!(row.samples instanceof Float32Array) || !row.samples.length || !(row.sampleRate > 0)) throw new Error('The recorded take has no audio.');
    const previous = meta.get(row.id)?.length || 0;
    checkSize(beatTakeBytes() - previous * 4 + row.samples.byteLength);
    // A checkpointed take already has a durable prefix. Only append its suffix,
    // even on commit retry; never rewrite the prefix.
    const durable = partials.get(row.id) ?? (meta.has(row.id) && !audio.has(row.id) ? previous : null);
    let nextPartials = null;
    if (durable !== null && durable !== undefined) {
      if (row.samples.length > durable) {
        const { samples, ...rest } = row;
        if (!await target.putChunk({ ...rest, samples: samples.slice(durable), id: `${row.id}:${durable}`, takeId: row.id, offset: durable }, assertSession)) throw saveError();
        assertSession();
        nextPartials = row.samples.length;
      }
    } else {
      if (!await target.put(row, assertSession)) throw saveError();
      assertSession();
    }
    const nextMeta = metaOf({ ...row, length: row.samples.length, state: meta.get(row.id)?.state ?? row.state });
    await saveMeta(nextMeta, assertSession, target, epoch);
    assertSession();
    if (nextPartials !== null) partials.set(row.id, nextPartials);
    audio.set(row.id, row.samples); emit(); return row;
  });
}
export function documentHasTake(doc, row) {
  return doc?.id === row.beatId && Object.values(doc.assets || {}).some(a => a.source === 'take' && a.ref === row.id);
}
// Lifecycle changes rewrite only the small metadata row, never audio.
async function setState(id, state, target = storage, epoch = storageEpoch) {
  if (target !== storage || epoch !== storageEpoch) return;
  const current = meta.get(id);
  if (!current) return;
  await saveMeta({ ...current, state }, () => {}, target, epoch);
}
/** Retire pending takes that the locally saved document references (by beat id and immutable take id). */
export async function reconcileBeatTakes(saved) {
  const target = storage, epoch = storageEpoch;
  await hydrateBeatTakes();
  if (target !== storage || epoch !== storageEpoch) return;
  for (const row of [...meta.values()]) {
    if (target !== storage || epoch !== storageEpoch) return;
    if (row.state === 'pending' && documentHasTake(saved, row)) await setState(row.id, 'committed', target, epoch);
  }
}
/** Metadata of takes still awaiting recovery; load audio with loadBeatTake before committing. */
export const pendingBeatTakes = beatId => [...meta.values()].filter(row => row.beatId === beatId && row.state === 'pending').map(row => ({ ...row }));
export async function discardBeatTakes(ids) {
  if (!ids.length) return;
  const target = storage, epoch = storageEpoch;
  await hydrateBeatTakes();
  if (target !== storage || epoch !== storageEpoch) return;
  for (const id of ids) {
    if (target !== storage || epoch !== storageEpoch) return;
    if (meta.get(id)?.state === 'pending') await setState(id, 'discarded', target, epoch);
  }
}
/** Delete one take's sound and records for good. Only storage that can remove files does this; callers check that no song uses it. */
export function removeBeatTake(id, target, sameSession) {
  const from = target ?? storage;
  const epoch = from === storage ? storageEpoch : -1;
  return write(async () => {
    if (!from?.remove) return;
    const isSameSession = () => from === storage && epoch === storageEpoch && (!sameSession || sameSession());
    if (isSameSession() && hydrated) await hydrated.catch(() => {});
    await from.remove(id);
    if (!isSameSession()) return;
    const removedMeta = meta.delete(id), removedAudio = audio.delete(id), removedPartials = partials.delete(id);
    if (removedMeta || removedAudio || removedPartials) emit();
  });
}
