import { filmTime } from '../app/veyrnox/_lib/motionPlayback.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { directoryEntries } from '../app/veyrnox/_lib/projectKits.mjs';
import { finishLayout } from '../app/veyrnox/_lib/commercialProjects.mjs';
import { readMotion, shotPrompt } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { motionMedia, projectFilmSeconds } from '../app/veyrnox/_lib/motionMedia.mjs';
import { buildUseCases } from '../app/veyrnox/_lib/useCaseGroups.mjs';
import { motionText } from '../app/veyrnox/_lib/motionText.js';

const projects = directoryEntries('').filter(entry => entry.brief?.route === 'motionProject');

test('each three-shot project saves a distinct setting while respecting reference details', () => {
  const settings = new Set();
  for (const {project,slug} of projects) {
    const draft = readMotion(project);
    assert.match(draft.direction, /Follow supplied references and user details first/, slug);
    settings.add(draft.direction);
    for (let i=0; i<3; i++) {
      const prompt=shotPrompt(draft,i);
      assert.ok(prompt.includes(draft.direction) && prompt.includes(draft.scenes[i].step),slug);
    }
  }
  assert.ok(settings.size >= 192);
  assert.equal(settings.size,projects.length);
});

test('only reviewed projects replace shared previews and preserve their edit timing', () => {
  const say=motionText(key=>key);
  const cards=['use-cases','video-effects'].flatMap(section=>
    buildUseCases(section,[],[],say).flatMap(group=>group.items));
  const films=new Set();
  for (const {project,brief,slug} of projects) {
    const card=cards.find(c=>new URL(c.href,'https://veyrnox.ai').searchParams.get('motionProject')===slug);
    const seconds=projectFilmSeconds(slug);
    assert.equal(card.sample,!seconds,slug);
    if (!seconds) {
      assert.equal(card.video,motionMedia(project.template)+'.mp4');
      continue;
    }
    assert.equal(brief.preview,slug);
    assert.equal(brief.filmSeconds,seconds);
    const base=motionMedia(slug);
    assert.equal(base,'/motion-previews/film-'+slug);
    assert.equal(card.video,base+'.mp4');
    assert.equal(card.poster,base+'.jpg');
    for (const path of [card.video,card.poster]) {
      assert.ok(statSync(new URL('../public'+path,import.meta.url)).size>0,path);
    }
    const edit=finishLayout(project,project.ratio,true,brief.filmSeconds,brief);
    assert.equal(edit.seconds,seconds);
    assert.equal(edit.transition,'cut');
    assert.equal(finishLayout(project,project.ratio,false,0,brief).seconds,project.seconds);
    films.add(slug);
  }
  assert.ok(films.has('painted-midnight-train-passes-quiet-valley'));
  assert.equal(motionMedia('../film/unknown'),null);
  assert.equal(projectFilmSeconds('__proto__'),null);
});

test('a one-shot edit starts on the selected scene of the film', () => {
  const {brief,project} = projects.find(x => x.brief.filmSeconds);
  const last = {...project, seconds:5, scenes:project.scenes.slice(-1)};
  assert.equal(filmTime(last,0,brief.steps,1),11);
  const reordered = {...project, seconds:4, scenes:[project.scenes[2],project.scenes[0]]};
  assert.equal(filmTime(reordered,1,brief.steps,4.5),0.5);
  assert.equal(filmTime(project,1,undefined,4.5),4.5);
});
