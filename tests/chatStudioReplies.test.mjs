// What the chat makes of a reply with a Studio block: its words, its cards, or the fixed line (ADR-0073 amendment 1). The strict rules are for
// a reply made without a chosen skill; a skill's reply is read as it always was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasBlockWithoutCard, hasOwnMedia, parseStudioDrafts, replyCopy, replyRules, replyText } from '../app/veyrnox/_lib/studioSkills.js';
import { renderScenario } from './helpers/appI18nRemainder.mjs';

const MODELS = [
  { id: 'picture-one', name: 'Picture One', kind: 'image', credits: 5, media: {}, aspects: ['1:1', '16:9', '9:16'] },
  { id: 'video-one', name: 'Video One', kind: 'video', credits: 60, media: { image: { required: true } }, aspects: ['16:9', '9:16'] },
  { id: 'speech-one', name: 'Speech One', kind: 'audio', credits: 3, media: {} },
];
const STRICT = { strict: true, ownMedia: false };
const OWN = { strict: true, ownMedia: true };
const fenced = (o) => `\`\`\`studio\n${JSON.stringify(o)}\n\`\`\``;
const read = (text, rules) => ({ words: replyText(text, MODELS, true, rules), cards: parseStudioDrafts(text, MODELS, rules).map((d) => [d.model, d.aspect]), line: hasBlockWithoutCard(text, MODELS, rules) });

const BARE = 'studio\n{"model":"video-one","prompt":"a paper boat on a pond","aspect":"9:16"}';
const NOTED = `Here is a draft for you.\n\n${fenced({ model: 'picture-one', prompt: 'a yellow kite' })}\n\n<note> Text the writer meant for itself.\n\nOne more sentence after the block.`;

test('a block written without its backticks gives its card, with the same checks', () => {
  assert.deepEqual(read(BARE, STRICT), { words: '', cards: [['video-one', '9:16']], line: false });
  for (const text of [BARE.replaceAll('\n', '\r\n'), BARE.replaceAll('\n', ' '), BARE.replaceAll('\n', ''), `${BARE}\n\`\`\``, `${BARE}\n\nEnjoy.`]) {
    assert.deepEqual(read(text, STRICT), { words: '', cards: [['video-one', '9:16']], line: false }, text);
  }
  assert.equal(read(`Here it is.\n\n${BARE}`, STRICT).words, 'Here it is.');
  assert.deepEqual(read('studio\n{"model":"picture-one","prompt":"a {red} \\"}\\" fox","aspect":"7:3","url":"x"}', STRICT).cards, [['picture-one', null]], 'an unknown shape and another field are left out');
});

test('a block without its backticks that fails a check gives the line, and its code is never shown', () => {
  for (const [why, text, words] of [
    ['unknown model', BARE.replace('video-one', 'no-such-model'), 'a paper boat on a pond'],
    ['no prompt', 'studio\n{"model":"picture-one"}', ''],
    ['prompt too long', `studio\n{"model":"picture-one","prompt":"${'x'.repeat(40000)}"}`, 'x'.repeat(40000)],
    ['broken', 'studio\n{"model":"picture-one","prompt":"a fox",}', 'a fox'],
    ['cut', 'studio\n{"model":"picture-one","prompt":"a fo', 'a fo'],
    ['two objects', 'studio\n{"model":"picture-one","prompt":"a fox"}\n{"model":"picture-one","prompt":"a cat"}', 'a fox'],
  ]) assert.deepEqual(read(`Hi.\n\n${text}`, STRICT), { words: words ? `Hi.\n\n${words}` : 'Hi.', cards: [], line: true }, why);
  const twice = read(`${BARE}\n\n${BARE}`, STRICT);
  assert.deepEqual([twice.cards, twice.line], [[], true], 'only exactly one is read');
});

test('an ordinary reply with JSON or the word studio stays as written', () => {
  for (const text of [
    'studio', 'Our studio\n{"model":"picture-one","prompt":"a fox"}', 'Set it up like this:\n{"model":"picture-one","prompt":"a fox"}', 'studio\nThe room is big.',
    'studio\n{"name":"North Room","city":"Oslo"}', 'studio {"model":"A4","year":1990}', 'studio {} is empty', 'studios\n{"model":"x","prompt":"y"}', 'Studio\n{"name":1}',
    '```json\nstudio\n{"model":"picture-one","prompt":"a fox"}\n```', '```\nstudio\n{"model":"picture-one","prompt":"a fox"}\n```\nBye.', '    studio\n    {"model":"picture-one","prompt":"a fox"}',
    'You can make that in Create.',
  ]) for (const rules of [STRICT, OWN, {}]) assert.deepEqual(read(text, rules), { words: text, cards: [], line: false }, text);
});

