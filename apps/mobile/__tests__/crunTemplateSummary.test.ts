import { classifyCrunTemplateSubject, crunGuideKey, crunSubjectFilterOf, crunTemplatesForSubject, crunUploadShape, parseCrunTemplateCatalog, parseCrunTemplateSummary } from '../src/lib/crunTemplateSummary';

describe('CRUN template summary', () => {
    it('accepts the three live provider totals', () => {
        expect(parseCrunTemplateSummary({ total: 1088, providers: { kling: 226, seedance: 341, vidu: 521 } })).toEqual({
            total: 1088,
            providers: { kling: 226, seedance: 341, vidu: 521 },
        });
    });

    it.each([
        null,
        { total: -1, providers: {} },
        { total: 1088, providers: { kling: 226, seedance: 341 } },
        { total: 999, providers: { kling: 226, seedance: 341, vidu: 521 } },
    ])('rejects incomplete or invalid responses', (value) => {
        expect(parseCrunTemplateSummary(value)).toBeNull();
    });
});

// Wording below is copied from the live /api/template-catalog response (2026-12-16), typos included.
const kling = (id: string, types: string, extra: Record<string, unknown> = {}) => ({
    catalogId: `kling:1:1:${id}`, id, providerTemplateId: id, name: id, category: 'Quirk Lab',
    requirements: [{ label: 'Video Effect Name', value: id }, { label: 'Recommended Image Types', value: types }], ...extra,
});
const subjectOf = (provider: 'kling' | 'seedance' | 'vidu', item: Record<string, unknown>) =>
    parseCrunTemplateCatalog({ provider, total: 1, page: 1, pageSize: 50, templates: [item] })?.templates[0]?.subjectCategory;

