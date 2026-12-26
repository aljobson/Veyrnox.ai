import { readMotion, shotPrompt } from './motionTemplates.mjs';
import { motionOffers, outputLength } from './motionDraft.js';
import { isUploadKey } from '../../../lib/uploadSource.js';
import { getStoredUserId } from '../../lib/authClient.js';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from './gateway.js';
import { markJobSettled, pushJobHistory } from './jobHistory.js';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const validKey = key => typeof key === 'string' && key.startsWith('vx-') && uuid.test(key.slice(3));
const storageKey = owner => 'vx:sequence:v1:' + owner;

export function planSequence(project, kind, offer, references = null, file = null) {
  return {
    ...(file ? { file } : {}),
    owner: getStoredUserId(), project, kind, model: offer.id, name: offer.name, references, aspect: offer.draft.aspect,
    seconds: offer.draft.durationSeconds || null, length: offer.length, credits: offer.credits,
    id: makeIdempotencyKey(), shots: project.scenes.map(() => ({ key: makeIdempotencyKey() })),
  };
}

export function planVersions(project,kind,offer,index,count,assetId,file) {
  if (!Number.isInteger(index) || !project.scenes[index] || !Number.isInteger(count) || count<1 || count>4) throw Error('versions');
  const plan = planSequence(project,kind,offer,assetId ? Array(count).fill(assetId) : null,file);
  return { ...plan, variantScene:index, shots:Array.from({length:count},()=>({key:makeIdempotencyKey()})) };
}

export function validShotCount(plan, project) {
  if (!Array.isArray(plan.shots)) return false;
  if (plan.variantScene === undefined) return plan.shots.length === project.scenes.length;
  return Number.isInteger(plan.variantScene) && plan.variantScene>=0 && plan.variantScene<project.scenes.length &&
    !plan.garment && plan.shots.length>=1 && plan.shots.length<=4;
}

// Session storage holds user text and job identities. Rebuild every request
// from the validated project. Never persist an asset URL or a charge approval.
export function savedSequence() {
  const owner = getStoredUserId();
  if (!owner) return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey(owner)));
    const project = readMotion(value?.project);
    if (!project || owner !== value.owner || !validKey(value.id) || !['video', 'image'].includes(value.kind)
      || typeof value.model !== 'string' || typeof value.name !== 'string'
      || !(value.length === null || typeof value.length === 'string')
      || !Number.isSafeInteger(value.credits) || value.credits < 1 || value.credits > 1000000
      || !(value.seconds === null || Number.isInteger(value.seconds))
      || value.file !== undefined
      || (value.upload !== undefined && (!isUploadKey(value.upload) || value.references !== null || value.garment !== undefined))
      || !(value.aspect === project.ratio || ((value.references || value.garment || value.upload) && value.aspect === null))
      || (value.garment !== undefined && (value.kind !== 'image' || value.references !== null
        || !Array.isArray(value.garment) || value.garment.length !== 2
        || !value.garment.every(ref => ref?.slot === 'image' && Object.keys(ref).length === 3 &&
          (ref.origin === 'asset' ? uuid.test(ref.asset_id) : ref.origin === 'upload' && isUploadKey(ref.key)))))
      || !validShotCount(value,project)
      || (value.references !== null && (!Array.isArray(value.references)
        || value.references.length !== value.shots.length || !value.references.every(id => uuid.test(id))))
      || !value.shots.every(shot => validKey(shot?.key) && (!shot.id || uuid.test(shot.id)))
      || new Set(value.shots.map(shot => shot.key)).size !== value.shots.length) return null;
    return { ...value, project, shots: value.shots.map(({ key, id, failed }) => ({ key, id, failed: !!failed })) };
  } catch { return null; }
}

