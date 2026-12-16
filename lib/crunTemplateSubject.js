// Who or what a CRUN template expects in its photos. Providers describe this in free text (Kling "Recommended Image
// Types", Vidu person_count) or a coarse enum (Seedance InputRequirement). A pet effect fed a person turns the person
// into an animal, so this is shown to customers before they upload.

export const CRUN_TEMPLATE_SUBJECTS = Object.freeze(['pet', 'person_and_pet', 'person', 'couple', 'person_or_pet', 'product', 'general']);

// Filter groups shown on the catalogue. A template that takes a person or a pet appears under both People and
// Person + Pet; Pets only never contains a template that accepts people.
export const CRUN_TEMPLATE_SUBJECT_FILTERS = Object.freeze([
  Object.freeze({ id: 'all', labelKey: 'app.templates.subject.filter.all', subjects: CRUN_TEMPLATE_SUBJECTS }),
  Object.freeze({ id: 'people', labelKey: 'app.templates.subject.filter.people', subjects: Object.freeze(['person', 'couple', 'person_or_pet']) }),
  Object.freeze({ id: 'pets', labelKey: 'app.templates.subject.filter.pets', subjects: Object.freeze(['pet']) }),
  Object.freeze({ id: 'person_pet', labelKey: 'app.templates.subject.filter.personPet', subjects: Object.freeze(['person_and_pet', 'person_or_pet']) }),
  Object.freeze({ id: 'other', labelKey: 'app.templates.subject.filter.other', subjects: Object.freeze(['product', 'general']) }),
]);

const SEEDANCE_SUBJECTS = Object.freeze({
  PET: 'pet',
  SINGLE_PERSON: 'person',
  // The provider spells these "PRESON"; both spellings are accepted.
  DOUBLE_PERSON: 'couple',
  DOUBLE_PRESON: 'couple',
  MULTI_PERSON: 'person',
  MULTI_PRESON: 'person',
  NO_LIMIT: 'general',
});

const PET = /\b(?:pets?|animals?|dogs?|cats?|critters?)\b/;
const PERSON = /\b(?:persons?|people|humans?|portraits?|females?|males?|adults?|children|girls?|players?|multiplayers?|individual|family|man|woman)\b/;
const OTHER_SUBJECT = /\b(?:subjects?|characters?|anime|2d|3d|two-dimensional|dolls?|eggy)\b/;
const OBJECT = /\b(?:objects?|products?|buildings?|architecture|architectural|scenes?|scenery|landscapes?|commodities|cars|furniture|sculptures?)\b/;
const PRODUCT = /\b(?:products?|commodities|beverages?|facial cream|necklace|single (?:small )?object)\b/;
const PERSON_AND_PET = /one image of a person,? (?:and )?one image of an animal|first (?:image|picture) is a (?:photo of a person|portrait photo)[^.]*second (?:image|picture) is a photo of an animal/;
const TWO_PEOPLE = /\b(?:two|dual|double|2)[- ](?:single[- ])?(?:person|people|persons|portraits?|photos?)\b|male and female pair|one female, one male|\bcouples?\b/;
const NOT_ONLY_TWO = /\bsingle[- ](?:person|player|character|portrait|female|male|adult)|\bsingle (?:or|and)\b|\bsolo\b|\bmulti|\bthree\b|\b1\b/;

// Parenthetical notes such as "(An error will be returned if a person is detected)" describe failures, not subjects.
const subjectText = value => typeof value === 'string'
  ? value.toLocaleLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  : '';

export function crunSubjectFromText(value) {
  const text = subjectText(value);
  if (!text) return null;
  const pet = PET.test(text), person = PERSON.test(text), other = OTHER_SUBJECT.test(text), object = OBJECT.test(text);
  if (pet && !person && !other && !object) return 'pet';
  if (PERSON_AND_PET.test(text)) return 'person_and_pet';
  if (/two single-person photos/.test(text) || (TWO_PEOPLE.test(text) && !NOT_ONLY_TWO.test(text) && !pet)) return 'couple';
  if (pet) return object ? 'general' : 'person_or_pet';
  if (person) return object ? 'general' : 'person';
  if (PRODUCT.test(text)) return 'product';
  if (object) return 'general';
  // Characters and anime figures are people-shaped; a bare "subject" says nothing and falls through.
  if (other && /\b(?:characters?|anime|2d|3d|two-dimensional|dolls?)\b/.test(text)) return 'person';
  return null;
}

// Category and template id are a fallback for templates whose own description says nothing about the subject.
function subjectFromNames({ id, category }) {
  const name = typeof id === 'string' ? id.toLocaleLowerCase() : '';
  const group = typeof category === 'string' ? category.toLocaleLowerCase().trim() : '';
  if (group === 'pet' || /(?:^|_)pets?(?:_|$)/.test(name)) return 'pet';
  if (/e-?\s?commerce/.test(group)) return 'product';
  return null;
}

const recommendedTypes = requirements => Array.isArray(requirements)
  ? requirements.filter(part => /recommended image types?/i.test(part?.label || '')).map(part => part.value).join(' / ')
  : '';

export function classifyCrunTemplateSubject(provider, template = {}) {
  let described = null;
  if (provider === 'seedance') {
    const requirement = typeof template.inputRequirement === 'string' ? template.inputRequirement.trim().toUpperCase() : '';
    described = SEEDANCE_SUBJECTS[requirement] || null;
  } else if (provider === 'kling') {
    described = crunSubjectFromText(recommendedTypes(template.requirements));
  } else if (provider === 'vidu') {
    described = crunSubjectFromText(template.inputRequirement);
  }
  return described || subjectFromNames(template) || 'general';
}

export function crunSubjectFilterMatches(filterId, subject) {
  const filter = CRUN_TEMPLATE_SUBJECT_FILTERS.find(entry => entry.id === filterId) || CRUN_TEMPLATE_SUBJECT_FILTERS[0];
  return filter.subjects.includes(CRUN_TEMPLATE_SUBJECTS.includes(subject) ? subject : 'general');
}

// How many photos the upload accepts: one only, a fixed set of two or more, or a choice between one and several.
export function crunUploadShape(min, max) {
  const low = Number.isInteger(min) && min > 0 ? min : 0;
  const high = Number.isInteger(max) && max > 0 ? max : 1;
  if (high <= 1) return 'single';
  return low >= 2 ? 'separate' : 'either';
}

// Two-subject templates spell out one-photo vs separate-photo uploads. For the rest, "Multi" means more than one photo is
// required; "Optional" means one photo is enough and more may be added.
const PAIR_GUIDES = { single: '', separate: 'Separate', either: 'Either' };
const SOLO_GUIDES = { single: '', separate: 'Multi', either: 'Optional' };

// Translation keys for the card badge and the run dialog's upload guidance. The guide matches the permitted image count.
export function crunSubjectCopyKeys(subject, { min, max } = {}) {
  const known = CRUN_TEMPLATE_SUBJECTS.includes(subject) ? subject : 'general';
  const key = known.replace(/_(\w)/g, (_, letter) => letter.toUpperCase());
  const shape = crunUploadShape(min, max);
  const suffix = (known === 'couple' || known === 'person_and_pet' ? PAIR_GUIDES : SOLO_GUIDES)[shape];
  return {
    subject: known,
    shape,
    badge: `app.templates.subject.badge.${key}`,
    guide: `app.templates.subject.guide.${key}${suffix}`,
    petOnly: known === 'pet',
  };
}
