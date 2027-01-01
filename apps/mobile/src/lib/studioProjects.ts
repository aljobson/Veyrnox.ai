import { requiresPhoto } from '../../../../app/veyrnox/_lib/commercialProjects.mjs';
import { motionMedia, projectFilmSeconds, remixMedia } from '../../../../app/veyrnox/_lib/motionMedia.mjs';
import { openProject, projects } from '../../../../app/veyrnox/_lib/motionProjects.mjs';
import { startMotion } from '../../../../app/veyrnox/_lib/motionTemplates.mjs';
import { NO_PHOTO_IDEAS } from '../../../../app/veyrnox/_lib/noPhotoIdeas.js';
import { directoryEntries, seriesList } from '../../../../app/veyrnox/_lib/projectKits.mjs';
import { illustrated } from '../../../../app/veyrnox/_lib/storyBooks.mjs';
import { studioCards, studioPhotoPoster, studioProject } from '../../../../app/veyrnox/_lib/studioCards.mjs';
import { portraits } from '../../../../app/veyrnox/_lib/studioPortraits.mjs';
import { skillProject, storySkills } from '../../../../app/veyrnox/_lib/storySkills.mjs';
import { motionById, type MotionTemplate, type StudioPlan } from './motionTemplates';

// The website's Studio collections (Templates > Collections): ready projects with their own subject and shots. The lists and the
// words are the website's own, so a project added there is in the next app build. Kept out of motionTemplates.ts because Home
// reads that file when the app opens, and these lists are large.
type Brief = { readonly key: string; readonly kind?: 'image' | 'video'; readonly preview?: string };
type Entry = { readonly token: string; readonly name: string; readonly project: StudioPlan; readonly brief: Brief | null; readonly template: MotionTemplate; readonly poster: string | null };
type Series = { readonly id: string; readonly name?: string; readonly items: readonly string[] };
type Draft = { readonly slug: string; readonly template: string; readonly subject: string };
type Card = { readonly id: string; readonly name: string; readonly group: string; readonly template: string; readonly kind: 'image' | 'video' };
type Idea = { readonly id: string; readonly model: string; readonly video: string; readonly poster: string; readonly prompt: string };
type Portrait = { readonly id: string; readonly name: string; readonly aspect: string; readonly slots: readonly string[]; readonly model: string; readonly poster: string; readonly prompt: string };
type Skill = { readonly id: string; readonly name: string };
export interface StudioGroup { readonly id: string; readonly name: string }

const FITTING = 'fitting';
const STORY_BASE = 'lost-map';
// The website names these two through its own text file, and the groups after them by where they sit in Studio.
const SERIES_NAMES: Readonly<Record<string, string>> = { placements: 'Ads by placement', plans: 'Story and motion plans' };
const CARD_GROUPS: Readonly<Record<string, string>> = { marks: 'Logos', panels: 'Presenter overlays', remixes: 'Video remixes' };
// The website names its no-photo ideas in its text file (app.noPhoto.idea.*) and makes them all in this shape.
const IDEA_NAMES: Readonly<Record<string, string>> = { 'lantern-boat': 'Lantern boat', 'cold-drink': 'Cold drink', 'talking-cat': 'Talking cat', 'cafe-chat': 'Café chat', 'product-ad': 'Product ad', teacher: 'Friendly teacher', singer: 'Singer' };
const IDEA_RATIO = '16:9';

// One picture or clip made with fixed words on one model.
function ready(id: string, name: string, collection: string, source: Pick<Idea, 'model' | 'prompt' | 'poster'>, over: Pick<MotionTemplate, 'ratio' | 'clip'> & Partial<MotionTemplate>): MotionTemplate {
    return { id, name, collection, direction: name, group: collection, steps: [source.prompt], prompt: source.prompt, model: source.model, poster: source.poster, ...over };
}

function build(id: string, name: string, collection: string, plan: StudioPlan, template: string, over: Partial<MotionTemplate> = {}): MotionTemplate {
    return { id, name, collection, direction: plan.subject, group: collection, ratio: plan.ratio, steps: plan.scenes.map((scene) => scene.step), project: plan, poster: `${motionMedia(template)}.jpg`, clip: `${motionMedia(template)}.mp4`, ...over };
}

