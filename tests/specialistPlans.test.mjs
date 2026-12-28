import test from 'node:test';
import assert from 'node:assert/strict';
import { specialistPlans, specialistTreatment } from '../lib/i18n/messages/motion/specialistPlans.mjs';
import { motionMedia } from '../app/veyrnox/_lib/motionMedia.mjs';
import { motionTemplates, readMotion, shotPrompt, startMotion } from '../app/veyrnox/_lib/motionTemplates.mjs';

test('specialist plans use distinct reviewed media and three captioned scenes', () => {
  assert.equal(specialistPlans.length, 66);
  for (const field of ['slug', 'template', 'name']) {
    assert.equal(new Set(specialistPlans.map(p => p[field])).size, specialistPlans.length);
  }
  const steps = new Set();
  for (const p of specialistPlans) {
    assert.match(p.slug, /^plan-[a-z0-9-]+$/);
    assert.ok(motionMedia(p.template), p.slug);
    assert.ok(p.group.trim() && p.name.trim() && p.subject.trim() && p.direction.trim());
    assert.equal(p.steps.length, 3);
    assert.equal(p.lines.length, p.steps.length);
    assert.ok(p.lines.every(line => line.trim() && line.length <= 100));
    for (const step of p.steps) {
      assert.ok(step.trim() && !steps.has(step), step);
      steps.add(step);
    }
  }
});

test('plan treatments and per-shot instructions survive a project round trip', () => {
  for (const p of specialistPlans) {
    const item = motionTemplates.find(entry => entry.id === p.template);
    const draft = {
      ...startMotion(item),
      subject: p.subject,
      direction: p.direction,
      ratio: p.ratio,
      treatment: specialistTreatment(p.slug),
      footage: false,
      scenes: p.steps.map((step, i) => ({ step, line: p.lines[i], title: '' })),
    };
    const restored = readMotion(JSON.parse(JSON.stringify(draft)));
    assert.deepEqual(restored, draft, p.slug);
    for (const [i, step] of p.steps.entries()) {
      const prompt = shotPrompt(restored, i);
      assert.ok(prompt.includes(step) && prompt.includes(p.subject) && prompt.includes(p.direction));
      assert.ok(!prompt.includes(p.steps[(i + 1) % 3]));
      if (draft.treatment !== 'realFrame') assert.ok(!prompt.includes('Photoreal live action'));
    }
  }
  assert.equal(specialistTreatment('plan-clay'), 'clayFrame');
  assert.equal(specialistTreatment('plan-anime'), 'drawnFrame');
  assert.equal(specialistTreatment('plan-bar-chart'), 'graphicFrame');
  assert.equal(specialistTreatment('plan-fantasy'), 'dimensionalFrame');
  assert.equal(specialistTreatment('plan-unbox'), 'realFrame');
});
