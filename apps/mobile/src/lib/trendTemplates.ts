import previews from '../../../../app/veyrnox/_lib/trendPreviews.json';
import { matchesTrend, trendModel } from '../../../../app/veyrnox/_lib/trends.js';
import { optionsFor } from './createOptions';
import { estimateCredits, kindOf, textInput, type CatalogModel } from './media';
import { motionPosterUrl, type MotionOffer, type MotionTemplate } from './motionTemplates';
import { templateParams } from './templateHandoff';

// The website's Trends (app/veyrnox/_lib/trendPreviews.json): a clip, and a draft of its words that starts from the person's
// photo. The draft is read from the server when it is opened, as on the website, so only its length is known here.
interface Preview {
    readonly id: string; readonly name: string; readonly tags: readonly string[]; readonly ratio: string; readonly aspect?: string;
    readonly playable?: boolean; readonly adapted?: boolean; readonly draftSeconds: number; readonly promptLength: number;
}
export interface Trend extends MotionTemplate, Pick<Preview, 'tags' | 'aspect' | 'adapted' | 'draftSeconds' | 'promptLength'> {}

const COLLECTION = 'Trends';
export const TRENDS: readonly Trend[] = (previews as readonly Preview[]).filter((item) => item.playable)
    .map(({ id, name, tags, ratio, aspect, adapted, draftSeconds, promptLength }) => ({
        id, name, tags, ratio, aspect, adapted, draftSeconds, promptLength,
        direction: name, group: COLLECTION, collection: COLLECTION, steps: [name], photos: 1, poster: `/trends/${id}.webp`, clip: `/trends/${id}.mp4`,
    }));
// The website's category filters, in its order, less the ones only a few trends carry.
export const TREND_TAGS = { new: 'presets.cat.NEW', 'featuring-you': 'trends.featuring-you', popular: 'presets.cat.POPULAR', christmas: 'presets.cat.CHRISTMAS', celebrations: 'trends.celebrations', movies: 'presets.cat.MOVIES', products: 'presets.cat.PRODUCTS', realistic: 'presets.cat.REALISTIC' } as const;

export const trendById = (id: string | undefined): Trend | null => TRENDS.find((item) => item.id === id) ?? null;
export function searchTrends(tag: string, query: string): readonly Trend[] {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return TRENDS.filter((item) => (!tag || item.tags.includes(tag)) && matchesTrend(item, words));
}

// The fields the website's rule reads (useCatalog.js), from the app's own catalog row.
function webModel(model: CatalogModel) {
    const input = textInput(model), aspects = optionsFor(model).aspects;
    return { id: model.id, kind: kindOf(model.modality), gated: model.gated, takesPrompt: input?.key === 'prompt', promptMax: input?.max ?? 0,
        durations: model.durations ?? [], aspects: aspects.length ? aspects : null, media: model.capabilities?.media };
}

/** The website's model for this trend, and what one video costs on it. Null when it cannot be made right now. */
export function trendOffer(item: Trend, catalog: readonly CatalogModel[]): MotionOffer | null {
    const chosen = trendModel(item, catalog.map(webModel)) as { id: string } | undefined | null;
    const model = chosen && catalog.find(({ id }) => id === chosen.id);
    if (!model) return null;
    const credits = estimateCredits(model, item.draftSeconds);
    return credits > 0 ? { model, duration: item.draftSeconds, credits, total: credits } : null;
}

export const trendPageHref = (item: Pick<Trend, 'id'>) => ({ pathname: '/templates/trend/[id]', params: { id: item.id } }) as const;

// Create with the draft's words, length and, when the model takes one, its shape. Nothing is made until the person presses Create there.
export function trendHref(item: Trend, { model }: Pick<MotionOffer, 'model'>, prompt: string) {
    return { pathname: '/create/[modelId]', params: {
        modelId: model.id, tmodel: model.id, prompt, duration: String(item.draftSeconds),
        ...(item.aspect && optionsFor(model).aspects.length ? { aspect: item.aspect } : {}),
        ...templateParams({ title: item.name, needs: null, posterUrl: motionPosterUrl(item), previewAspect: item.aspect ?? item.ratio, photos: item.photos }),
    } } as const;
}
