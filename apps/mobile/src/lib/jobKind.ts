import type { CatalogModel, Job, Kind } from './media';
import { internalModelId } from './publicModelIds';
import { audioHalf } from '../../../../lib/audioHalf.mjs';

// What a job made. The server sends the type of the stored file, so an old creation keeps its type after its model is
// retired. Then what the job itself says, then the live catalog, which lists only the models sold today.
export function jobKind(job: Pick<Job, 'model_id' | 'output_kind' | 'output_type' | 'music_video'>, kinds: ReadonlyMap<string, Kind>): Kind | undefined {
    if (job.music_video) return 'video';
    if (job.output_kind === 'image' || job.output_kind === 'video' || job.output_kind === 'audio') return job.output_kind;
    if (job.output_type === 'editor-render' || job.output_type === 'clip-edit') return 'video';
    // Jobs may still carry the public identifier after the catalog has translated its keys.
    return kinds.get(job.model_id) ?? (job.model_id ? kinds.get(internalModelId(job.model_id)) : undefined);
}

function liveModel<M extends Pick<CatalogModel, 'id'>>(job: Pick<Job, 'model_id'>, models: readonly M[]): M | undefined {
    const id = job.model_id && internalModelId(job.model_id);
    return models.find((m) => m.id === job.model_id || m.id === id);
}

// The model's readable name: the live catalog's, or the one the server sends for a retired model.
export function jobModelName(job: Pick<Job, 'model_id' | 'model_name'>, models: readonly Pick<CatalogModel, 'id' | 'name'>[]): string | undefined {
    return liveModel(job, models)?.name ?? (job.model_name || undefined);
}

// Which half of the audio a job is, with the live catalog's modality: a voice model's id need not say that it is one.
export function jobAudioHalf(job: Job, models: readonly CatalogModel[]): 'music' | 'sound' {
    return audioHalf(job, liveModel(job, models)?.modality);
}