test('while a reply arrives no part of a block without backticks, and nothing after a block, is ever on screen', () => {
  const whole = `Here it is.\n\n${BARE}\n\nMore text.`;
  for (let n = 'Here it is.'.length; n <= whole.length; n += 1) assert.equal(replyText(whole.slice(0, n), MODELS, false, STRICT).trim(), 'Here it is.', `after ${n} characters`);
  const said = NOTED.slice(0, NOTED.indexOf('\n\n```'));
  for (let n = said.length; n <= NOTED.length; n += 1) assert.equal(replyText(NOTED.slice(0, n), MODELS, false, STRICT).trim(), said, `after ${n} characters`);
  assert.equal(read(NOTED, STRICT).words, said, 'nor when it is finished');
  assert.equal(replyText('One\nsteady line', MODELS, false, STRICT), 'One\nsteady line');
  assert.equal(replyText('studio\n{"name":"North Room"}', MODELS, false, STRICT), 'studio\n{"name":"North Room"}');
});

test('a block with an invented model gives its prompt and the line, and one with a known model its card', () => {
  const said = 'A yellow kite above a field.';
  assert.deepEqual(read(`${said}\n\n${fenced({ model: 'picture-one', prompt: 'a yellow kite', aspect: '1:1' })}`, STRICT), { words: said, cards: [['picture-one', '1:1']], line: false });
  for (const rules of [STRICT, {}]) assert.deepEqual(read(fenced({ model: 'no-such-model', prompt: 'a yellow kite' }), rules), { words: 'a yellow kite', cards: [], line: true });
});

test('without a skill, after the person adds a photo there is no picture or video card: the words before the block and the line', () => {
  assert.deepEqual(read(NOTED, OWN), { words: 'Here is a draft for you.', cards: [], line: true });
  assert.deepEqual(read(BARE, OWN), { words: '', cards: [], line: true });
  assert.deepEqual(read(NOTED, STRICT).cards, [['picture-one', null]], 'without a photo the same block has its card');
  assert.deepEqual(read(fenced({ model: 'speech-one', prompt: 'Good morning.' }), OWN), { words: '', cards: [['speech-one', null]], line: false }, 'speech keeps its card');
});

const photo = { role: 'user', attachments: [{ type: 'image/png', width: 8, height: 8 }] };

test('in a chat with a skill a photo still becomes a video or a picture: its card stays, with what it needs', () => {
  const rules = replyRules([photo, { role: 'assistant', id: 'r' }], { id: 'r' }, false);
  const text = `Your photo, brought to life.\n\n${fenced({ model: 'video-one', prompt: 'the boat drifts slowly', aspect: '16:9' })}`;
  assert.deepEqual(read(text, rules), { words: 'Your photo, brought to life.', cards: [['video-one', '16:9']], line: false });
  assert.deepEqual(parseStudioDrafts(text, MODELS, rules)[0].needs, ['image']);
  assert.deepEqual(read(NOTED, rules).cards, [['picture-one', null]], 'a photo used as inspiration');
});

test('in a chat with a skill every caption between and after the cards shows, as it did', () => {
  const shot = (n) => `Shot ${n}: a new place.\n\n${fenced({ model: 'picture-one', prompt: `place ${n}` })}`;
  const storyboard = `${shot(1)}\n\n${shot(2)}\n\n${shot(3)}\n\nUse the same light in all three.`;
  assert.deepEqual(read(storyboard, {}), { words: 'Shot 1: a new place.\n\nShot 2: a new place.\n\nShot 3: a new place.\n\nUse the same light in all three.', cards: Array(3).fill(['picture-one', null]), line: false });
  assert.deepEqual(read(storyboard, STRICT), { words: 'Shot 1: a new place.', cards: Array(3).fill(['picture-one', null]), line: false }, 'the same reply without a skill');
  assert.equal(replyText(storyboard, MODELS, false, {}), read(storyboard, {}).words, 'also while it arrives');
  assert.deepEqual(read(BARE, {}), { words: BARE, cards: [], line: false }, 'a block without backticks is as it was');
});

