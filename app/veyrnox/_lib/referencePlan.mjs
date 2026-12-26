const isPhoto = (item) => item.frames.length === 1 && item.frames[0] === item.file;
const stillsOf = (item) => (isPhoto(item) ? [item.file] : item.frames.filter((frame) => frame !== item.file));

const FIXED_BRIEFS = { frames: 'framesBrief', extend: 'extendBrief', restyle: 'restyleBrief' };

export function outputSizes(kind) {
  if (kind === 'video') return ['480p', '720p', '1080p', '4K'];
  return kind === 'image' ? ['1K', '2K', '4K'] : [];
}

// An export preference never sets the billable resolution. Only the in-memory
// handoff can supply the original files for finishing in the same tab.
export function finishPlan(model, params, media) {
  if (!model || !['image', 'video'].includes(model.kind)) return null;
  const sizes = params.getAll('saveSize');
  const target = sizes.length === 1 && outputSizes(model.kind).includes(sizes[0]) ? sizes[0] : '';
  const inputs = media?.images || (media?.image ? [media.image] : []);
  const finish = model.kind === 'video' && media?.finish;
  const valid = (finish?.mode === 'frames' && inputs.length === 2 && finish.files?.first === inputs[0] && finish.files?.last === inputs[1])
    || (finish?.mode === 'extend' && inputs.length === 1 && finish.files?.original instanceof Blob)
    || (finish?.mode === 'restyle' && inputs.length === 3 && finish.files?.soundtrack instanceof Blob);
  if (!target && !valid) return null;
  return { modelId: model.id, target, inputs,
    mode: valid ? finish.mode : model.kind, files: valid ? finish.files : {},
    lockEndpoints: valid && finish.mode === 'frames' };
}

export function currentFinish(plan, modelId, sources) {
  if (!plan || plan.modelId !== modelId) return null;
  if (plan.inputs.length && (plan.inputs.length !== sources.length ||
    plan.inputs.some((image, i) => sources[i]?.file !== image))) return null;
  return plan;
}

export function referencePlan(items, video, requested) {
  const list = Array.isArray(items) ? items : [];
  const defaultMode = video ? 'reference' : 'edit';
  const allPhotos = list.every(isPhoto);

  const modes = [defaultMode];
  if (video && list.length === 2 && allPhotos) modes.push('frames');
  if (video && list.length === 1 && !allPhotos) modes.push('extend', 'restyle');

  const mode = modes.includes(requested) ? requested : defaultMode;
  const stills = list.flatMap(stillsOf);
  const frames = mode === 'extend' ? stills.slice(-1) : stills;

  let files = {};
  if (mode === 'frames') files = { first: list[0].file, last: list[1].file };
  if (mode === 'extend') files = { original: list[0].file };
  if (mode === 'restyle') files = { soundtrack: list[0].file };

  let brief = FIXED_BRIEFS[mode];
  if (!brief) {
    if (mode === 'edit') brief = 'editBrief';
    else brief = allPhotos ? 'motionBrief' : 'clipBrief';
  }

  return { modes, mode, frames, files, brief, lockEndpoints: mode === 'frames' };
}
