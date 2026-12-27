import { generationSlotKind, sourceList, setSlotSources } from './generationSourceSlots.mjs';
import { GENERATION_ASPECT_RATIOS } from './generationAspectRatios.js';
import { GENERATION_PROMPT_MAX } from './generationPromptLimits.js';
import { MAX_SLOT_FILES } from './multiReference.mjs';

export const CREATE_DRAFT_STORAGE = 'veyrnox_create_recovery_v1';
export const VEY_WORKSPACE_STORAGE = 'veyrnox_vey_workspace_v1';
const AGE = 86400000;
const REVISION = /^[A-Za-z0-9_-]{8,100}$/;
let revisionFallback = 0;
const text = (value, max = 2000) => typeof value === 'string' ? value.slice(0, max) : '';
const identifier = value => typeof value === 'string' && /^[\w-]{1,80}$/.test(value) ? value : null;
const strings = value => {
  const entries = Object.entries(value || {}).filter(([key, val]) => key.length < 80 && (typeof val === 'string' || typeof val === 'boolean' || (typeof val === 'number' && Number.isFinite(val)))).slice(0, 60);
  if (entries.some(([key, val]) => typeof val === 'string' && val.length > (key === 'prompt' ? GENERATION_PROMPT_MAX : 2000))) return null;
  return Object.fromEntries(entries);
};
const storageName = (base, owner) => `${base}:${owner}`;
function read(storage, base, owner, now) {
  try {
    const value = JSON.parse(storage.getItem(storageName(base, owner)));
    return value?.version === 1 && value.owner === owner && Number.isFinite(value.at) && value.at <= now + 60000 && now - value.at < AGE ? value : null;
  } catch { return null; }
}
export function cleanCreateDraft(value) {
  if (!value || typeof value.modelId !== 'string' || !/^[\w.-]{1,100}$/.test(value.modelId)) return null;
  if (typeof value.prompt === 'string' && value.prompt.length > GENERATION_PROMPT_MAX) return null;
  const audioDurations = strings(value.audioDurations), cinema = strings(value.cinema), character = strings(value.character);
  if (!audioDurations || !cinema || !character) return null;
  const sources = cleanDraftSources(value.sources);
  return {
    modelId: value.modelId, goal: ['image', 'video', 'audio', 'all'].includes(value.goal) ? value.goal : 'all',
    prompt: typeof value.prompt === 'string' ? value.prompt : null,
    duration: /^\d{1,3}s$/.test(value.duration) ? value.duration : '5s',
    aspect: GENERATION_ASPECT_RATIOS.includes(value.aspect) ? value.aspect : '16:9',
    count: Number.isInteger(value.count) && value.count >= 1 && value.count <= 4 ? value.count : 1,
    seed: text(value.seed, 40), negative: text(value.negative), voice: text(value.voice),
    audioDurations, cinemaOn: value.cinemaOn === true, cinema,
    characterOn: value.characterOn === true, character,
    sources,
    needsUpload: value.needsUpload === true || Object.entries(value.sources || {}).filter(([slot]) => generationSlotKind(slot)).some(([, source]) => sourceList(source).some(source => !!(source?.file || source?.sourceKey || source?.needsUpload))),
  };
}
function cleanDraftSources(sources) {
  let clean = {};
  for (const [slot, value] of Object.entries(sources || {})) {
    if (!generationSlotKind(slot)) continue;
    const files = [];
    let realSources = 0;
    for (const source of sourceList(value).slice(0, MAX_SLOT_FILES)) {
      const saved = identifier(source?.assetId)
        ? { assetId: source.assetId, label: text(source.label, 200) }
        : source?.file || source?.sourceKey || source?.needsUpload
          ? { needsUpload: true, label: text(source?.label, 200) } : {};
      files.push(saved);
      if (Object.keys(saved).length && ++realSources === 3) break;
    }
    while (files.length && !Object.keys(files.at(-1)).length) files.pop();
    clean = setSlotSources(clean, slot, files);
  }
  return clean;
}
export function readCreateDraft(storage, owner, now = Date.now()) {
  return cleanCreateDraft(read(storage, CREATE_DRAFT_STORAGE, owner, now));
}
export function readCreateDraftAt(storage, owner, now = Date.now()) {
  const value = read(storage, CREATE_DRAFT_STORAGE, owner, now);
  return cleanCreateDraft(value) ? value.at : null;
}
export function readCreateDraftRevision(storage, owner, now = Date.now()) {
  const value = read(storage, CREATE_DRAFT_STORAGE, owner, now);
  return cleanCreateDraft(value) && typeof value.revision === 'string' && REVISION.test(value.revision) ? value.revision : null;
}
function newDraftRevision() {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (typeof uuid === 'string' && REVISION.test(uuid)) return uuid;
    const values = new Uint32Array(4);
    globalThis.crypto?.getRandomValues?.(values);
    if (values.some(value => value !== 0)) return `r-${Array.from(values, value => value.toString(36)).join('-')}`;
  } catch { /* Use a non-secret uniqueness fallback below. */ }
  revisionFallback += 1;
  return `${Date.now().toString(36)}-${revisionFallback.toString(36)}-${Math.random().toString(36).slice(2)}`;
}
export function writeCreateDraft(storage, owner, draft, now = Date.now(), { preserveRevision = false } = {}) {
  const clean = cleanCreateDraft(draft);
  if (!clean) return false;
  const previous = read(storage, CREATE_DRAFT_STORAGE, owner, now);
  const previousClean = cleanCreateDraft(previous);
  // Passing the stored timestamp is the recovery hook's explicit stale-tab hold: settings may be saved locally,
  // but they remain the same protected tab copy until the user changes its words.
  const sameRevision = previousClean && (preserveRevision || JSON.stringify(previousClean) === JSON.stringify(clean))
    && typeof previous.revision === 'string' && REVISION.test(previous.revision) ? previous.revision : null;
  const revision = sameRevision || newDraftRevision();
  try { storage.setItem(storageName(CREATE_DRAFT_STORAGE, owner), JSON.stringify({ ...clean, version: 1, owner, at: now, ...(revision ? { revision } : {}) })); return true; }
  catch { return false; }
}
export async function reopenDraftSources(sources, fetchAsset) {
  let restored = {};
  const failed = [];
  for (const [slot, value] of Object.entries(sources)) {
    const files = await Promise.all(sourceList(value).map(async (source, index) => {
      if (!source.assetId) return source;
      try {
        const asset = await fetchAsset(`/jobs/${encodeURIComponent(source.assetId)}/asset`);
        if (!String(asset.mime_type).startsWith(`${generationSlotKind(slot)}/`) || !/^https?:\/\//.test(asset.url)) throw Error('invalid_source');
        return { assetId: source.assetId, previewUrl: asset.url, label: source.label || 'Restored Library source' };
      } catch { failed.push(`${slot}:${index}`); return { assetId: source.assetId, label: source.label || '', needsUpload: true }; }
    }));
    restored = setSlotSources(restored, slot, files);
  }
  return { restored, failed };
}
export function readVeyWorkspace(storage, owner, now = Date.now()) {
  const value = read(storage, VEY_WORKSPACE_STORAGE, owner, now);
  return { open: value?.open === true, chatting: value?.chatting === true };
}
export function writeVeyWorkspace(storage, owner, value, now = Date.now()) {
  try { storage.setItem(storageName(VEY_WORKSPACE_STORAGE, owner), JSON.stringify({ version: 1, owner, at: now, open: value.open === true, chatting: value.chatting === true })); } catch { /* Optional browser storage. */ }
}

// ADR-0340: the account copy of the draft (/api/v1/library-sync/draft). Only the words and settings the web and the phone
// both restore: no file, no Library source, no Cinema or Character panel, no consent, no idempotency key. Durations are
// whole seconds on the wire ("5s" here).
const SHARED_VERSION = 1;
export function toSharedDraft(value) {
  const clean = cleanCreateDraft(value);
  if (!clean || typeof clean.prompt !== 'string') return null;
  const seconds = /^(\d{1,3})s$/.exec(clean.duration);
  const shared = {
    v: SHARED_VERSION, modelId: clean.modelId, prompt: clean.prompt, duration: seconds ? Number(seconds[1]) : null,
    aspect: clean.aspect, count: clean.count, seed: clean.seed.slice(0, 10), negative: clean.negative, voice: clean.voice,
  };
  return shared.prompt.trim() || shared.seed || shared.negative.trim() || shared.voice.trim() ? shared : null;
}
export function fromSharedDraft(shared) {
  if (!shared || typeof shared !== 'object' || shared.v !== SHARED_VERSION) return null;
  return cleanCreateDraft({
    modelId: shared.modelId, prompt: shared.prompt,
    duration: Number.isInteger(shared.duration) ? `${shared.duration}s` : undefined, aspect: shared.aspect, count: shared.count,
    seed: shared.seed, negative: shared.negative, voice: shared.voice,
  });
}

// A restored placeholder for a local upload (or a Library source that could not reopen) still in the live form.
export const draftNeedsReattach = value => Object.values(value?.sources || {}).flatMap(sourceList).some(source => source?.needsUpload === true);

// A form with no words can still hold sources the account copy cannot represent.
export function hasCreateDraft(value) {
  return !!value && (!!toSharedDraft(value) || value.needsUpload === true || Object.keys(cleanDraftSources(value.sources)).length > 0);
}

const HOLD_STORAGE = 'veyrnox_create_account_hold_v1';
export function readDraftAccountHold(storage, owner) {
  try {
    const key = storageName(HOLD_STORAGE, owner);
    if (!readCreateDraft(storage, owner)) { storage.removeItem(key); return null; }
    const hold = JSON.parse(storage.getItem(key));
    if (hold?.owner !== owner || !(typeof hold.prompt === 'string' || hold.prompt === null)) return null;
    // A wait with no recorded base cannot say what the person changed, so it is dropped (none is written without one).
    if (hold.waitsForAccount && !hold.base?.goal) { storage.removeItem(key); return null; }
    return hold;
  } catch { return null; }
}
// `base` is the shared form the wait started from, so a change to settings or sources, not only the prompt, counts as an edit.
export function writeDraftAccountHold(storage, owner, prompt, { waitsForAccount = false, base = null } = {}) {
  try { storage.setItem(storageName(HOLD_STORAGE, owner), JSON.stringify({ owner, prompt, ...(waitsForAccount ? { waitsForAccount: true, ...(base ? { base } : {}) } : {}) })); } catch { /* Storage disabled. */ }
}
export function clearDraftAccountHold(storage, owner) {
  try { storage.removeItem(storageName(HOLD_STORAGE, owner)); } catch { /* Storage disabled. */ }
}

// One list of every field a draft holds, taken from the clean draft itself so a new field cannot be forgotten. The
// account copy (the shared form) carries only SHARED_DRAFT_FIELDS; everything else it cannot hold.
const CLEAN_KEYS = Object.keys(cleanCreateDraft({ modelId: 'x' }));
export const DRAFT_FIELDS = CLEAN_KEYS.filter(key => key !== 'needsUpload');
export const SHARED_DRAFT_FIELDS = Object.keys(toSharedDraft({ modelId: 'x', prompt: 'p' })).filter(key => key !== 'v');
// The value of a field as compared and shown: attached sources include the ones that need uploading again.
export function draftFieldValue(value, field) {
  const clean = cleanCreateDraft(value);
  if (!clean) return null;
  if (field === 'sources') return { sources: clean.sources, needsUpload: clean.needsUpload };
  return field === 'prompt' ? clean.prompt ?? '' : clean[field];
}
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Fields where this tab differs from the account copy: `differs` are fields the account copy holds, `notHeld` are
// non-default fields it cannot hold (using it would drop them).
// `untouched` is the form the wait started from when known: a setting the page filled in itself is not the person's.
export function compareDrafts(tab, account, untouched = null) {
  const differs = [], notHeld = [];
  const blank = untouched || { modelId: cleanCreateDraft(tab)?.modelId ?? 'x' };
  for (const field of DRAFT_FIELDS) {
    const mine = draftFieldValue(tab, field), theirs = draftFieldValue(account, field);
    if (sameValue(mine, theirs)) continue;
    if (SHARED_DRAFT_FIELDS.includes(field)) differs.push(field);
    else if (!sameValue(mine, draftFieldValue(blank, field))) notHeld.push(field);
  }
  return { differs, notHeld, same: !differs.length && !notHeld.length };
}
// Does this form hold anything other than a bare default? (The model is not counted.)
export const differsFromBlank = value => DRAFT_FIELDS.some(field => field !== 'modelId'
  && !sameValue(draftFieldValue(value, field), draftFieldValue({ modelId: cleanCreateDraft(value)?.modelId ?? 'x' }, field)));