describe('CRUN template subject', () => {
    it.each([
        ['wiggle_faces_pets', 'Single animal', 'Pet'],
        ['pet_press_conference', 'Single animal', 'Pet'],
        ['furry_birthday', 'Single animal', 'Pet'],
        ['pet_train', 'Single animal', 'Pet'],
        ['pet_burst', 'Single dog/Single cat', 'Pet'],
        ['pet_dance', 'Animals', 'Pet'],
    ])('Kling %s is pets only', (id, types, category) => {
        expect(subjectOf('kling', kling(id, types, { category }))).toBe('pet');
    });

    it('Kling person-and-animal pairs ask for one of each, in order', () => {
        expect(subjectOf('kling', kling('giant_pet_hug', 'One image of a person, one image of an animal', { category: 'Pet', minInputCount: 2, maxInputCount: 2 }))).toBe('person_and_pet');
        expect(subjectOf('kling', kling('pet_skateboard', 'first image is a photo of a person, and the second image is a photo of an animal', { category: 'Pet', minInputCount: 2, maxInputCount: 2 }))).toBe('person_and_pet');
    });

    it('Kling templates that accept either a person or an animal are not pets only', () => {
        expect(subjectOf('kling', kling('bottle_transform', 'Single person/Single animal', { category: 'Style Lab' }))).toBe('person_or_pet');
        expect(subjectOf('kling', kling('unique_firework', 'People/Animals', { category: 'Festival' }))).toBe('person_or_pet');
    });

    // Sample wording from the Verifier Pass 2 packet (fallback cases, not live template IDs).
    it('two photos of people or animals are alternatives, not a required person-then-pet pair (Verifier HIGH)', () => {
        expect(subjectOf('kling', kling('two_photo_mix', 'People/Animals', { category: 'Festival', minInputCount: 2, maxInputCount: 2 }))).toBe('person_or_pet');
        expect(subjectOf('kling', kling('two_photo_either', 'Single person/Single animal', { category: 'Pet', minInputCount: 2, maxInputCount: 2 }))).toBe('person_or_pet');
    });

    it('neutral nouns such as subject or character do not turn a pet template into a people one (Verifier MEDIUM)', () => {
        expect(subjectOf('kling', kling('solo_hop', 'Single animal subject', { category: 'Pet' }))).toBe('pet');
        expect(subjectOf('kling', kling('mascot_wave', 'Pet character', { category: 'Pet' }))).toBe('pet');
        expect(subjectOf('vidu', { catalogId: 'v:2', id: 'v2', providerTemplateId: 'v2', name: 'x', category: 'Funny', inputRequirement: 'Single animal subject' })).toBe('pet');
        // Without an animal word the same nouns still mean a person.
        expect(subjectOf('kling', kling('hero_pose', 'Single subject'))).toBe('person');
        expect(subjectOf('kling', kling('anime_me', 'Character portrait'))).toBe('person');
        expect(subjectOf('kling', kling('pup_star', 'Dog character', { category: 'Pet' }))).toBe('pet');
        expect(subjectOf('kling', kling('kitty_pose', 'Single cat subject', { category: 'Pet' }))).toBe('pet');
    });

    // Live Vidu wording (Mobile QA Pass 3, QA-P3-REG-01): characters or subjects listed next to animals mean people or pets.
    it.each([
        ['drive_ferrari', 'only supports single character and single pet'],
        ['drive_yacht', 'only supports a single character and a single pet'],
        ['grow_wings', 'supports single character and single pet'],
        ['balloon_flyaway', 'realistic style characters and animals'],
        ['claw_me', 'realistic style characters and animals with single, double, or multiple subjects'],
        ['paper_fall', 'realistic style characters with single, double, or multiple subjects, as well as animals'],
        ['covered_liquid_metal', 'single, double, multiple subjects, and animals'],
        ['break_glass', 'single or two subjects, including animals'],
        ['make_face', 'one, two, or multiple subjects, including animals'],
        ['paper_fall_360p', 'one, two, or multiple subjects, including animals'],
        ['nap_me_360p', 'Only supports single subject and animals'],
    ])('Vidu %s accepts people or pets, not pets only', (id, inputRequirement) => {
        expect(subjectOf('vidu', { catalogId: `vidu:${id}`, id, providerTemplateId: id, name: id, category: 'Funny', inputRequirement })).toBe('person_or_pet');
    });

    it('Kling people templates', () => {
        expect(subjectOf('kling', kling('magic_carpet_ride', 'Single person'))).toBe('person');
        expect(subjectOf('kling', kling('pet_lion_pro', 'Single person'))).toBe('person');
        expect(subjectOf('kling', kling('dance_duo', 'Two single-person photos with similar framing', { minInputCount: 2, maxInputCount: 2 }))).toBe('couple');
        expect(subjectOf('kling', kling('try_on', 'first picture is a portrait photo, and the second picture is a clothing photo'))).toBe('person');
    });

    it('Kling objects, products and places', () => {
        expect(subjectOf('kling', kling('drink', 'photo of one beverage'))).toBe('product');
        expect(subjectOf('kling', kling('tower', 'Building/Object (An error will be returned if a person is detected in the image)'))).toBe('product');
        expect(subjectOf('kling', kling('skyline', 'Buildings/Scenery'))).toBe('general');
        expect(subjectOf('kling', kling('zoom_out', 'People/Animals/Buildings/Objects'))).toBe('general');
    });

    it.each([
        ['PET', 'pet'],
        ['SINGLE_PERSON', 'person'],
        ['DOUBLE_PRESON', 'couple'],
        ['DOUBLE_PERSON', 'couple'],
        ['MULTI_PRESON', 'person'],
        ['NO_LIMIT', 'general'],
    ])('Seedance %s maps to %s', (inputRequirement, subject) => {
        expect(subjectOf('seedance', { catalogId: 's:1', id: '1', providerTemplateId: '1', name: 'x', category: 'BEGIN_END_FRAME', inputRequirement })).toBe(subject);
    });

    it.each([
        ['This feature only supports single pet', 'pet'],
        ['Only pet photos are supported', 'pet'],
        ['Only dual-pet photo supported', 'pet'],
        ['Supports single, double, or multiple pets.', 'pet'],
        ['Only single person and single pet supported', 'person_or_pet'],
        ['Supports single person, pet, two-person, or person-pet photos', 'person_or_pet'],
        ['Only single-person photos are supported', 'person'],
        ['Single person, dual-person, and multi-person supported', 'person'],
        ['Only two single photos (one female, one male) or a group photo of two people are supported', 'couple'],
        ['This feature only supports two persons', 'couple'],
        ['Only two single photos (one female, one male) or a double group photo are supported', 'couple'],
        ['Only supports images of a male and female pair', 'couple'],
        ['Only a single product is supported', 'product'],
        ['1 to 5 product images', 'product'],
        ['This effect only supports buildings', 'general'],
        ['This feature supports all subjects', 'general'],
    ])('Vidu "%s" is %s', (inputRequirement, subject) => {
        expect(subjectOf('vidu', { catalogId: 'v:1', id: 'v', providerTemplateId: 'v', name: 'x', category: 'Funny', inputRequirement })).toBe(subject);
    });

    it('falls back on the id and category when the catalog says nothing about subjects', () => {
        expect(classifyCrunTemplateSubject({ id: 'cute_pets', providerTemplateId: 'cute_pets', category: '', inputRequirement: null, requirements: [] })).toBe('pet');
        expect(classifyCrunTemplateSubject({ id: 'x', providerTemplateId: 'x', category: 'Pet', inputRequirement: null, requirements: [] })).toBe('pet');
        expect(classifyCrunTemplateSubject({ id: 'carpet_walk', providerTemplateId: 'carpet_walk', category: 'Festival', inputRequirement: null, requirements: [] })).toBe('general');
    });

    it('trusts a valid server subject and ignores an unknown one', () => {
        expect(subjectOf('kling', kling('bottle_transform', 'Single person/Single animal', { subjectCategory: 'pet' }))).toBe('pet');
        expect(subjectOf('kling', kling('wiggle_faces_pets', 'Single animal', { category: 'Pet', subjectCategory: 'dragon' }))).toBe('pet');
    });

    it('groups subjects into the five filter tabs', () => {
        expect(crunSubjectFilterOf('pet')).toBe('pets');
        expect(crunSubjectFilterOf('person')).toBe('people');
        expect(crunSubjectFilterOf('couple')).toBe('people');
        expect(crunSubjectFilterOf('person_and_pet')).toBe('personPet');
        expect(crunSubjectFilterOf('person_or_pet')).toBe('personPet');
        expect(crunSubjectFilterOf('product')).toBe('other');
        expect(crunSubjectFilterOf('general')).toBe('other');
    });

    it('filters loaded templates by tab without reordering them', () => {
        const list = (['pet', 'person', 'couple', 'person_and_pet', 'product', 'person_or_pet', 'general'] as const).map(subjectCategory => ({ catalogId: subjectCategory, subjectCategory }));
        expect(crunTemplatesForSubject(list, 'all')).toBe(list);
        expect(crunTemplatesForSubject(list, 'pets').map(item => item.catalogId)).toEqual(['pet']);
        expect(crunTemplatesForSubject(list, 'people').map(item => item.catalogId)).toEqual(['person', 'couple']);
        expect(crunTemplatesForSubject(list, 'personPet').map(item => item.catalogId)).toEqual(['person_and_pet', 'person_or_pet']);
        expect(crunTemplatesForSubject(list, 'other').map(item => item.catalogId)).toEqual(['product', 'general']);
    });
});

