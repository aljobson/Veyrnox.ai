import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

import { imageRouteCandidates } from '../lib/seedImageListings.mjs';
export { imageRouteCandidates };

// Supply a saved copy of https://docs.crun.ai/_llms/en/models.txt on stdin.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const doc = readFileSync(0, 'utf8');
  if (!/^[-*] \[.+?\]\(https:\/\/docs\.crun\.ai\/models\//m.test(doc)) {
    console.error('No model listings found. Check the source file.');
    process.exitCode = 1;
  } else console.log(JSON.stringify(imageRouteCandidates(doc), null, 2));
}
