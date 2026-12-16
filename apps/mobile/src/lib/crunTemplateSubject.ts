// Who a CRUN template is made for, so pet-only effects are never mistaken for people templates.
// The server sends `subjectCategory` once it is deployed; until then (and for any unknown value) the
// same answer is worked out here from the provider's own wording. Live wording includes typos such as
// Seedance's `DOUBLE_PRESON`, so both spellings are accepted.
export const CRUN_TEMPLATE_SUBJECTS = ['pet', 'person_and_pet', 'person', 'couple', 'person_or_pet', 'product', 'general'] as const;
export type CrunTemplateSubject = typeof CRUN_TEMPLATE_SUBJECTS[number];

export const CRUN_SUBJECT_FILTERS = ['all', 'people', 'pets', 'personPet', 'other'] as const;
export type CrunSubjectFilter = typeof CRUN_SUBJECT_FILTERS[number];

export interface CrunSubjectInput {
    readonly id: string;
    readonly providerTemplateId: string;
    readonly category: string;
    readonly inputRequirement: string | null;
    readonly requirements: readonly { readonly label: string; readonly value: string }[];
}

const SEEDANCE_CODES: Readonly<Record<string, CrunTemplateSubject>> = {
    PET: 'pet', SINGLE_PERSON: 'person', DOUBLE_PERSON: 'couple', DOUBLE_PRESON: 'couple',
    MULTI_PERSON: 'person', MULTI_PRESON: 'person', NO_LIMIT: 'general',
};
const SUBJECT_LABEL = /recommended image types|person count/i;
const PAIR = /one image of an? person,? (?:and )?one image of an? (?:animal|pet)|(?:first|1st) (?:image|picture) is an? (?:photo|picture) of an? person.{0,40}second (?:image|picture) is an? (?:photo|picture) of an? (?:animal|pet)/;
const ANY = /all subjects|without type restrictions|non-solid|all images/;
const ANIMAL = /\b(?:pets?|animals?|dogs?|cats?)\b/;
const HUMAN = /\b(?:person|persons|people|portraits?|females?|males?|man|woman|men|women|girls?|boys?|adults?|children|kids?|humans?|players?|multiplayers?|selfies?|couples?|family|group photos?)\b/;
// "Subject" and "character" name whoever is in the photo. An animal word right before one ("animal subject",
// "pet character") makes it an animal; any other subject or character, even listed next to animals, means a person.
const NEUTRAL = /\b(?:characters?|subjects?)\b/;
const ANIMAL_NEUTRAL = /\b(?:pets?|animals?|dogs?|cats?)[- ](?:characters?|subjects?)\b/g;
const OBJECT = /\b(?:products?|objects?|commodit(?:y|ies)|beverages?|drinks?|cars?|vehicles?|furniture|clothing|food|cream|bottles?)\b/;
const PLACE = /\b(?:buildings?|architecture|architectural|landscapes?|scenery|scenes?|sculptures?)\b/;
const TWO_SINGLES = /two single(?:-person)? photos/g;
const TWO = /\b(?:two|dual|double|2)[- ](?:person|persons|people|players?|portraits?|subjects?)\b|\btwo (?:people|persons)\b|one female, one male|double group photos?|male and female pair|\bcouples?\b|two single(?:-person)? photos/;
const SINGLE = /\bsingle\b|\bsolo\b|\bone person\b|\bindividual\b/;
const PET_ID = /(?:^|[_\s-])pets?(?:$|[_\s-])/i;

export function isCrunTemplateSubject(value: unknown): value is CrunTemplateSubject {
    return typeof value === 'string' && (CRUN_TEMPLATE_SUBJECTS as readonly string[]).includes(value);
}

function subjectText(template: CrunSubjectInput): string {
    return [template.inputRequirement, ...template.requirements.filter(part => SUBJECT_LABEL.test(part.label)).map(part => part.value)]
        .filter(Boolean).join(' ').toLowerCase().replace(/\([^)]*error[^)]*\)/g, ' ');
}

