// Crun Kling O1 reference-to-video for template swaps only (docs.crun.ai/models/kling/o1-reference-to-video.json, read
// 2026-11-22). The public offer never reaches it: the private catalog row is chosen by swap admission. The adapter builds
// the request; `field` names here only document Crun's fields. Output length follows the base video, so no length is sent.
const DOCS = 'https://docs.crun.ai/models/kling/o1-reference-to-video.json';

export const KLING_O1_SWAP_CAPABILITY = Object.freeze({
    provider: 'crun', kind: 'video',
    inputs: { prompt: { type: 'string', max: 2500 } }, rename: {},
    media: {
        video: { field: 'reference_videos', required: true, minSeconds: 3, maxSeconds: 10, minSide: 700, maxSide: 2160, minFrameRate: 24, maxFrameRate: 60, verifiedAt: '2026-11-22', verification: DOCS },
        image: { field: 'reference_images', required: true, list: true, max: 5, minSide: 300, label: 'Reference pictures', verifiedAt: '2026-11-22', verification: DOCS, priceVerification: 'https://crun.ai/pricing' },
    },
    lengths: { field: 'duration', map: { 5: 5 } },
    fixed: { model: 'kling/o1-r2v', reference_video_type: 'base_video', resolution: '720p', aspect_ratio: 'auto', audio: false },
    assumes: {},
});

// `kling/o1-r2v-1080` is OUR endpoint name for the 1080p tier of Crun's `kling/o1-r2v` (135 Crun credits per 5 s, read from task 5c03181d, 2026-11-22).
export const KLING_O1_SWAP_1080_CAPABILITY = Object.freeze({
    ...KLING_O1_SWAP_CAPABILITY,
    fixed: Object.freeze({ ...KLING_O1_SWAP_CAPABILITY.fixed, resolution: '1080p' }),
});

// Kling v3 Omni takes the same swap request as O1 and edits the template clip in place (docs read 2026-12-17). Crun publishes
// no price for it with a reference video, so the cost in migration 0700 is an assumption until the first paid run.
const V3_DOCS = 'https://docs.crun.ai/models/kling/v3-omni-reference-to-video.json';
const readFrom = slot => Object.freeze({ ...slot, verifiedAt: '2026-12-17', verification: V3_DOCS });
export const KLING_V3_OMNI_SWAP_CAPABILITY = Object.freeze({
    ...KLING_O1_SWAP_CAPABILITY,
    media: Object.freeze({ video: readFrom(KLING_O1_SWAP_CAPABILITY.media.video), image: readFrom(KLING_O1_SWAP_CAPABILITY.media.image) }),
    fixed: Object.freeze({ ...KLING_O1_SWAP_CAPABILITY.fixed, model: 'kling/v3-omni-r2v' }),
});
