import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeCrunTemplateCatalog } from '../lib/crunTemplateCatalog.js';
import {
  CRUN_TEMPLATE_SUBJECTS,
  CRUN_TEMPLATE_SUBJECT_FILTERS,
  classifyCrunTemplateSubject,
  crunSubjectCopyKeys,
  crunSubjectFilterMatches,
  crunSubjectFromText,
} from '../lib/crunTemplateSubject.js';
import appEnglish from '../lib/i18n/messages/app/en.mjs';

// Provider rows below copy the live CRUN catalogue wording (December 2026) so a wording change shows up here.
const kling = (key, category, recommended, extra = {}) => ({
  key, name: key, category, credit: 100, info: [{ labels: ['Resolution', 'Recommended Image Types'], values: ['1080p', recommended] }], ...extra,
});
const klingSubjects = templates => Object.fromEntries(normalizeCrunTemplateCatalog('kling', { code: 200, data: { total: templates.length, templates } }, 1, 50)
  .templates.map(item => [item.id, item.subjectCategory]));

test('Kling pet-only effects, including Wiggle Faces, are classified as pet', () => {
  assert.deepEqual(klingSubjects([
    kling('wiggle_faces_pets', 'Pet', 'Single animal'),
    kling('pet_press_conference', 'Pet', 'Single animal'),
    kling('furry_birthday', 'Pet', 'Single animal'),
    kling('pet_train', 'Pet', 'Single animal'),
    kling('pet_dance', 'Pet', 'Animals'),
    kling('pet_burst', 'Pet', 'Single dog/Single cat'),
    kling('martial_meow', 'AI Dance', 'Single animal'),
  ]), {
    wiggle_faces_pets: 'pet', pet_press_conference: 'pet', furry_birthday: 'pet', pet_train: 'pet',
    pet_dance: 'pet', pet_burst: 'pet', martial_meow: 'pet',
  });
});

test('Kling mixed, couple, person, product and general effects get their own subject', () => {
  assert.deepEqual(klingSubjects([
    kling('giant_pet_hug', 'Pet', 'One image of a person, one image of an animal'),
    kling('pet_skateboard', 'Pet', 'first image is a photo of a person, and the second image is a photo of an animal'),
    kling('bottle_transform', 'Style Lab', 'Single person/Single animal'),
    kling('perler_beads', 'Style Lab', 'People/Animals'),
    kling('two_hug', 'Festival', 'Two single-person photos with similar framing'),
    kling('dance_one', 'AI Dance', 'Single person, vertical image recommended'),
    kling('gender_swap', 'Morph Me', 'Single person  (An error will be returned if no person is detected or gender inferred)'),
    kling('try_on', 'E-commerce & Ad', 'first picture is a portrait photo, and the second picture is a clothing photo'),
    kling('drink_splash', 'E-commerce & Ad', 'photo of one beverage'),
    kling('house_fold', 'Quirk Lab', 'Building/Object (An error will be returned if a person is detected in the image)'),
    kling('zoom_out', 'Shot Language', 'People/Animals/Buildings/Objects'),
  ]), {
    giant_pet_hug: 'person_and_pet', pet_skateboard: 'person_and_pet', bottle_transform: 'person_or_pet', perler_beads: 'person_or_pet',
    two_hug: 'couple', dance_one: 'person', gender_swap: 'person', try_on: 'person', drink_splash: 'product', house_fold: 'general',
    zoom_out: 'general',
  });
});

test('the explicit image requirement wins over a pet-looking id, and the id or category is the fallback', () => {
  assert.equal(classifyCrunTemplateSubject('kling', { id: 'pet_lion_pro', category: 'Quirk Lab', requirements: [{ label: 'Recommended Image Types', value: 'Single person' }] }), 'person');
  assert.equal(classifyCrunTemplateSubject('kling', { id: 'wiggle_faces_pets', category: 'Quirk Lab', requirements: [] }), 'pet');
  assert.equal(classifyCrunTemplateSubject('kling', { id: 'pet_new_trick', category: 'Quirk Lab' }), 'pet');
  assert.equal(classifyCrunTemplateSubject('kling', { id: 'unknown', category: 'Pet' }), 'pet');
  assert.equal(classifyCrunTemplateSubject('vidu', { id: 'pet_send', category: 'Funny', inputRequirement: null }), 'pet');
  assert.equal(classifyCrunTemplateSubject('vidu', { id: 'shine', category: 'E- commerce', inputRequirement: 'Only single-subject input is supported.' }), 'product');
  assert.equal(classifyCrunTemplateSubject('kling', { id: 'petal_fall', category: 'Festival' }), 'general', 'petal is not a pet');
  assert.equal(classifyCrunTemplateSubject('unknown', {}), 'general');
});

test('Seedance input requirements map to subjects, including the provider spelling PRESON', () => {
  const catalog = normalizeCrunTemplateCatalog('seedance', { code: 200, data: { total: 7, templates: [
    ['PET', 'pet'], ['SINGLE_PERSON', 'person'], ['DOUBLE_PRESON', 'couple'], ['DOUBLE_PERSON', 'couple'],
    ['MULTI_PRESON', 'person'], ['NO_LIMIT', 'general'], [null, 'general'],
  ].map(([InputRequirement], index) => ({ TemplateId: `t${index}`, Title_en: `T${index}`, InputRequirement, InputNum: 1 })) } }, 1, 50);
  assert.deepEqual(catalog.templates.map(item => item.subjectCategory), ['pet', 'person', 'couple', 'couple', 'person', 'general', 'general']);
});

