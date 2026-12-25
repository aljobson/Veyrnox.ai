import test from 'node:test';
import assert from 'node:assert/strict';
import { workflows, workflowOffers, workflowQuote } from '../app/veyrnox/_lib/createWorkflows.js';
import { fromApi } from '../app/veyrnox/_lib/useCatalog.js';

const video = { id:'draft', kind:'video', modality:'text-to-video', durations:[5,10,15], credits:12, takesPrompt:true };
const photo = { ...video, modality:'image-to-video', media:{ image:{ required:true, maxFiles:1 } } };
const refs = { ...photo, id:'refs', media:{ image:{ required:true, maxFiles:3 } } };

test('frame workflows distinguish native endpoints, ordered references and one-photo models', () => {
  const native = { ...photo, id:'native', credits:20, media:{ ...photo.media, endImage:{ required:true } } };
  const models = [video, photo, refs, native];
  assert.deepEqual(workflowOffers(models,'frames').map(o => [o.model.id, o.end]), [['native',true],['refs',false]]);
  assert.deepEqual(workflowOffers(models,'restyle').map(o => o.model.id), ['refs']);
  assert.deepEqual(workflowOffers(models,'extend').map(o => o.model.id), ['draft','refs']);
  assert.deepEqual(workflows.extend.samples, [1]);
  assert.deepEqual(workflows.restyle.samples, [0,0.5,1]);
});

test('only usable prompt offers with compatible media can be quoted', () => {
  const blocked = [{ gated:true }, { takesPlan:true }, { isEdit:true }, { takesPrompt:false },
    { credits:0 }, { durations:[] }, { media:{ audio:{ required:true } } }];
  assert.deepEqual(workflowOffers(blocked.map(m => ({ ...video, ...m })), 'film'), []);
  assert.deepEqual(workflowOffers([video], 'constructor'), []);
  const sound = { ...video, modality:'text-to-audio', kind:'audio', id:'suno-sounds', credits:4 };
  assert.deepEqual(workflowOffers([sound,{ ...sound,id:'song' }],'sound').map(o => o.price), [4]);
});

test('workflow price keeps fixed output length separate from billing, including higher resolution', () => {
  const models = fromApi([{ id:'veo-3.1-lite-a1', name:'Lite', modality:'text-to-video', durations:[8], credits:23,
    capabilities:{ inputs:{ prompt:{} }, presentation:{ fixedDurationLabel:'8s' },
      resolutionTiers:{ base:'720p', options:[{ id:'720p', multiplier:1 },{ id:'1080p', multiplier:34/23 }] } } }]);
  const [offer] = workflowOffers(models,'video');
  assert.equal(workflowQuote(offer,8).length,'8s');
  assert.equal(workflowQuote(offer,8).price,23);
  assert.equal(workflowQuote(offer,8,'1080p').price,34);
  assert.equal(workflowQuote(offer,8,'4k').resolution,'720p');
  const [variable] = workflowOffers([video],'video');
  assert.equal(workflowQuote(variable,15).price,36);
  assert.equal(workflowQuote(variable,7).seconds,5);
});