export function currentPrice(plan, models) {
  const model = models.find(item=>item.id===plan.model);
  if (!model || !validShotCount(plan,plan.project)) return false;
  const duration = model.presentation?.fixedDurationLabel ? null : outputLength(model, plan.seconds);
  return plan.shots.every((_,i) => {
    const [offer] = motionOffers([model], plan.project, plan.variantScene ?? i, plan.kind,
      !!(plan.references || plan.garment || plan.upload || plan.file), !!plan.garment, duration);
    return !!offer && offer.credits===plan.credits && offer.draft.aspect===plan.aspect
      && (offer.draft.durationSeconds || null)===plan.seconds && offer.length===plan.length;
  });
}

function pause(signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); reject(new Error('stopped')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, 4000);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
}

// A read-only resume can poll an accepted job, but cannot start another.
// Save all keys before the first POST so an interrupted response is replayable.
export async function runSequence(plan, { signal, approved, update, replace, consent }) {
  if (plan.file || (plan.upload !== undefined && (!isUploadKey(plan.upload) || plan.references || plan.garment))) throw Error('source');
  const { project, model, owner, credits, seconds } = plan;
  const shots = plan.shots.map(shot => ({ ...shot }));
  const requireCurrent = () => {
    if (signal.aborted || !owner || owner !== getStoredUserId()) throw Error('stopped');
  };
  function save() {
    requireCurrent();
    const snapshot = { ...plan, shots: shots.map(({ key, id, failed }) => ({ key, id, failed })) };
    sessionStorage.setItem(storageKey(owner), JSON.stringify(snapshot));
    update({ ...plan, shots: shots.map(shot => ({ ...shot })) });
  }
  requireCurrent();
  const saved = savedSequence();
  if (saved && saved.id !== plan.id && !replace) throw Error('conflict');
  if (approved) save();
  for (const [i, shot] of shots.entries()) {
    requireCurrent();
    if (!shot.id) {
      if (!approved || ((plan.references || plan.garment || plan.upload) && !consent)) break;
      const prompt = shotPrompt(project, plan.variantScene ?? i, plan.kind, !!plan.garment);
      const sent = await gatewayFetch('/generations', {
        method: 'POST', signal, beforeSend: requireCurrent,
        body: JSON.stringify({
          model_id: model, idempotency_key: shot.key, max_charge_credits: credits,
          inputs: { prompt, ...(plan.aspect ? { aspect_ratio: plan.aspect } : {}), ...(seconds ? { duration_seconds: seconds } : {}) },
          ...(plan.references ? { source_assets: [{ slot: 'image', asset_id: plan.references[i] }], consent: true } : {}),
          ...(plan.upload ? { source_keys: [{ slot: 'image', key: plan.upload }], consent: true } : {}),
          ...(plan.garment ? { references: plan.garment, consent: true } : {}),
        }),
      });
      requireCurrent();
      if (!uuid.test(sent.job_id)) throw Error('unknown');
      shot.id = sent.job_id;
      shot.state = 'queued';
      save();
      pushJobHistory({ job_id: shot.id, idempotent: sent.idempotent, submitted_at: Date.now(),
        model_id: model, credits: sent.free_allowance ? 0 : credits, name: project.scenes[plan.variantScene ?? i].title,
        batch_id: plan.id, batch_size: shots.length, batch_index: i });
      notifyBalanceChanged();
    }
    if (shot.failed) break;
    if (shot.state === 'succeeded') continue;
    for (;;) {
      const result = await gatewayFetch('/jobs/' + shot.id, { signal, beforeSend: requireCurrent });
      requireCurrent();
      if (!['queued', 'running', 'succeeded', 'failed'].includes(result.state)) throw Error('unknown');
      shot.state = result.state;
      shot.failed = result.state === 'failed';
      save();
      if (shot.failed || shot.state === 'succeeded') {
        void markJobSettled(shot.id, result.state, result.error_code, result.credits, result.refunded);
        notifyBalanceChanged();
        break;
      }
      await pause(signal);
    }
    if (shot.failed) break;
  }
}
