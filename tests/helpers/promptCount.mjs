import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as locales from '../../lib/i18n/locales.mjs';
import * as limits from '../../lib/generationPromptLimits.js';

// The real prompt count, for harnesses that stub imports by name.
const require = createRequire(import.meta.url);
const compiled = { exports: {} };
new Function('require', 'module', 'exports', ts.transpileModule(readFileSync(new URL('../../app/veyrnox/_components/PromptCount.js', import.meta.url), 'utf8'), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(id => ({ '../../../lib/i18n/locales.mjs': locales, '../../../lib/generationPromptLimits.js': limits })[id] || require(id), compiled, compiled.exports);
export const promptCount = compiled.exports;

// PROMPT-LIMIT-DYNAMIC-01 added the count under each prompt box, and the over-limit line by the template's model picker. Its phone layout fix also let the recipe column and the photo row shrink (min-w-0). Take these out, so the frozen markup still proves nothing else moved.
export function withoutPromptCount(html) {
  return html
    .replace(/<p id="[^"]*" data-prompt-count="true"[^>]*>.*?<\/p>/g, '')
    .replace(/<p role="alert"[^>]*>Over the [\d,]+-character limit by [\d,]+\. Shorten it to create\.<\/p>/g, '')
    .replace(/ aria-describedby="[a-z-]*prompt-count"/g, '')
    .replace(/(<textarea[^>]*?) aria-invalid="(?:true|false)"/g, '$1')
    .replace('<div class="min-w-0 lg:col-start-2 lg:row-start-2">', '<div class="lg:col-start-2 lg:row-start-2">')
    .replace(/<fieldset class="mt-5 min-w-0 rounded-xl/g, '<fieldset class="mt-5 rounded-xl');
}
