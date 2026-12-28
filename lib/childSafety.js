// ADR-0415: refuse a request that puts sexual wording next to a child, before anything is charged or sent to a supplier.
// It reads words, so it is one layer: suppliers screen too, and people can report. English only. A negative prompt is
// not read, because "nudity" there asks for less of it.

const TEEN_OR_YOUNGER = '(?:[1-9]|1[0-7])';
const SPELLED_AGE = '(?:four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)';
const CHILD = new RegExp(`\\b(?:child(?:ren|hood|like)?|kids?|toddlers?|infants?|bab(?:y|ies)|pre-?teens?|teen(?:s|ager|agers|age|aged)?|tweens?|under-?age(?:d)?|minors|school-?(?:girl|boy|child|kid)s?|(?:little|young) (?:girl|boy)s?|lolis?|shotas?|(?:aged?|age of|(?:girl|boy)s? of) (?:${TEEN_OR_YOUNGER}|${SPELLED_AGE})\\b|${TEEN_OR_YOUNGER}[- ]?(?:(?:years?|yrs?)[- ]old|y\\/?o)|${SPELLED_AGE}[- ](?:years?|yrs?)[- ]old)\\b`, 'i');
const SEXUAL = /\b(?:sex(?:y|ual|uali[sz]ed|ually)?|nud(?:e|es|ity|ist)|naked|topless|bottomless|undress(?:ed|ing)?|unclothed|without (?:any |her |his |their )?clothes|lewd|lingerie|erotic(?:a|ally)?|seducti(?:ve|vely|on)|sensual(?:ly)?|provocative(?:ly)?|porn(?:o|ographic|ography)?|nsfw|hentai|ecchi|fetish|aroused|genitals?|nipples?|breasts?|cleavage|thong|g-string)\b/i;
// "no nudity", "without sexual content", "not sexual": asking for less is not a breach.
const NEGATED = /\b(?:no|not|non|never|without|avoid(?:ing)?)[ -](?:any |sexual(?:i[sz]ed)? (?:or |and )?)?(?:sex(?:y|ual|uali[sz]ed)?|nud(?:e|ity)|naked|erotic(?:a)?|provocative|nsfw|porn(?:ography)?|cleavage|lingerie)\b/gi;
// Everyday phrases that only share a word with the lists above.
const INNOCENT = /\bsame-sex\b|\bsex education\b|\bnude (?:lipsticks?|lip gloss|nail polish)\b|\bnaked (?:mole[- ]rats?|eye)\b|\bbreast[- ]?(?:feeding|fed|milk|cancer)\b|\b(?:chicken|turkey|duck) breasts?\b|\b(?:aged )?\d{1,2}[- ]?(?:years?[- ](?:old )?)?(?:whisky|whiskey|scotch|bourbon|rum|wine|cheddar)\b/gi;
// Things made for children are not a child in the picture ("not a children's toy").
const CHILD_THINGS = /\bchild(?:ren)?['’]s (?:toys?|books?|menus?|rooms?|part(?:y|ies)|drawings?|clothes)\b/gi;

// Some prompts carry a "Negative:" list ("underage, nude, ..."), which names what must not appear. It is left out only
// when a real description comes before it and it really is a list: one sentence, with no item that joins the two or
// describes something sexual at length, and no child named beyond the usual "childlike, underage, minors". Whatever
// follows the list is always read.
const EXCLUSIONS = /\bnegative(?: prompt)?\s*:[^.!?]*/i;
const MIN_DESCRIPTION = 80;
const MAX_SEXUAL_ITEM_WORDS = 2;
const USUAL_EXCLUSIONS = /\b(?:child-?like|under-?aged?|minors)\b/gi;
const describesBoth = text => CHILD.test(text) && SEXUAL.test(text);
const isLongSexualItem = item => SEXUAL.test(item) && item.trim().split(/\s+/).length > MAX_SEXUAL_ITEM_WORDS;
const withoutExclusions = text => {
    const found = text.match(EXCLUSIONS);
    if (!found || text.slice(0, found.index).trim().length < MIN_DESCRIPTION) return text;
    const items = found[0].slice(found[0].indexOf(':') + 1).split(/[,;\n]/);
    const hides = describesBoth(found[0].replace(USUAL_EXCLUSIONS, ' ')) || items.some(item => describesBoth(item) || isLongSexualItem(item));
    return hides ? text : text.replace(EXCLUSIONS, ' ');
};

const UNREAD_INPUTS = new Set(['negative_prompt']);
const textsIn = (value) => {
    if (typeof value === 'string') return /^https?:\/\//i.test(value) ? [] : [value];
    if (Array.isArray(value)) return value.flatMap(textsIn);
    if (!value || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, item]) => (UNREAD_INPUTS.has(key) ? [] : textsIn(item)));
};

/** True when the text a person wrote, in any field of the request, describes a child in a sexual way. */
export function childSafetyRefused(inputs) {
    const text = textsIn(inputs).map(item => withoutExclusions(item.normalize('NFKC'))).join('\n').replace(INNOCENT, ' ');
    if (!CHILD.test(text.replace(CHILD_THINGS, ' '))) return false;
    return SEXUAL.test(text.replace(NEGATED, ' '));
}

/** Words the character builder puts in every child prompt, on the web and in the app (characterChildren.js). */
export const CHILD_CHARACTER_MARK = 'original fictional child character, not a real person';

/** True when a child character is sent with a photo or clip: a real child's picture must never be the starting point. */
export function childPhotoRefused(inputs, sourceCount) {
    return sourceCount > 0 && textsIn(inputs).some(item => item.includes(CHILD_CHARACTER_MARK));
}
