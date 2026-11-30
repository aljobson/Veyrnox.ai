import { listMusicVideos } from '../../../../../lib/musicVideoApi.js';

/** The caller's music videos, newest first (ADR-0381). */
export async function GET(request) { return listMusicVideos(request); }
