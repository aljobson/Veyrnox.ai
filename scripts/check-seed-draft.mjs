// Offline only. Export a settings draft from Admin > Endpoints. Supply
// {prompt, assets: {images: [{url, alpha}], videos: [{url}], audios: [{url}]}}
// or {assets: {draft: {id, model, createdAt, resolution, draft, delivered}}}
// as JSON on stdin. Use only checked media. This checks settings and bindings,
// never retrieves files, places an order or prints prompt, task id or URLs.
// node scripts/check-seed-draft.mjs settings.json < bindings.json
import { readFileSync } from 'node:fs';
import { prepareSeedReview } from '../lib/seedReview.mjs';

try {
    if (process.argv.length !== 3) throw new Error();
    const { id, mode, values } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    const { prompt, assets } = JSON.parse(readFileSync(0, 'utf8'));
    const review = prepareSeedReview({ id, mode, values, prompt }, assets);
    if (review.ok) {
        console.log(JSON.stringify({ id, mode, fields: Object.keys(review.input).sort(), readyForReview: true }));
    } else {
        console.error('Check the draft or bindings (' + review.field + ').');
        process.exitCode = 1;
    }
} catch {
    console.error('Use node scripts/check-seed-draft.mjs settings.json < bindings.json');
    process.exitCode = 1;
}
