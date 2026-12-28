import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

// Offline detector for the three unlisted Veyrnox.ai IMAGE models in the crun.ai public Markdown index.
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

// Supply a saved copy of https://docs.crun.ai/_llms/en/models.txt on stdin.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const doc = readFileSync(0, 'utf8');
  if (!/^[-*] \[.+?\]\(https:\/\/docs\.crun\.ai\/models\//m.test(doc)) {
    console.error('No model listings found. Check the source file.');
    process.exitCode = 1;
  } else console.log(JSON.stringify(imageRouteCandidates(doc), null, 2));
}
