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
  crunUploadShape,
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

test('upload shape follows the permitted image count', () => {
  for (const [min, max, shape] of [[1, 1, 'single'], [0, 1, 'single'], [undefined, undefined, 'single'], [2, 2, 'separate'], [3, 3, 'separate'], [2, 5, 'separate'], [1, 2, 'either'], [1, 3, 'either'], [0, 2, 'either']]) {
    assert.equal(crunUploadShape(min, max), shape, `${min}-${max}`);
  }
});

test('every subject has an English guide for every upload shape', () => {
  for (const subject of CRUN_TEMPLATE_SUBJECTS) {
    for (const [min, max] of [[1, 1], [2, 2], [1, 2]]) {
      const keys = crunSubjectCopyKeys(subject, { min, max });
      assert.equal(typeof appEnglish[keys.guide], 'string', `${subject} ${min}-${max}: ${keys.guide}`);
    }
  }
  assert.equal(crunSubjectCopyKeys('person', { min: 2, max: 2 }).guide, 'app.templates.subject.guide.personMulti');
  assert.equal(crunSubjectCopyKeys('pet', { min: 1, max: 1 }).guide, 'app.templates.subject.guide.pet');
});

test('two-person and person-plus-pet guidance matches one-photo, two-photo and flexible uploads', () => {
  const guide = (subject, min, max) => appEnglish[crunSubjectCopyKeys(subject, { min, max }).guide];
  // Kling two_hug asks for two single-person photos, so it takes exactly two images.
  const [twoHug] = normalizeCrunTemplateCatalog('kling', { code: 200, data: { total: 1, templates: [kling('two_hug', 'Festival', 'Two single-person photos with similar framing')] } }, 1, 50).templates;
  assert.deepEqual([twoHug.subjectCategory, twoHug.minInputCount, twoHug.maxInputCount], ['couple', 2, 2]);
  const separate = guide('couple', twoHug.minInputCount, twoHug.maxInputCount);
  assert.match(separate, /two separate photos, one clear photo of each person/);
  assert.match(separate, /Do not use one group photo/);
  assert.doesNotMatch(separate, /photo (?:of|that shows) both people together|photo of two people/);
  const single = guide('couple', 1, 1);
  assert.match(single, /one photo that shows both people together/);
  assert.doesNotMatch(single, /separate/);
  const either = guide('couple', 1, 2);
  assert.match(either, /one photo of both people together, or two separate photos, one of each person/);
  // giant_pet_hug takes two images: the person first, then the animal.
  assert.match(guide('person_and_pet', 2, 2), /two separate photos: one of the person first, then one of the pet/);
  assert.match(guide('person_and_pet', 1, 1), /one photo that shows the person together with their pet/);
  assert.doesNotMatch(guide('person_and_pet', 1, 1), /separate/);
  assert.match(guide('person_and_pet', 1, 2), /one photo of the person with their pet, or two separate photos/);
  // Single-subject guides never promise "one photo" when several are needed.
  for (const subject of ['pet', 'person', 'person_or_pet', 'product', 'general']) assert.doesNotMatch(guide(subject, 2, 2), /(?<!than )\bone (?:clear )?photo\b|\ba clear photo\b/, subject);
  // ...and never claim several are needed when one photo is enough (e.g. Vidu "Single person" + "One or two images").
  for (const subject of ['pet', 'person', 'person_or_pet', 'product', 'general']) {
    for (const max of [2, 3, 5]) {
      const optional = crunSubjectCopyKeys(subject, { min: 1, max });
      assert.match(optional.guide, /Optional$/, `${subject} 1-${max}`);
      assert.doesNotMatch(guide(subject, 1, max), /more than one photo|\bphotos of\b|\bclear photos\b/, `${subject} 1-${max}`);
      assert.match(guide(subject, 1, max), /\bone (?:clear(?:, well-lit)? )?photo\b/i, `${subject} 1-${max}`);
    }
  }
});

test('the empty subject filter only suggests Load more while more templates can be loaded', async () => {
  const React = await import('react');
  const { fixture } = await import('./helpers/publicSiteRender.mjs');
  const { translator } = await import('../lib/i18n/translate.mjs');
  const f = fixture('en', '/app/templates', { expose: { 'app/veyrnox/_components/TemplateCatalog.js': ['SubjectFilterEmpty'] } });
  const { SubjectFilterEmpty } = f.load('app/veyrnox/_components/TemplateCatalog.js');
  const t = translator('en', appEnglish);
  const more = f.render(React.createElement(SubjectFilterEmpty, { label: 'Pets only', hasMore: true, t }));
  assert.match(more, /Load more to see the rest/);
  const complete = f.render(React.createElement(SubjectFilterEmpty, { label: 'Pets only', hasMore: false, t }));
  assert.doesNotMatch(complete, /load more/i);
  assert.match(complete, /No “Pets only” templates here\. Try another filter\./);
  // The advice and the Load more button share one pagination condition.
  const catalog = await readFile(new URL('../app/veyrnox/_components/TemplateCatalog.js', import.meta.url), 'utf8');
  assert.match(catalog, /const hasMoreRemote = Boolean\(remote\[provider\] && remote\[provider\]\.templates\.length < remote\[provider\]\.total\)/);
  assert.match(catalog, /<SubjectFilterEmpty hasMore=\{hasMoreRemote\}/);
  assert.match(catalog, /\{hasMoreRemote && \(\s*<button/);
  assert.equal(catalog.match(/templates\.length < remote\[provider\]\.total/g).length, 1);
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

test('provider and subject badges share one wrapping top row instead of separate corners', async () => {
  const catalog = await readFile(new URL('../app/veyrnox/_components/TemplateCatalog.js', import.meta.url), 'utf8');
  const start = catalog.indexOf('function ProviderCard(');
  const card = catalog.slice(start, catalog.indexOf('</li>', start));
  const badge = catalog.slice(catalog.indexOf('function SubjectBadge('), catalog.indexOf('function ReadyCard('));
  const row = card.match(/<div data-testid="template-card-badges" className="([^"]+)">([\s\S]*?)<\/div>/);
  assert.ok(row, 'the provider card has one badge row');
  const rowClasses = row[1].split(/\s+/);
  for (const name of ['absolute', 'inset-x-3', 'top-3', 'flex', 'flex-wrap', 'justify-between']) assert.ok(rowClasses.includes(name), name);
  // Provider badge first (start), subject badge last (end); both inside the row.
  assert.ok(row[2].includes("t('app.templates.effect'"));
  assert.ok(row[2].indexOf("t('app.templates.effect'") < row[2].indexOf('<SubjectBadge'));
  // Neither badge is pinned to its own corner any more, so they cannot overlap.
  assert.doesNotMatch(badge, /\babsolute\b|\bend-3\b|\btop-3\b/);
  assert.doesNotMatch(row[2], /\babsolute\b|\bstart-3\b|\bend-3\b/);
  // Logical sides only, so right-to-left still mirrors.
  assert.doesNotMatch(row[1] + row[2] + badge, /\b(left|right)-\d/);
  // The pets-only warning colour and icon stay.
  assert.match(badge, /subject\.petOnly \? 'bg-vx-warn text-vx-base shadow-lg'/);
  assert.match(badge, /\{subject\.petOnly && <Icon name="warning" size=\{11\} \/>\}/);
});