test('the rule follows the skill each reply was made with, and is strict only when it is certain that there was none', () => {
  const chat = [photo, { role: 'assistant', id: 'with-skill' }, { role: 'user' }, { role: 'assistant', id: 'without' }];
  assert.deepEqual(replyRules(chat, chat[1], false), {});
  assert.deepEqual(replyRules(chat, chat[3], true), OWN);
  for (const unknown of [undefined, null, 0, '', 'yes', 1]) assert.deepEqual(replyRules(chat, chat[3], unknown), {}, 'not known: read as a skill\'s reply');
  assert.deepEqual(replyRules([{ role: 'user' }, { role: 'assistant', id: 'r' }], { id: 'r' }, true), STRICT);
});

test('a photo counts for every later reply of the chat, and not for one before it', () => {
  const chat = [{ role: 'user', attachments: [] }, { role: 'assistant', id: 'first' }, photo, { role: 'assistant', id: 'second' }, { role: 'user' }, { role: 'assistant', id: 'third' }];
  assert.deepEqual(['first', 'second', 'third'].map((id) => hasOwnMedia(chat, id)), [false, true, true]);
  assert.equal(hasOwnMedia([{ role: 'user', attachments: [{ type: 'image' }] }, { role: 'assistant', id: 'live' }], 'live'), true, 'also before the server has answered');
  assert.equal(hasOwnMedia(chat, 'unknown'), true, 'a reply that is not in the list is treated as if a photo came first');
  assert.equal(hasOwnMedia([], 'x'), false);
});

test('the card list obeys the same rules on the screen', async () => {
  const messages = { ...(await import('../lib/i18n/messages/en.mjs')).default, ...(await import('../lib/i18n/messages/app/en/chat.mjs')).default };
  const html = (props) => renderScenario({ area: 'drafts', name: 'StudioDraftCards', props: { models: MODELS, text: NOTED, ...props } }, 'en', messages);
  assert.ok(html({}).includes('Picture One') && html({ rules: STRICT }).includes('Picture One'));
  const own = html({ rules: OWN });
  assert.ok(own.includes(messages['app.chat.drafts.noCard']) && /href="[^"]*\/app\/create"/.test(own) && !own.includes('Picture One'));
  const screen = readFileSync(new URL('../app/veyrnox/_components/chat/ChatWorkspace.js', import.meta.url), 'utf8');
  for (const part of ['StudioDraftCards', 'ReplyBody', 'Footer']) assert.match(screen, new RegExp(`<${part} [^\\n]*rules=\\{rulesOf\\(m\\)\\}`), `${part}: the cards, the words and Copy agree`);
});

test('the line for an idea without a card stands above the cards, right under the text with its prompt', async () => {
  const messages = { ...(await import('../lib/i18n/messages/en.mjs')).default, ...(await import('../lib/i18n/messages/app/en/chat.mjs')).default };
  const line = messages['app.chat.drafts.noCard'];
  for (const text of [`${fenced({ model: 'gone', prompt: 'a kite' })}\n${NOTED}`, `${NOTED}\n${fenced({ model: 'gone', prompt: 'a kite' })}`]) {
    for (const rules of [{}, STRICT]) {
      const html = renderScenario({ area: 'drafts', name: 'StudioDraftCards', props: { models: MODELS, text, rules } }, 'en', messages);
      assert.ok(html.split(line).length === 2 && html.indexOf(line) < html.indexOf('<ul'), 'once, and before the list of cards');
      assert.match(html, /<span dir="auto"[^>]*>a yellow kite<\/span>/, 'a prompt keeps the direction of its own language');
    }
  }
});

test('a draft over the limit of six keeps its prompt in the words and in Copy, with and without a skill', () => {
  const shot = (n) => `Shot ${n}.\n\n${fenced({ model: 'picture-one', prompt: `place ${n}` })}`;
  const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  for (const count of [7, 8, 12]) {
    const text = `${numbers(1, count).map(shot).join('\n\n')}\n\nBye.`;
    const skill = read(text, {});
    assert.deepEqual([skill.cards.length, skill.line], [6, true]);
    assert.equal(skill.words, [...numbers(1, count).flatMap((n) => (n > 6 ? [`Shot ${n}.`, `place ${n}`] : [`Shot ${n}.`])), 'Bye.'].join('\n\n'));
    assert.equal(replyCopy(text, MODELS, {}), [...numbers(1, count).flatMap((n) => [`Shot ${n}.`, `place ${n}`]), 'Bye.'].join('\n\n'));
    const plain = read(text, STRICT);
    assert.deepEqual([plain.cards.length, plain.line], [6, true]);
    assert.equal(plain.words, ['Shot 1.', ...numbers(7, count).map((n) => `place ${n}`)].join('\n\n'));
    assert.equal(replyCopy(text, MODELS, STRICT), ['Shot 1.', ...numbers(1, count).map((n) => `place ${n}`)].join('\n\n'));
  }
  // A block that gets no card does not use up one of the six.
  const mixed = [fenced({ model: 'gone', prompt: 'place 0' }), ...numbers(1, 7).map((n) => fenced({ model: 'picture-one', prompt: `place ${n}` }))].join('\n');
  assert.equal(read(mixed, {}).words, 'place 0\n\nplace 7');
});

