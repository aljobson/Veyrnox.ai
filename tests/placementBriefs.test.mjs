import test from 'node:test';
import assert from 'node:assert/strict';
import { placementBriefs, placementLooks } from '../lib/i18n/messages/motion/placementBriefs.mjs';
import { commercialProject, finishLayout, finishRatios, selectedAngles, splitScript } from '../app/veyrnox/_lib/commercialProjects.mjs';
import { motionMedia } from '../app/veyrnox/_lib/motionMedia.mjs';
import { readMotion, shotPrompt } from '../app/veyrnox/_lib/motionTemplates.mjs';

test('each placement opens on its own approved film with a complete four-shot script', () => {
  assert.equal(placementBriefs.length, 16);
  for (const field of ['key', 'name', 'template']) {
    assert.equal(new Set(placementBriefs.map(item => item[field])).size, placementBriefs.length);
  }
  for (const brief of placementBriefs) {
    assert.equal(brief.kind, 'video');
    assert.ok(motionMedia(brief.template));
    assert.ok(['9:16', '16:9'].includes(brief.ratio));
    assert.equal(new Set(brief.steps).size, 4);
    assert.deepEqual(splitScript(brief.lines.join('\n')), brief.lines);
    const project = commercialProject(brief);
    assert.deepEqual(readMotion(project), project);
    assert.deepEqual(project.scenes.map(s => s.step), brief.steps);
    assert.deepEqual(project.scenes.map(s => s.line), brief.lines);
    assert.equal(project.ratio, brief.ratio);
    for (const ratio of finishRatios(brief, brief.ratio)) {
      const sample = finishLayout(project, ratio, true, 0, brief);
      assert.deepEqual(readMotion(sample), sample);
      assert.equal(sample.ratio, ratio);
      assert.deepEqual(sample.scenes.map(s => s.line), brief.lines);
    }
  }
});

test('placement lighting applies to each shot and keeps product identifiers out of generated copy', () => {
  assert.equal(placementLooks.size, placementBriefs.length);
  for (const brief of placementBriefs) {
    const looks = placementLooks.get(brief.key);
    assert.equal(looks.length, 2);
    assert.equal(new Set(looks.map(([name]) => name)).size, 2);
    for (const [name, style] of looks) {
      assert.ok(name.trim() && style.trim());
      const draft = commercialProject(brief);
      draft.product = { sku: 'VX-TEST-5431', url: '' };
      draft.elements = { style, productDetail: 'Brushed finish' };
      const project = readMotion(draft);
      assert.deepEqual(project, draft);
      for (const [index, scene] of project.scenes.entries()) {
        const prompt = shotPrompt(project, index, brief.kind);
        assert.ok(prompt.includes(scene.step) && prompt.includes(style));
        assert.ok(prompt.includes(draft.elements.productDetail));
        assert.ok(!prompt.includes(draft.product.sku));
      }
      const reduced = selectedAngles(project, [1, 2]);
      assert.deepEqual(reduced.product, draft.product);
      assert.deepEqual(reduced.scenes.map(s => s.line), [brief.lines[0], brief.lines[3]]);
    }
  }
});
