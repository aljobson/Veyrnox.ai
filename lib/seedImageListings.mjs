// Exact listing detector for the three unlisted Veyrnox.ai IMAGE models in the crun.ai public Markdown index.
// Candidates are for manual review only: a match never authorizes routing, billing or spend.

const LINK = /^[-*] \[([^[\]\n]{1,200})\]\(([^()\s]+)\)/gm;
const SEGMENT = '[a-z0-9]+(?:[-.][a-z0-9]+)*';
// Exact origin, no credentials/port/query/fragment, no dot segments or encoding, must end in .md.
const DOC_URL = new RegExp(`^https://docs\\.crun\\.ai/models(?:/${SEGMENT}){1,3}\\.md$`);
const KIND = 'text to image|image to image|image edit(?:ing)?|image generation|t2i|i2i';

const target = (name, prefix, version) => Object.freeze({
  name,
  pattern: new RegExp(
    `^${prefix}(?:image ${version}(?: (?:${KIND}|generation|edit(?:ing)?))?|${version} (?:${KIND}|image))(?: api)?$`,
  ),
});

// Fixed order; versions are exact (X.0 may be written as X), so 4.5, Flash, Pro, Turbo and video titles never match.
const TARGETS = Object.freeze([
  target('Muse Image 2.0', '(?:meta )?muse ', '2(?:\\.0)?'),
  target('Kling Image 4.0', 'kling ', '4(?:\\.0)?'),
  target('MAI Image 2.7', '(?:microsoft )?mai ', '2\\.7'),
]);

const normalizeTitle = (title) => title
  .normalize('NFKC')
  .toLowerCase()
  .replace(/[^a-z0-9.]+/g, ' ')
  .replace(/\.(?!\d)|(?<!\d)\./g, ' ')
  .replace(/\bv(?=\d)/g, '')
  .replace(/\s+/g, ' ')
  .trim();

export function imageRouteCandidates(markdown) {
  if (typeof markdown !== 'string') throw new TypeError('imageRouteCandidates: markdown must be a string');
  const links = [...markdown.matchAll(LINK)]
    .map(([, title, url]) => ({ title: normalizeTitle(title), url }))
    .filter(({ url }) => DOC_URL.test(url));
  return TARGETS.map(({ name, pattern }) => ({
    name,
    urls: [...new Set(links.filter(({ title }) => pattern.test(title)).map(({ url }) => url))],
  }));
}


// Check only the official index. Listing URLs are data, never fetched or dispatched.
export async function imageListings(request = fetch) {
  try {
    const response = await request('https://docs.crun.ai/_llms/en/models.txt', {
      cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(8000),
    });
    if (response.status !== 200 || Number(response.headers.get('content-length')) > 1500000) return null;
    const text = await response.text();
    if (text.length > 1500000 || !text.startsWith('# Crun API: English Models')) return null;
    const valid = [...text.matchAll(LINK)].filter(match => DOC_URL.test(match[2]));
    if (valid.length < 50 || !valid.some(match => match[2].includes('/models/seedream/'))) return null;
    return imageRouteCandidates(text).map(({ name, urls }) => ({ name, matches: urls.length }));
  } catch { return null; }
}