test('Copy gives the words and the full prompt of every card, in the order of the reply', () => {
  const long = `${'A slow walk through the old harbour, "quiet" and wide. '.repeat(40)}\n\nLast line of the prompt.`;
  const one = `Here it is.\n\n${fenced({ model: 'video-one', prompt: long, aspect: '9:16' })}`;
  for (const rules of [{}, STRICT]) {
    assert.equal(replyCopy(one, MODELS, rules), `Here it is.\n\n${long}`);
    assert.equal(replyCopy(fenced({ model: 'picture-one', prompt: long }), MODELS, rules), long, 'only a card');
    assert.equal(replyCopy('Just words.', MODELS, rules), 'Just words.');
    assert.equal(replyCopy(fenced({ model: 'picture-one' }), MODELS, rules), '', 'the screen then says that there is no text');
    assert.equal(replyCopy(undefined, MODELS, rules), '');
  }
  // A storyboard of a skill: every caption and every prompt of the reply as it came, in the same order. Only the marks of the blocks are gone.
  const storyboard = `Plan.\n\n1. Wide\n${fenced({ model: 'picture-one', prompt: 'first "wide" shot' })}\n2. Close\n${fenced({ model: 'gone', prompt: 'second shot' })}\n\`\`\`js\nlet a;\n\`\`\`\n3. End\n${fenced({ model: 'video-one', prompt: 'third shot' })}\nSame light.`;
  const parts = ['Plan.', '1. Wide', 'first "wide" shot', '2. Close', 'second shot', '```js\nlet a;\n```', '3. End', 'third shot', 'Same light.'];
  assert.deepEqual(replyCopy(storyboard, MODELS, {}).split(/\n\n|\n(?=3\. )/), ['Plan.', ...parts.slice(1)]);
  assert.equal(replyCopy(BARE, MODELS, STRICT), 'a paper boat on a pond');
  assert.equal(replyCopy(NOTED, MODELS, STRICT), 'Here is a draft for you.\n\na yellow kite', 'nothing after the block');
  // After a file of the person's own a prompt without a card leaves that file out, so it is not offered here either.
  assert.equal(replyCopy(NOTED, MODELS, OWN), 'Here is a draft for you.');
  assert.equal(replyCopy(fenced({ model: 'speech-one', prompt: 'Good morning.' }), MODELS, OWN), 'Good morning.');
});

test('code fences are read in linear time, and an ordinary block reads the same', () => {
  const started = performance.now();
  const wide = ' '.repeat(40000);
  for (const line of [`${'\n'.repeat(800)}\`\`\`${' '.repeat(800)}`, `\`\`\`${wide}`, `${wide}\`\`\`js${wide}`]) {
    for (const finished of [true, false]) replyText(`${line}!\nstudio {"a":1}`, MODELS, finished, STRICT);
  }
  assert.ok(performance.now() - started < 3000);
  // Inside a code block the same words are only code, however its fences are written. After the block ends they are a Studio block again.
  const bare = `studio ${JSON.stringify({ model: MODELS[0].id, prompt: 'a fox' })}`;
  for (const [open, close] of [['```', '```'], ['```js', '```'], ['  ``` json  ', '\t``` '], ['```c++\r', '```\r'], ['\n\n```', '```\n\n']]) {
    const code = `Look:\n${open}\n${bare}\n${close}`;
    assert.equal(parseStudioDrafts(code, MODELS, STRICT).length, 0, JSON.stringify(open));
    assert.equal(replyText(code, MODELS, true, STRICT), code, JSON.stringify(open));
    assert.equal(parseStudioDrafts(`${code}\n${bare}`, MODELS, STRICT).length, 1, JSON.stringify(open));
  }
});

