import { postMusicVideoSubmit } from '../../../../../../lib/musicVideoApi.js';

/** One press: every shot and the join, or nothing (ADR-0381). */
export async function POST(request) { return postMusicVideoSubmit(request); }
