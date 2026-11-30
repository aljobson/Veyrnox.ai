import { postMusicVideoQuote } from '../../../../../../lib/musicVideoApi.js';

/** Screened quote for a new music video (ADR-0381). */
export async function POST(request) { return postMusicVideoQuote(request); }