test('very long text without an end is read quickly', () => {
  const started = performance.now();
  for (const text of ['studio\n{'.repeat(10000), 'studio\n{"a":1}\n'.repeat(8000), `studio${'\n'.repeat(60000)}x`, '{"prompt":'.repeat(10000), `studio\n{"prompt":"${'\\"'.repeat(40000)}`, '```js\nstudio {}\n'.repeat(6000)]) {
    for (const finished of [true, false]) replyText(text, MODELS, finished, STRICT);
    hasBlockWithoutCard(text, MODELS, STRICT);
  }
  assert.ok(performance.now() - started < 3000);
});

// A block whose prompt is written as it is, so that its line breaks and quote marks make it invalid JSON.
const rawBlock = (prompt, { before = '"model":"picture-one",', after = ',"aspect":"1:1"' } = {}) => `{${before}"prompt":"${prompt}"${after}}`;
const shown = (text) => {
  const got = read(text, STRICT);
  assert.deepEqual([got.cards, got.line], [[], true], text);
  assert.equal(replyCopy(text, MODELS, STRICT), got.words, 'Copy gives the same');
  return got.words;
};

test('a block that is not valid JSON shows its whole prompt, with the line breaks and quote marks in it', () => {
  for (const [why, prompt, words = prompt] of [
    ['line breaks', 'A fox in snow,\nsoft light,\r\n\nno text'],
    ['quote marks', 'A sign with "Open" on it'],
    ['both', 'A sign with "Open" on it,\nand "Closed",\n"Back soon"'],
    ['a quote mark at each end', '"Open" in red, then "Closed"'],
    ['one quote mark', 'A 5" cup, seen from above'],
    ['escaped quotes', 'A sign with \\"Open\\" on it,\nat night', 'A sign with "Open" on it,\nat night'],
    ['other escapes', 'Caf\\u00e9\\n"Noir"\\tC:\\dir \\\\ a\\/b', 'Café\n"Noir"\tC:\\dir \\ a/b'],
    ['the name of a field', 'A wall with the words ", "model": x" in white'],
    ['a field as text', 'A wall with ", "model":" on it'],
    ['a whole field as text', 'A wall with "a", "model":"b" on it'],
    ['the name of the prompt', 'Print "a", "prompt":"b" on\npaper'],
    ['braces', 'A screen that shows {"a":"b"}\nin green'],
    ['an end as text', 'A screen with "}\nand "},\nin green'],
  ]) {
    for (const parts of [{}, { after: '' }, { before: '', after: ',\n "model" : "picture-one",\n "aspect" : "1:1"\n' }, { before: '"aspect":"1:1",', after: ',"model":"picture-one",' }, { after: ',"aspect":null' }]) {
      const body = rawBlock(prompt, parts);
      let valid = true;
      try { JSON.parse(body); } catch { valid = false; }
      if (valid) continue;
      assert.equal(shown(`\`\`\`studio\n${body}\n\`\`\``), words, `${why}: ${body}`);
      assert.equal(shown(`Hi.\n\n\`\`\`studio\n${body}\n\`\`\`\n\nA note "to itself"}.`), `Hi.\n\n${words}`, `${why}, with words around the block`);
    }
  }
});

test('the words after a block without its closing backticks, or with none, stay hidden when its prompt has line breaks or quote marks', () => {
  for (const prompt of ['A fox in snow,\nsoft light', 'A sign with "Open" on it', 'A 5" cup\nof tea', 'A {red} "fox"\nin {snow}']) {
    for (const open of ['```studio\n', 'studio\n']) {
      for (const rest of ['', '\n', '\n``', '\n\nEnjoy.', '\n\nA note "to itself"', `\n${rawBlock('a cat')}`]) {
        for (const after of ['', ',"aspect":"1:1"']) assert.equal(shown(`${open}${rawBlock(prompt, { after })}${rest}`), prompt, `${open}${prompt}${rest}`);
      }
    }
  }
  assert.equal(shown('studio\n{"model":"picture-one","prompt":"A 5" cup} on a "table"'), 'A 5" cup} on a "table', 'a brace in the prompt does not end it');
  assert.equal(shown('```studio\n{"model":"picture-one","prompt":"a fox"} Enjoy.'), 'a fox');
  assert.equal(shown('```studio\n{"model":"picture-one","prompt":"a fox","seconds":5,}\n```'), 'a fox', 'an unknown field after a plain prompt');
});

