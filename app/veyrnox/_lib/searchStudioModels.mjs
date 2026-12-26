const MAX_SUGGESTIONS = 3;
const FAMILY_WEIGHT = 2;

const hasDigit = (token) => /\d/.test(token);

const tokenize = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

const describe = (row) => ({
  row,
  name: tokenize(row.name),
  all: tokenize(`${row.name} ${row.detail ?? ''}`),
});

// Tokens with digits must match whole, so "2.5" never matches "25" or "2.50".
const tokenMatches = (token, haystack) =>
  haystack.some((word) => word === token || (!hasDigit(token) && word.startsWith(token)));

const isExact = (entry, query) => entry.name.join('') === query.join('');

// A query naming a version of this row's name must name the whole release, not a variant.
const isMatch = (entry, query) => {
  if (!query.every((token) => tokenMatches(token, entry.all))) return false;
  const namesVersion = query.some((token) => hasDigit(token) && entry.name.includes(token));
  return !namesVersion || entry.name.every((token) => query.includes(token));
};

const similarity = (entry, query) => {
  const family = entry.name[0];
  const sameFamily = family && query.join('').includes(family) ? FAMILY_WEIGHT : 0;
  return sameFamily + entry.name.filter((token) => query.includes(token)).length;
};

export function searchStudioModels(rows, query) {
  const tokens = tokenize(query);
  if (tokens.length === 0) return { matches: [...rows], suggestions: [] };

  const entries = rows.map(describe);
  const matched = entries.filter((entry) => isExact(entry, tokens) || isMatch(entry, tokens));
  const exact = matched.filter((entry) => isExact(entry, tokens));
  const winners = exact.length > 0 ? exact : matched;
  if (winners.length > 0) {
    return { matches: winners.map((entry) => entry.row), suggestions: [] };
  }

  const suggestions = entries
    .map((entry) => ({ entry, score: similarity(entry, tokens) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SUGGESTIONS)
    .map(({ entry }) => entry.row);
  return { matches: [], suggestions };
}
