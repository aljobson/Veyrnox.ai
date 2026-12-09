import { readFileSync } from 'fs';
import { resolve } from 'path';

// The web film studio modules read as plain script text so the phone tests can run them without a bundler: exports are
// dropped and filmStudio.js's one import (the canvas) is replaced by the canvas module's own text placed before it.
const lib = (name: string) => readFileSync(resolve(__dirname, '../../../app/veyrnox/_lib', name), 'utf8').replace(/^export /gm, '');
export const webFilmStudioSource = (): string => `${lib('filmCanvas.js')}\n${lib('filmStudio.js').replace(/^import .*$/gm, '')}`;
