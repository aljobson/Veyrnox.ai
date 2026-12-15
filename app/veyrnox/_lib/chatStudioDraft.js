import { keepVideo } from './videoTransfer.js';
import { writeStudioDraft } from './landingDraft.js';

/** Stage one checked Chat draft for Create. Null means storage failed, so navigation must not happen. */
export function stageChatStudioDraft(storage, draft, oddlingHandoff = null, now = Date.now(), session = null) {
  const key = draft.videoFit ? crypto.randomUUID() : null;
  const target = key ? { setItem(_, value) {
    if (!keepVideo(session, key, value)) throw new Error('account_changed');
  } } : storage;
  const written = writeStudioDraft(target, {
    prompt: draft.prompt,
    model: draft.model,
    aspect: draft.aspect,
    ...(key ? { durationSeconds: draft.durationSeconds, videoFit: { ...draft.videoFit, key } } : {}),
    ...(oddlingHandoff ? { oddlingPicks: oddlingHandoff.picks } : {}),
  }, now);
  if (!written) return null;
  let destination = `/app/create?model=${encodeURIComponent(draft.model)}`;
  if (key) destination += '&videoFit=' + key;
  if (!oddlingHandoff) return destination;
  destination += '&oddling=1&passport=1';
  if (draft.kind === 'video' && draft.needs.includes('image') && oddlingHandoff.portraitId) {
    destination += `&oddlingPhoto=${encodeURIComponent(oddlingHandoff.portraitId)}`;
    if (oddlingHandoff.motionId) destination += `&motion=${encodeURIComponent(oddlingHandoff.motionId)}`;
  }
  return destination;
}
