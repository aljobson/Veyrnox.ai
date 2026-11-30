import { cancelMusicVideo } from '../../../../../../../lib/musicVideoApi.js';

/** Cancel and refund what was not sent (ADR-0381). */
export async function POST(request, context) { return cancelMusicVideo(request, context); }
