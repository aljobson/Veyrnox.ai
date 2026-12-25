import test from 'node:test';
import assert from 'node:assert/strict';
import { filmTools, filmToolHref, processingLimit } from '../app/veyrnox/_lib/filmTools.mjs';
import { filmPass } from '../app/veyrnox/_lib/filmPass.mjs';
import { finishingCopy } from '../lib/i18n/messages/motion/finishing.mjs';
import { workflowOffers } from '../app/veyrnox/_lib/createWorkflows.js';
import { readUpscaleInput, upscaleFits } from '../app/veyrnox/_lib/upscaleInput.mjs';
import { assembleTimeline } from '../app/veyrnox/_lib/workflowAssembly.mjs';
import { sequenceEnd } from '../app/veyrnox/_lib/editorSequence.mjs';

test('video tools have distinct, labelled local links and bounded processing times',()=>{
  assert.equal(new Set(filmTools.map(filmToolHref)).size,filmTools.length);
  for(const tool of filmTools){
    const url=new URL(filmToolHref(tool),'https://veyrnox.ai');
    assert.equal(url.pathname,'/app/create');
    assert.deepEqual(Object.fromEntries(url.searchParams),{workflow:'video',finish:'1',filmTool:tool});
    assert.ok(finishingCopy['film.'+tool]);
  }
  assert.equal(processingLimit('interpolate'),10);
  assert.equal(processingLimit('stabilize'),30);
  assert.equal(processingLimit('glow'),10);
});

test('2x orders accept only live eligible offers and enforce image limits inclusively',()=>{
  const item={id:'topaz-upscale',kind:'image',modality:'image-to-image',credits:25,media:{image:{required:true,maxFiles:1}}};
  const offers=workflowOffers([item,{...item,id:'upscale-2x-clean',credits:5},
    {...item,id:'other'}, {...item,gated:true}, {...item,premium:true}, {...item,takesPrompt:true}], 'upscale');
  assert.deepEqual(offers.map(x=>x.price),[5,25]);
  assert.deepEqual(workflowOffers([item],'edit'),[]);
  const photo={width:2048,height:1024,bytes:1024};
  assert.equal(upscaleFits({maxPixels:6000000},photo),true);
  assert.equal(upscaleFits({maxPixels:6000000},{...photo,width:3000,height:2001}),false);
  assert.equal(upscaleFits({maxSide:1024},photo),false);
  assert.equal(upscaleFits({maxBytesExclusive:1024},photo),false);
  assert.equal(upscaleFits({maxSide:2048},photo),true);
});

test('last-frame hold is silent, repeat keeps the original audio and both respect 60s',()=>{
  const source={id:'clip',kind:'video',frames:60,width:384,height:216,hasAudio:true,name:'source.mp4'};
  const make=(continuation,clip=source)=>assembleTimeline('extend',[clip],{seconds:1,aspect:'source',audio:true,effect:'none',transition:'cut',continuation});
  const held=make('hold');
  assert.equal(sequenceEnd(held),90);
  assert.equal(held.video[1].freezeFrame,59);
  assert.equal(held.video[1].volume,0);
  assert.equal(make('loop').video[1].volume,1);
  assert.equal(sequenceEnd(make('loop')),120);
  assert.throws(()=>make('loop',{...source,frames:930}),/limit/);
  assert.throws(()=>make('join'),/invalid/);
});

test('neutral pass is free and full desaturation removes colour without changing alpha',()=>{
  assert.equal(filmPass({picture:{},repair:{}}),null);
  const data=new Uint8ClampedArray([192,40,15,132]);
  filmPass({picture:{saturation:-100}})({getImageData:()=>({data}),putImageData(){}},1,1);
  assert.equal(data[0],data[1]);
  assert.equal(data[0],data[2]);
  assert.equal(data[3],132);
});

test('fixed text repair blends clean neighbouring rows and leaves the rest alone',()=>{
  const data=Uint8ClampedArray.from([10,10,10,255,250,250,250,255,30,30,30,255]);
  filmPass({repair:{on:true,x:0,y:33,width:100,height:33,feather:0,blur:0}})({
    getImageData:()=>({data}),putImageData(){}},1,3);
  assert.deepEqual([...data],[10,10,10,255,20,20,20,255,30,30,30,255]);
});

test('reject unreadable or oversized image headers before allocating a bitmap', async()=>{
  const png = Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,32,0,0,0,32,0]);
  for (const bytes of [png,png.slice(0,10)]) {
    await assert.rejects(readUpscaleInput(new Blob([bytes],{type:'image/png'})),/^Error: invalid$/);
  }
});