test('Vidu person_count wording is classified without guessing pets from people', () => {
  const cases = {
    'This feature only supports single pet': 'pet',
    'Only dual-pet photo supported': 'pet',
    'Supports single, double, or multiple pets.': 'pet',
    'Only single person photos are supported': 'person',
    'This game mode is for female players only.': 'person',
    'Supports single person photos or double person group photos': 'person',
    'Supports two-person or three-person group photos': 'person',
    'Only two single photos (one female, one male) or a two-person group photo are supported': 'couple',
    'Only supports images of a male and female pair': 'couple',
    'Supports 2 people': 'couple',
    'Only single person and single pet supported': 'person_or_pet',
    'Supports 1–2 people or pets, real and animated': 'person_or_pet',
    'Supports single or two subjects, including animals': 'person_or_pet',
    'This feature supports single person, 2D characters, and pets': 'person_or_pet',
    'Only a single product is supported': 'product',
    'Only a single facial cream is supported': 'product',
    'This effect only supports buildings': 'general',
    'This feature supports single pet, multiple pets, buildings, sculptures, and landscape photos with three-dimensional structures': 'general',
    'Only supports single objects (cars, electric vehicles, buildings, furniture), single animals, or individual human subjects': 'general',
  };
  for (const [text, subject] of Object.entries(cases)) {
    assert.equal(classifyCrunTemplateSubject('vidu', { id: 'x', category: 'Funny', inputRequirement: text }), subject, text);
  }
  const catalog = normalizeCrunTemplateCatalog('vidu', { code: 200, data: { total: 1, templates: [
    { template: 'Paw_sessed_Phone', name: 'Paw sessed Phone', category_name: 'Funny', credits: 20, person_count: 'Only single-pet photos are supported' },
  ] } }, 1, 50);
  assert.equal(catalog.templates[0].subjectCategory, 'pet');
});

test('free text that says nothing about the subject returns null so a fallback can decide', () => {
  for (const value of [undefined, null, '', '   ', 42, 'No prompt required']) assert.equal(crunSubjectFromText(value), null);
});

test('subject filters never put a template that accepts people under Pets only', () => {
  assert.deepEqual(CRUN_TEMPLATE_SUBJECT_FILTERS.map(filter => filter.id), ['all', 'people', 'pets', 'person_pet', 'other']);
  for (const subject of CRUN_TEMPLATE_SUBJECTS) {
    assert.equal(crunSubjectFilterMatches('all', subject), true);
    assert.equal(crunSubjectFilterMatches('pets', subject), subject === 'pet', subject);
  }
  assert.equal(crunSubjectFilterMatches('people', 'couple'), true);
  assert.equal(crunSubjectFilterMatches('people', 'person_or_pet'), true);
  assert.equal(crunSubjectFilterMatches('person_pet', 'person_and_pet'), true);
  assert.equal(crunSubjectFilterMatches('person_pet', 'person'), false);
  assert.equal(crunSubjectFilterMatches('other', 'product'), true);
  assert.equal(crunSubjectFilterMatches('other', undefined), true, 'an unclassified template is treated as general');
  assert.equal(crunSubjectFilterMatches('missing-filter', 'pet'), true, 'an unknown filter shows everything');
});

test('every subject has an English badge and upload guide, and only pet is pet-only', () => {
  for (const filter of CRUN_TEMPLATE_SUBJECT_FILTERS) assert.equal(typeof appEnglish[filter.labelKey], 'string', filter.labelKey);
  for (const subject of CRUN_TEMPLATE_SUBJECTS) {
    const keys = crunSubjectCopyKeys(subject);
    assert.equal(keys.subject, subject);
    assert.equal(typeof appEnglish[keys.badge], 'string', keys.badge);
    assert.equal(typeof appEnglish[keys.guide], 'string', keys.guide);
    assert.equal(keys.petOnly, subject === 'pet');
  }
  assert.deepEqual(crunSubjectCopyKeys('nonsense'), crunSubjectCopyKeys('general'));
  assert.equal(appEnglish['app.templates.subject.badge.pet'], 'Pets only');
  assert.match(appEnglish['app.templates.subject.petWarningTitle'], /only (?:generates|makes) pets/i);
  assert.match(appEnglish['app.templates.subject.petWarningBody'], /your own pet/i);
  assert.match(appEnglish['app.templates.subject.petWarningBody'], /photo of a person/i);
  assert.match(appEnglish['app.templates.klingWait'], /4 to 8 minutes/);
});

test('the catalogue and run dialog render the subject badge, filter, pet warning and Kling wait note', async () => {
  const catalog = await readFile(new URL('../app/veyrnox/_components/TemplateCatalog.js', import.meta.url), 'utf8');
  const run = await readFile(new URL('../app/veyrnox/_components/CatalogTemplateRun.js', import.meta.url), 'utf8');
  const result = await readFile(new URL('../app/veyrnox/_components/TemplateRunResult.js', import.meta.url), 'utf8');
  assert.match(catalog, /CRUN_TEMPLATE_SUBJECT_FILTERS\.map/);
  assert.match(catalog, /data-testid="template-subject-filter"/);
  assert.match(catalog, /data-subject=\{subject\.subject\}/);
  assert.match(catalog, /crunSubjectFilterMatches\(subjectFilter, item\.subjectCategory\)/);
  assert.match(run, /data-testid="template-subject-guide"/);
  assert.match(run, /data-testid="template-pet-warning"/);
  assert.match(run, /provider === 'kling'/);
  assert.match(result, /provider === 'kling'/);
  // The upload guidance sits above the file input.
  assert.ok(run.indexOf('template-subject-guide') < run.indexOf('type="file"'));
});
