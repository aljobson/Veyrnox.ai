import { getMusicVideo } from '../../../../../../lib/musicVideoApi.js';

/** One music video of the caller (ADR-0381). */
export async function GET(request, context) { return getMusicVideo(request, context); }
