import test from 'node:test';
import assert from 'node:assert/strict';
import { speechResultCaptions } from '../app/veyrnox/_lib/editorSpeechTiming.mjs';
import { speechEdit, wordChoices, presenterTime } from '../app/veyrnox/_lib/motionVoice.mjs';
import { storyboard, productArchive, sizes, plans } from '../app/veyrnox/_lib/motionPlans.mjs';
import { readMotion, startMotion, motionTemplates, shotPrompt } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { motionDocuments } from '../app/veyrnox/_lib/motionExport.mjs';
import { motionQuote } from '../app/veyrnox/_lib/motionDraft.js';
import { localVideo, templateVideo } from '../app/veyrnox/_lib/motionPlayback.mjs';
import { readProducts } from '../app/veyrnox/_lib/motionProducts.mjs';

test('local clips and catalogue IDs have separate inputs and reject non-video data before creating players', async () => {
  await assert.rejects(templateVideo(new Blob(['not a template'])), /media/);
  await assert.rejects(templateVideo('https://example.org/clip.mp4'), /media/);
  await assert.rejects(localVideo('first-light'), /media/);
  await assert.rejects(localVideo(new Blob(['short'])), /media/);
  await assert.rejects(localVideo(new Blob(['This is plain text'], {type:'video/mp4'})), /media/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(localVideo(new Blob(['unused']),controller.signal),{name:'AbortError'});
});

const project = startMotion(motionTemplates[0]);
const { cues: groups } = speechResultCaptions({ text:'One two three', chunks:[
  {text:'One', timestamp:[.2,.6]}, {text:'two',timestamp:[.7,1.2]}, {text:'three',timestamp:[3,4]},
]},5);

test('recognition retains word timings and maps each selected clip to its original video', () => {
  const { words, cues, spans } = speechEdit(groups,[1,0],true,5);
  assert.deepEqual(cues,[{text:'One two',start:0,end:1},{text:'three',start:1,end:2}]);
  assert.deepEqual(words[1],{text:'two',start:.5,end:1});
  assert.equal(presenterTime({spans,offset:5},1.25),8.25);
  assert.equal(presenterTime({spans,offset:5},2),null);
  const saved = readMotion({...project, cues, words, wordMode:true,captionTop:68,coverBand:true});
  assert.equal(saved.captionTop,68);
  assert.equal(saved.coverBand,true);
  assert.equal(readMotion({...saved,captionTop:82}).captionTop,undefined);
  assert.deepEqual(saved.words, words);
  assert.equal(saved.wordMode,true);
  const pack=motionDocuments(saved);
  assert.equal(JSON.parse(pack['words.json']).words[2].word,'three');
  assert.match(pack['transcript.vtt'],/00:00:01.000 --> 00:00:02.000/);
  assert.equal(readMotion({...saved,words:[{text:'bad',start:1,end:20}]}),null);
});

test('unjoined selections only change captions, with limits on malformed or empty input', () => {
  const { cues, spans } = speechEdit(groups,[1],false,5);
  assert.equal(cues[0].start,3);
  assert.equal(presenterTime({spans,offset:4},.5),4.5);
  assert.throws(()=>speechEdit(groups,[],true,5));
  assert.throws(()=>speechEdit(groups,[1],true,1));
});

test('word review excludes only requested fillers and keeps absolute word boundaries', () => {
  const input=[{...groups[0],words:[{...groups[0].words[0],text:'Um,'},groups[0].words[1]]},groups[1]];
  const { clips,selected }=wordChoices(input,[0],true);
  assert.deepEqual(selected,[1]);
  assert.deepEqual(wordChoices(input,[0],false).selected,[0,1]);
  const edit=speechEdit(clips,selected,true,5);
  assert.deepEqual(edit.cues,[{text:'two',start:0,end:.5}]);
  assert.equal(edit.spans[0].from,.7);
});

test('scene plans keep project elements and framing across saves and reject excessive scripts', () => {
  assert.equal(new Set(plans).size,24);
  assert.equal(Object.keys(sizes).length,12);
  const scenes=storyboard('Camera\nShutter\nLens',['Start','Detail','End'],'Product');
  scenes[0].zoom=120;
  const saved=readMotion({...project,scenes,elements:{place:'Daylight studio'},transition:'fade'});
  assert.equal(saved.scenes[0].zoom,120);
  assert.equal(saved.transition,'fade');
  assert.match(shotPrompt(saved,1),/Daylight studio.*Detail. Shutter/);
  assert.equal(storyboard('x\n'.repeat(9),['one'],'test'),null);
  assert.equal(storyboard('x'.repeat(101),['one'],'test'),null);
});

test('product drafts have numbered archive paths and exclude private captions', async () => {
  const variants=readProducts('Title,SKU,Price\nHat,../example,10\nBag,ABC,12');
  const text=await productArchive(variants,{...project,scenes:[{step:'private-script'}],cues:[{text:'private-speech'}]}).text();
  assert.match(text,/001\/project.json/);
  assert.match(text,/002\/shots.txt/);
  assert.doesNotMatch(text,/private-speech|private-script/);
});

test('starter totals use one live model for every scene and respect model changes', () => {
  const model = { id:'starter', name:'Starter', modality:'text-to-video', takesPrompt:true,
    promptMax:2000, aspects:['9:16','16:9','1:1'], durations:[5], credits:7 };
  const other = {...model,id:'alternative',credits:12};
  for (const item of motionTemplates) {
    const draft = startMotion(item);
    const quote = motionQuote([other,model], draft);
    assert.equal(quote.selected.id,model.id);
    assert.equal(quote.total,21);
    assert.equal(motionQuote([model,other],draft,0,'video',false,other.id).total,36);
  }
  assert.equal(motionQuote([],project).total,null);
  assert.equal(motionQuote([{...model,gated:true}],project).total,null);
  assert.equal(motionQuote([model],project,0,'video',true).total,null);
  const longer = {...project,scenes:[...project.scenes,{step:'x'.repeat(200)}]};
  const limited = {...model,promptMax:shotPrompt(project,0).length};
  assert.equal(motionQuote([limited],longer).total,null);
  assert.equal(motionQuote([limited,other],longer).total,48);
});
