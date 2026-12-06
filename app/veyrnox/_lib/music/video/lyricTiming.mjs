// Paid lyric timing for music video captions (ADR-0381 amendment, owner decision 2026-12-06): the whole song goes
// through the existing speech analysis (Scribe, Best Cut mode), charged once per song and reused from its cache.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The song's stored job: the list entry's job_id, else the job in its private audio path, else null. */
export function songJobId(picked) {
  if (typeof picked?.job_id === 'string' && UUID_RE.test(picked.job_id)) return picked.job_id;
  const fromPath = typeof picked?.audio_url === 'string' ? picked.audio_url.match(/^\/api\/v1\/jobs\/([0-9a-f-]{36})\//i) : null;
  return fromPath && UUID_RE.test(fromPath[1]) ? fromPath[1] : null;
}

/**
 * The price from a one-source preflight. A free first Best Cut is never spent on lyrics: the paid price is offered
 * instead, so the person's free edit stays for Best Cut. A song already timed is free.
 * @returns {{credits: number, cached: boolean} | null}
 */
export function lyricTimingOffer(body) {
  const clip = Array.isArray(body?.clips) && body.clips.length === 1 ? body.clips[0] : null;
  if (!clip) return null;
  if (clip.cached === true) return { credits: 0, cached: true };
  const credits = clip.free === true ? clip.paidCredits : clip.credits;
  return Number.isSafeInteger(credits) && credits > 0 ? { credits, cached: false } : null;
}

/** Words of the song analysis that fall wholly inside the part, in the aligner's milliseconds from the part start. */
export function partWords(analysis, startMs, lengthMs) {
  if (!Array.isArray(analysis?.chunks)) return [];
  const endMs = startMs + lengthMs;
  return analysis.chunks
    .map((chunk) => ({ text: chunk.text, startMs: Math.round(chunk.start * 1000), endMs: Math.round(chunk.end * 1000) }))
    .filter((word) => word.startMs >= startMs && word.endMs <= endMs)
    .map((word) => ({ text: word.text, startMs: word.startMs - startMs, endMs: word.endMs - startMs }));
}
