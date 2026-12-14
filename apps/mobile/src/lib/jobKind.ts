import { t } from './i18n';
import type { CatalogModel, Job, Kind } from './media';

// What a job made. The server sends the type of the stored file, so an old creation keeps its type after its model is
// retired. Then what the job itself says, then the live catalog, which lists only the models sold today.
export function jobKind(job: Pick<Job, 'model_id' | 'output_kind' | 'output_type' | 'music_video'>, kinds: ReadonlyMap<string, Kind>): Kind | undefined {
    if (job.music_video) return 'video';
    if (job.output_kind === 'image' || job.output_kind === 'video' || job.output_kind === 'audio') return job.output_kind;
    return job.output_type === 'editor-render' || job.output_type === 'clip-edit' ? 'video' : kinds.get(job.model_id);
}

// The model's readable name: the live catalog's, or the one the server sends for a retired model. A vocal split has
// neither, only its id, so the app names it.
export const jobModelName = (job: Pick<Job, 'model_id' | 'model_name'>, models: readonly Pick<CatalogModel, 'id' | 'name'>[]): string | undefined =>
    job.model_id === 'mureka-stems-v3' ? t('musicActions.stems.title') : models.find((m) => m.id === job.model_id)?.name ?? (job.model_name || undefined);
