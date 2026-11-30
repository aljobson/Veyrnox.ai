import { postMusicVideoRedoQuote } from '../../../../../../lib/musicVideoApi.js';

/** Screened quote to redo shots and the join (ADR-0381). */
export async function POST(request) { return postMusicVideoRedoQuote(request); }
