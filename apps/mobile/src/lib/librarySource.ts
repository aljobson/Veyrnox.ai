import type { SlotKind, SlotName } from './sources';
import { jobKind, jobModelName } from './jobKind';
import { kindMap } from './libraryView';
import type { CatalogModel, Job } from './media';
import { t } from './i18n';

// ADR-0190: a Library creation can be the file for a Create slot without being downloaded and uploaded again. The server
// takes `source_assets: [{asset_id, slot}]` (lib/generationSources.js) and checks ownership, kind and expiry itself;
// this only decides which of the person's creations to offer.

// Past its date the file is gone. No date means unknown, so it is offered and the server decides.
const isExpired = (j: Job, now: number): boolean => {
    const at = j.asset_expires_at ? Date.parse(j.asset_expires_at) : NaN;
    return Number.isFinite(at) && at <= now;
};

export interface LibraryChoice {
    readonly jobId: string;
    readonly name: string;
    readonly createdAt: string;
}

// Finished, stored, unheld, unexpired creations of the kind the slot needs. A job whose kind neither the server
// nor the catalog knows is not offered, except an Editor export or a Smart Cut render, which is always a video.
export function libraryChoices(jobs: readonly Job[], models: readonly CatalogModel[], kind: SlotKind, now: number = Date.now()): LibraryChoice[] {
    const kinds = kindMap(models);
    const out: LibraryChoice[] = [];
    for (const j of jobs) {
        if (jobKind(j, kinds) !== kind) continue;
        if (j.state !== 'succeeded' || !j.has_asset || j.held || isExpired(j, now)) continue;
        out.push({ jobId: j.job_id, name: j.label || jobModelName(j, models) || t(kind === 'video' ? 'handoff.editedVideo' : 'job.title'), createdAt: j.created_at });
    }
    return out;
}

export function toSourceAssets(assets: Partial<Record<SlotName, string>>, order: readonly SlotName[]): { assetId: string; slot: SlotName }[] {
    return order.flatMap((slot) => (assets[slot] ? [{ assetId: assets[slot] as string, slot }] : []));
}
