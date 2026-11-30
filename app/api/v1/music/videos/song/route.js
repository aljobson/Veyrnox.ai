import { getMusicVideoSong } from '../../../../../../lib/musicVideoApi.js';

/** Measured length and lyrics of an eligible song (ADR-0381). */
export async function GET(request) { return getMusicVideoSong(request); }