// A required person-plus-pet pair needs explicit pair wording; a photo count alone cannot tell a pair from alternatives.
function fromWording(text: string): CrunTemplateSubject | null {
    if (PAIR.test(text)) return 'person_and_pet';
    if (ANY.test(text)) return 'general';
    const animal = ANIMAL.test(text), thing = OBJECT.test(text), place = PLACE.test(text);
    const human = HUMAN.test(text) || NEUTRAL.test(text.replace(ANIMAL_NEUTRAL, ' '));
    if (animal && human) return thing || place ? 'general' : 'person_or_pet';
    if (animal) return thing || place ? 'general' : 'pet';
    if (human) return TWO.test(text) && !SINGLE.test(text.replace(TWO_SINGLES, ' ')) ? 'couple' : 'person';
    if (thing) return 'product';
    return place ? 'general' : null;
}

export function classifyCrunTemplateSubject(template: CrunSubjectInput): CrunTemplateSubject {
    const code = template.inputRequirement?.trim().toUpperCase() ?? '';
    if (SEEDANCE_CODES[code]) return SEEDANCE_CODES[code];
    const worded = fromWording(subjectText(template));
    if (worded) return worded;
    return /^pets?$/i.test(template.category.trim()) || PET_ID.test(template.id) || PET_ID.test(template.providerTemplateId) ? 'pet' : 'general';
}

export function crunSubjectFilterOf(subject: CrunTemplateSubject): Exclude<CrunSubjectFilter, 'all'> {
    if (subject === 'pet') return 'pets';
    if (subject === 'person' || subject === 'couple') return 'people';
    if (subject === 'person_and_pet' || subject === 'person_or_pet') return 'personPet';
    return 'other';
}

/** Templates for one filter tab, in their loaded order; 'all' returns the same list. */
export function crunTemplatesForSubject<T extends { readonly subjectCategory: CrunTemplateSubject }>(templates: readonly T[], filter: CrunSubjectFilter): readonly T[] {
    return filter === 'all' ? templates : templates.filter(template => crunSubjectFilterOf(template.subjectCategory) === filter);
}

/** How many photos the upload takes: one only, a fixed set of two or more, or one with optional extras (same rule as web). */
export type CrunUploadShape = 'single' | 'separate' | 'either';
export function crunUploadShape(min: number, max: number): CrunUploadShape {
    const low = Number.isInteger(min) && min > 0 ? min : 0;
    const high = Number.isInteger(max) && max > 0 ? max : 1;
    if (high <= 1) return 'single';
    return low >= 2 ? 'separate' : 'either';
}

type PairSubject = 'couple' | 'person_and_pet';
type SoloSubject = Exclude<CrunTemplateSubject, PairSubject>;
export type CrunGuideKey = `crunTemplates.guide.${CrunTemplateSubject}` | `crunTemplates.guideSeparate.${PairSubject}` | `crunTemplates.guideEither.${PairSubject}`
    | `crunTemplates.guideMulti.${SoloSubject}` | `crunTemplates.guideOptional.${SoloSubject}`;
const isPair = (subject: CrunTemplateSubject): subject is PairSubject => subject === 'couple' || subject === 'person_and_pet';

/**
 * Upload guidance that matches the photos the template accepts. Two-subject templates say one photo together,
 * separate photos, or either; single-subject templates say one photo, more than one photo, or one with optional extras.
 */
export function crunGuideKey(subject: CrunTemplateSubject, min: number, max: number): CrunGuideKey {
    const shape = crunUploadShape(min, max);
    if (shape === 'single') return `crunTemplates.guide.${subject}`;
    if (isPair(subject)) return shape === 'separate' ? `crunTemplates.guideSeparate.${subject}` : `crunTemplates.guideEither.${subject}`;
    return shape === 'separate' ? `crunTemplates.guideMulti.${subject}` : `crunTemplates.guideOptional.${subject}`;
}