describe('CRUN upload-shape guidance', () => {
    it.each([
        [1, 1, 'single'], [0, 1, 'single'], [0, 0, 'single'],
        [2, 2, 'separate'], [2, 3, 'separate'], [2, 5, 'separate'], [3, 3, 'separate'],
        [1, 2, 'either'], [1, 5, 'either'], [0, 2, 'either'],
    ] as const)('min %i / max %i is %s', (min, max, shape) => {
        expect(crunUploadShape(min, max)).toBe(shape);
    });

    it.each([
        // Two-subject templates: one photo together, separate photos, or a choice.
        ['couple', 1, 1, 'crunTemplates.guide.couple'],
        ['couple', 2, 2, 'crunTemplates.guideSeparate.couple'],
        ['couple', 2, 3, 'crunTemplates.guideSeparate.couple'],
        ['couple', 1, 2, 'crunTemplates.guideEither.couple'],
        ['person_and_pet', 1, 1, 'crunTemplates.guide.person_and_pet'],
        ['person_and_pet', 2, 2, 'crunTemplates.guideSeparate.person_and_pet'],
        ['person_and_pet', 1, 2, 'crunTemplates.guideEither.person_and_pet'],
        // Single-subject templates: one photo, required extra photos, or optional extras.
        ['person', 1, 1, 'crunTemplates.guide.person'],
        ['person', 1, 2, 'crunTemplates.guideOptional.person'],
        ['person', 2, 2, 'crunTemplates.guideMulti.person'],
        ['person', 2, 5, 'crunTemplates.guideMulti.person'],
        ['person', 3, 3, 'crunTemplates.guideMulti.person'],
        ['pet', 1, 1, 'crunTemplates.guide.pet'],
        ['pet', 2, 2, 'crunTemplates.guideMulti.pet'],
        ['pet', 1, 3, 'crunTemplates.guideOptional.pet'],
        ['person_or_pet', 2, 2, 'crunTemplates.guideMulti.person_or_pet'],
        ['person_or_pet', 1, 2, 'crunTemplates.guideOptional.person_or_pet'],
        ['product', 2, 4, 'crunTemplates.guideMulti.product'],
        ['product', 1, 4, 'crunTemplates.guideOptional.product'],
        ['general', 1, 1, 'crunTemplates.guide.general'],
        ['general', 2, 2, 'crunTemplates.guideMulti.general'],
        ['general', 1, 3, 'crunTemplates.guideOptional.general'],
    ] as const)('%s %i-%i uses %s', (subject, min, max, key) => {
        expect(crunGuideKey(subject, min, max)).toBe(key);
    });
});
