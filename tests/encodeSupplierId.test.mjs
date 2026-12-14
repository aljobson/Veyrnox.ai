// Staff never put a supplier id into SQL themselves: scripts/encode-supplier-id.mjs checks it and prints hex text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const run = (input, args = []) => spawnSync(process.execPath, ['scripts/encode-supplier-id.mjs', ...args], { input, encoding: 'utf8' });
const REFUSED = 'Refused: this is not a supplier id. Nothing was encoded. Stop, change nothing and keep the job as it is.\n';

for (const [what, id] of [['a fal id', '0191a-Ab_c.9'], ['one character', 'a'], ['128 characters', 'x'.repeat(128)], ['a word that only starts with null', 'null-1']]) {
  test(`${what} becomes hex text and nothing else`, () => {
    for (const end of ['', '\n', '\r\n']) {
      const r = run(id + end);
      assert.deepEqual([r.status, r.stderr], [0, '']);
      const [, hex] = r.stdout.match(/^convert_from\(decode\('([0-9a-f]+)','hex'\),'UTF8'\)\n$/);
      assert.equal(Buffer.from(hex, 'hex').toString(), id);
    }
  });
}

for (const [what, input] of [
  ['a closing quote with SQL after it', "a'; DROP TABLE jobs; --"], ['a closing quote in a function call', "a','completed','Alex'); SELECT 1; --"],
  ['two lines', 'abc\ndef'], ['SQL on a second line', 'abc\n; SELECT 1'], ['two line ends', 'abc\n\n'], ['an old line end', 'abc\r'],
  ['nothing', ''], ['only a line end', '\n'], ['a space', 'abc def'], ['a space at the end', 'abc '], ['a tab', 'abc\t'], ['a backslash', 'abc\\x41'],
  ['129 characters', 'x'.repeat(129)], ['a letter outside ASCII', 'abcé'], ['a look-alike letter', 'аbc'], ['a hidden character', 'abc​'], ['a zero byte', 'abc\0'],
  ['bytes that are not text', Buffer.from([0x61, 0xff])], ['a dollar quote', 'a$$b'], ['a placeholder', '<fal request id>'],
  ['NULL', 'NULL'], ['null', 'null\n'], ['none', 'none'], ['None', 'None']]) {
  test(`refused: ${what}`, () => {
    const r = run(input);
    assert.deepEqual([r.status, r.stdout, r.stderr], [1, '', REFUSED]);
  });
}

test('an id given in the command is refused, because the shell may have read it first', () => {
  const r = run('abc', ['abc']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [1, '', REFUSED]);
});

test('the script has no network, database, file writing or package', () => {
  const used = [...readFileSync('scripts/encode-supplier-id.mjs', 'utf8').matchAll(/(?:from|import\(|import|require\()\s*['"]([^'"]+)/g)].map((m) => m[1]);
  assert.deepEqual(used, ['node:fs']);
  assert.doesNotMatch(readFileSync('scripts/encode-supplier-id.mjs', 'utf8'), /fetch|write(?:File)?Sync|createWriteStream|appendFile/);
});

const GUIDES = ['docs/operations/fal-ended-places.md', 'docs/operations/provider-spend-guards.md', 'docs/runbooks/crun-suno-music-activation.md'];
for (const file of GUIDES) {
  test(`${file}: no id from a supplier stands in quotes in SQL, and staff are told to encode it`, () => {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /['"$]<[^<>\n]*(?:task|request|supplier|encoded)[^<>\n]*>/i);
    assert.match(text, /<encoded id>/); assert.match(text, /encode-supplier-id\.mjs|#encode-a-supplier-id/);
  });
}