test('a cut-off block shows its prompt up to the cut, and a part of the next field is left out', () => {
  for (const open of ['```studio\n', 'studio\n']) {
    for (const [cut, words] of [
      ['A sign with "Open" on it,\nand a fo', 'A sign with "Open" on it,\nand a fo'], ['A sign with "Open', 'A sign with "Open'], ['a {red}\nfox {one}', 'a {red}\nfox {one}'], ['a fox\nin snow}', 'a fox\nin snow'],
      ['a "b" c\\', 'a "b" c'], ['a\nb\\u00e', 'a\nb'], ['write "a", "model": and then more', 'write "a", "model": and then more'], ['write "a", "aspect":"and then', 'write "a", "aspect":"and then'],
      ['a\nb"', 'a\nb'], ['a\nb","asp', 'a\nb'], ['a\nb","aspect"', 'a\nb'], ['a\nb","aspect":"16:', 'a\nb'],
    ]) assert.equal(shown(`${open}{"model":"picture-one","prompt":"${cut}`), words, cut);
  }
});

test('made-up blocks that are not valid JSON lose no word of their prompt, on screen and in Copy', () => {
  let seed = 7;
  const pick = (list) => list[(seed = (seed * 48271) % 2147483647) % list.length];
  const pieces = ['a fox', 'in snow', '"Open"', '"', '\n', '\n\n', '\r\n', ',', ', ', ':', '{', '}', '{x}', '\\"', '\\n', '\\\\', '"model"', '", "model":', '"a","model":"b"', 'é', '…', 'no text.', '1:1', '`x`'];
  const unescaped = (text) => text.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
  let checked = 0;
  for (let n = 0; n < 6000; n += 1) {
    const prompt = ['One', ...Array.from({ length: 1 + (n % 9) }, () => pick(pieces)), 'end'].join(pick(['', ' ']));
    const body = rawBlock(prompt, pick([{}, { after: '' }, { before: '"aspect":"1:1", ', after: ', "model": "picture-one"' }, { after: ' ,\n"aspect" : "9:16"\n' }, { after: ',' }]));
    try { JSON.parse(body); continue; } catch { /* only blocks that are not valid */ }
    checked += 1;
    for (const text of [`\`\`\`studio\n${body}\n\`\`\``, `\`\`\`studio\n${body}\n\`\`\`\nAfter it.`, `\`\`\`studio\n${body}`]) assert.equal(shown(text), unescaped(prompt), text);
    // In a block that is cut, a quote mark before a closing brace or the next field is the end of the prompt: nothing else can tell.
    if (/"[\s,]*(?:\}|"model")/.test(prompt)) continue;
    const cut = `\`\`\`studio\n${body.slice(0, body.indexOf('"prompt":"') + 10)}${prompt}`;
    assert.equal(shown(cut), unescaped(prompt), cut);
  }
  assert.ok(checked > 4000, `${checked} blocks`);
});

test('a long odd prompt is read in linear time', () => {
  const started = performance.now();
  for (const piece of ['"', '" ', '",', '"}', '"}\n', '","aspect":', '","aspect":"a', '", "aspect":"a","model":"b"', '","a":"b"', '{"', '\\', '"prompt":"', '"},{"model":', '"\n', 'x"'] ) {
    for (const text of [piece.repeat(Math.ceil(120000 / piece.length)), `a"${' '.repeat(60000)}x","aspect"${' '.repeat(60000)}${piece}`, `a","aspect":"${piece}${' '.repeat(60000)}x`]) {
      for (const open of ['```studio\n', 'studio\n']) {
        replyText(`${open}{"prompt":"${text}`, MODELS, true, STRICT);
        replyCopy(`${open}{"prompt":"${text}"}\n\nBye.`, MODELS, STRICT);
      }
    }
  }
  assert.ok(performance.now() - started < 6000, `${performance.now() - started}`);
});

test('a live video card displays the requested shape and actual duration or a non-actionable explanation', async () => {
  const messages = { ...(await import('../lib/i18n/messages/en.mjs')).default, ...(await import('../lib/i18n/messages/app/en/chat.mjs')).default };
  const models = [{ ...MODELS[1], durations: [5,10] }];
  const text = fenced({model:'video-one',prompt:'paper boats',aspect:'16:9'});
  const render = request => renderScenario({ area:'drafts', name:'StudioDraftCards', props:{models,text,request,live:true} },'en',messages);
  assert.match(render('video 9:16 5 seconds'), /9:16.*5s/);
  assert.doesNotMatch(render('three shots 15 seconds'), /<button/);
});
