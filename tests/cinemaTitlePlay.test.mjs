import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';

const FILE = 'app/veyrnox/social-cinema/title/[id]/TitlePage.js';
const id = (n) => `1234567${n}-1234-1234-1234-123456789abc`;
const film = { id: id(0), title: 'Swans', synopsis: 'A quiet lake.', content_type: 'FILM', access: 'free', duration_seconds: 120 };
const episode = (n, access) => ({ id: id(n), title: `Part ${n}`, position: n, access, credits: 5, duration_seconds: 60 });

function render(title) {
  const f = fixture('en', '/social-cinema', { signedIn: true, states: { [FILE]: [title, 'ready', 'version', false, '', ''] }, expose: {} });
  return f.render(React.createElement(f.load(FILE).TitlePage, { id: title.id }));
}
const watchLinks = (html) => [...html.matchAll(/href="([^"]*\/social-cinema\/watch\/[^"]*)"/g)].map((match) => match[1]);

test('a film you can watch has one Play, straight after its description, and is not listed twice', () => {
  const html = render(film);
  assert.equal(watchLinks(html).length, 1);
  assert.ok(html.indexOf('A quiet lake.') < html.indexOf('/social-cinema/watch/'));
  assert.equal(html.split('A quiet lake.').length - 1, 1);
});

test('a locked film keeps its unlock row and offers no Play', () => {
  const html = render({ ...film, access: 'locked', credits: 5 });
  assert.equal(watchLinks(html).length, 0);
  assert.match(html, /<li[^>]*>[\s\S]*Swans[\s\S]*<button/);
});

test('a series leads with its first watchable episode and still lists every episode', () => {
  const html = render({ ...film, content_type: 'SERIES', seasons: [{ id: 's', position: 1, episodes: [episode(1, 'locked'), episode(2, 'free'), episode(3, 'free')] }] });
  const links = watchLinks(html);
  assert.ok(links[0].includes(id(2)));
  assert.equal(links.length, 3);
  for (const n of [1, 2, 3]) assert.ok(html.includes(`${n}. Part ${n}`));
});

test('the series Play names its season, and is described by the text beside it', () => {
  const html = render({ ...film, content_type: 'SERIES', seasons: [
    { id: 's1', position: 1, episodes: [{ ...episode(1, 'locked') }] },
    { id: 's2', position: 2, episodes: [{ ...episode(2, 'free'), position: 1 }] },
  ] });
  const [, link, line] = html.match(/(<a[^>]*\/social-cinema\/watch\/[^>]*>)[^<]*<\/a><p([^>]*>[^<]*)<\/p>/);
  assert.match(line, /Season 2, episode 1 · Part 2/i);
  assert.doesNotMatch(link, /aria-label=/);
  assert.equal(link.match(/aria-describedby="([^"]*)"/)[1], line.match(/id="([^"]*)"/)[1]);
});
