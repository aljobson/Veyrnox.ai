// A space left between two JSX children on one line is a text node. In a View that logs
// "Text strings must be rendered within a <Text>".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const file = 'apps/mobile/src/components/create/CreateForm.tsx';
const TEXT_PARENTS = new Set(['Text', 'ThemedText']);

test('the mobile Create form has no stray text between elements', () => {
  const source = ts.createSourceFile(file, readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const stray = [];
  const visit = node => {
    if ((ts.isJsxElement(node) || ts.isJsxFragment(node)) && !(ts.isJsxElement(node) && TEXT_PARENTS.has(node.openingElement.tagName.getText()))) {
      for (const child of node.children) {
        // JSX drops whitespace that contains a line break; the rest is rendered.
        const spaces = ts.isJsxText(child) && /^[ \t]+$/.test(child.text);
        const loose = ts.isJsxText(child) && child.text.trim() !== '';
        const literal = ts.isJsxExpression(child) && child.expression && ts.isStringLiteralLike(child.expression);
        if (spaces || loose || literal) stray.push(source.getLineAndCharacterOfPosition(child.pos).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.deepEqual(stray, []);
});