function fromDirectory({ token, name, project, brief, template, poster }: Entry, collection: string): MotionTemplate | null {
    if (!brief) return motionById(template.id);
    return build(token, name, collection, project, brief.preview ?? template.id, {
        kind: brief.kind ?? 'video',
        ...(brief.key === FITTING ? { photos: 2 } : requiresPhoto(brief) ? { photos: 1 } : {}),
        ...(poster ? { poster, ...(poster.startsWith('/motion-previews/') ? {} : { clip: null }) } : {}),
    });
}

function buildLibrary() {
    const items = new Map<string, MotionTemplate>();
    const groups: (StudioGroup & { readonly items: readonly MotionTemplate[] })[] = [];
    const keep = (made: MotionTemplate): MotionTemplate => { const known = items.get(made.id) ?? made; items.set(made.id, known); return known; };
    const add = (id: string, name: string, list: readonly MotionTemplate[]) => { if (list.length) groups.push({ id, name, items: list.map(keep) }); };

    for (const series of seriesList as readonly Series[]) {
        const name = series.name ?? SERIES_NAMES[series.id] ?? series.id;
        add(series.id, name, (directoryEntries(series.id, '') as readonly Entry[]).flatMap((entry) => fromDirectory(entry, name) ?? []));
    }
    add('storytelling', 'Storytelling', (storySkills as readonly Skill[]).map((skill) => build(`story:${skill.id}`, skill.name, 'Storytelling', skillProject(skill), STORY_BASE)));
    add('ideas', 'No photo needed', (NO_PHOTO_IDEAS as readonly Idea[]).map((idea) => ready(`idea:${idea.id}`, IDEA_NAMES[idea.id] ?? idea.id, 'No photo needed', idea, { ratio: IDEA_RATIO, clip: idea.video })));
    add('photo-effects', 'Photo effects', (portraits as readonly Portrait[]).map((portrait) => ready(`portrait:${portrait.id}`, portrait.name, 'Photo effects', portrait, { ratio: portrait.aspect, clip: null, kind: 'image', photos: portrait.slots.length === 2 ? 2 : 1, slots: portrait.slots })));
    for (const [group, name] of Object.entries(CARD_GROUPS)) add(group, name, (studioCards as readonly Card[]).filter((card) => card.group === group).map((card) => {
        const remix = remixMedia(card.id) as { src: string; poster: string } | null;
        return build(`card:${card.id}`, card.name, name, studioProject(card), card.template, { kind: card.kind, ...(remix ? { poster: remix.poster, clip: remix.src } : { poster: studioPhotoPoster(card) ?? undefined }) });
    }));
    const titles = new Map((illustrated as readonly { slug: string; title: string }[]).map((book) => [book.slug, book.title]));
    add('more', 'More ideas', (projects as readonly Draft[]).filter((draft) => !items.has(`project:${draft.slug}`)).map((draft) =>
        build(`project:${draft.slug}`, titles.get(draft.slug) ?? draft.subject, 'More ideas', openProject(draft, startMotion(motionById(draft.template))), projectFilmSeconds(draft.slug) ? draft.slug : draft.template)));
    return { items, groups };
}

const library = buildLibrary();
export const STUDIO_PROJECTS: readonly MotionTemplate[] = [...library.items.values()];
export const STUDIO_GROUPS: readonly StudioGroup[] = library.groups.map(({ id, name }) => ({ id, name }));
const inGroup = new Map(library.groups.map((group) => [group.id, group.items]));

export const studioProjectById = (id: string | undefined): MotionTemplate | null => (id === undefined ? null : library.items.get(id) ?? null);

export function searchStudioProjects(group: string, query: string): readonly MotionTemplate[] {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = group ? inGroup.get(group) ?? [] : STUDIO_PROJECTS;
    return words.length ? list.filter((item) => { const text = [item.name, item.direction, item.collection].join(' ').toLowerCase(); return words.every((word) => text.includes(word)); }) : list;
}
