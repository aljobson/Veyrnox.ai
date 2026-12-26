import test from 'node:test';
import assert from 'node:assert/strict';
import { collections, motionTemplates, readMotion, shotPrompt, startMotion } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { plans, additionalPlans, planTreatment, articleBeats, savedDetails } from '../app/veyrnox/_lib/motionPlans.mjs';
import { goals, starts, filterState } from '../app/veyrnox/_lib/motionDiscovery.mjs';
import { formats, outputSize, videoSizes, stillSizes } from '../app/veyrnox/_lib/motionFormats.mjs';
import { motionQuote, motionPricing, clipLengths, clipSummary, withClipTiming } from '../app/veyrnox/_lib/motionDraft.js';
import { validShotCount, currentPrice, planSequence, planVersions, runSequence } from '../app/veyrnox/_lib/motionSequence.js';
import { framing, readCamera, drawSource, layouts, movements } from '../app/veyrnox/_lib/motionCamera.mjs';
import { mockups, mockSizes, renderMockup } from '../app/veyrnox/_lib/motionMockups.mjs';
import { publicSource, pageDetails } from '../app/veyrnox/_lib/motionLinks.mjs';
import { highlights, clippedCues, clipRange } from '../app/veyrnox/_lib/motionCuts.mjs';
import { POST } from '../app/api/v1/storefront/route.js';
import { artDirections, artProject } from '../app/veyrnox/_lib/motionArt.mjs';
import { amplitudeBars } from '../app/veyrnox/_lib/motionVoice.mjs';
import { sequences, campaignDraft, campaignFormats } from '../app/veyrnox/_lib/motionCampaign.mjs';
import { projects, openProject } from '../app/veyrnox/_lib/motionProjects.mjs';

const project=startMotion(motionTemplates[0]);

test('all 250 project links resolve to distinct, editable, unpriced drafts',()=>{
  assert.equal(new Set(projects.map(row=>row.slug)).size,250);
  assert.equal(new Set(projects.map(row=>row.subject)).size,250);
  for(const row of projects){
    assert.match(row.slug,/^[a-z0-9-]+$/);
    const base=startMotion(motionTemplates.find(item=>item.id===row.template));
    const draft=openProject(row,base);
    assert.deepEqual(readMotion(draft),draft);
    assert.equal(draft.footage,false);
    assert.equal(draft.credits,undefined);
    const prompts=draft.scenes.map((_,i)=>shotPrompt(draft,i));
    assert.equal(new Set(prompts).size,3);
    assert.ok(prompts.every(prompt=>prompt.includes(row.subject)));
  }
});

test('file dimensions preserve orientation and do not alter the generation request',()=>{
  const changed=readMotion({...project,movieSize:'1080p',frameSize:'4K'});
  assert.deepEqual(outputSize('9:16',changed.movieSize,videoSizes),[1080,1920]);
  assert.deepEqual(outputSize('9:16',changed.frameSize,stillSizes),[2304,4096]);
  assert.deepEqual(outputSize('16:9','4K',videoSizes),[3840,2160]);
  assert.deepEqual(outputSize('1:1','constructor',videoSizes),[1080,1080]);
  assert.equal(shotPrompt(changed,0),shotPrompt(project,0));
});

test('all campaign placements reopen with copy and framing without inheriting private notes',()=>{
  const copy={product:'Bag',hook:'Ready?',detail:'Canvas',offer:'Includes strap',action:'Explore'};
  const original={...project,direction:'private note',elements:{prop:'private note'}};
  assert.equal(sequences.length,17);
  assert.equal(campaignFormats.length,7);
  for(const angle of sequences.keys()){
    const drafts=campaignFormats.map((ratio,i)=>{
      const draft=readMotion(campaignDraft(original,copy,angle,i));
      assert.equal(draft.ratio,ratio);
      assert.equal(draft.scenes[3].line,copy.action);
      assert.deepEqual(draft.scenes.map(scene=>scene.step),sequences[angle]);
      assert.doesNotMatch(JSON.stringify(draft),/private note/);
      return JSON.stringify(draft);
    });
    assert.equal(new Set(drafts).size,7);
  }
});

test('each image treatment survives review and uses distinct views for a coordinated set',()=>{
  assert.equal(new Set(artDirections.map(item=>item.direction)).size,51);
  for(const item of artDirections){
    const draft=artProject(project,'Ceramic cup',item.direction,true);
    const resumed=readMotion(JSON.parse(JSON.stringify(draft)));
    const prompts=draft.scenes.map((scene,i)=>shotPrompt(resumed,i,'image'));
    assert.equal(new Set(prompts).size,draft.scenes.length);
    assert.ok(prompts.every(text=>text.includes(item.direction) && text.includes('Ceramic cup')));
    assert.equal(shotPrompt(draft,0,'image'),shotPrompt(resumed,0,'image'));
    assert.equal(artProject(project,'Cup',item.direction,false).scenes[0].step,'');
  }
});

test('waveform uses the edited audio window, excluding trimmed content',()=>{
  const samples=new Float32Array(48000).fill(1);
  samples.fill(0,12000,24000);
  const track={audio:{sampleRate:48000,getChannelData:()=>samples},volume:1,
    spans:[{start:0,end:.25,from:.25},{start:.25,end:.5,from:.7}],visual:'bars'};
  assert.ok(amplitudeBars(track,.25).every(value=>value===0));
  assert.equal(amplitudeBars(track,.5).at(-1),1);
  assert.ok(amplitudeBars(track,2).every(value=>value===0));
  assert.equal(amplitudeBars({...track,visual:''},.5),null);
});

test('clip ranges survive save and load, exclude captions outside the range and retime subtitles',()=>{
  const trim={from:4,to:6.5};
  assert.deepEqual(readMotion({...project,trim}).trim,trim);
  assert.deepEqual(clipRange({...project,trim:{from:4,to:99}}),{from:0,to:9});
  const cues=[{start:0,end:1,text:'Intro'},{start:3.5,end:5,text:'Travel now?'},{start:5.2,end:7,text:'Pack a bag.'}];
  const [pick]=highlights(cues,6,'TRAVEL');
  assert.equal(pick.from,3.5);
  assert.equal(pick.to,7);
  assert.deepEqual(highlights(cues,6,'missing'),[]);
  assert.deepEqual(clippedCues(cues,trim),[{start:0,end:1,text:'Travel now?'},{start:1.2,end:2.5,text:'Pack a bag.'}]);
});

test('public source links are fixed to supported origins and canonical public detail paths',()=>{
  for(const path of ['amazon.com/dp/B012345678','etsy.com/listing/123456/item','ebay.com/itm/123456789012',
    'www.tiktok.com/view/product/1234567890','www.mercadolibre.com.mx/p/MLM123456','twitter.com/example/status/123456',
    'soundcloud.com/example/track','linkedin.com/posts/test-activity-123456789-post']){
    const source=publicSource('https://'+path+'?token=value#section');
    assert.ok(source,path);
    assert.ok(!source.url.includes('?')&&!source.url.includes('#'));
    assert.deepEqual(publicSource(source.url),source);
  }
  for(const path of ['amazon.com.invalid/dp/B012345678','x.com/invalid','user@etsy.com/listing/123456','soundcloud.com/a/b/c','ebay.com:444/itm/123456789012'])
    assert.equal(publicSource('https://'+path),null);
  assert.throws(()=>pageDetails('<title>Unknown</title>',{kind:'post'}));
});

test('signed-in metadata lookup returns text only and declines redirects and non-HTML responses',async t=>{
  const request=()=>new Request('https://veyrnox.ai/api/v1/storefront',{method:'POST',
    headers:{'x-veyrnox-auth-id':crypto.randomUUID()},body:JSON.stringify({url:'https://amazon.com/dp/B012345678?ref=shop'})});
  const fetch=t.mock.method(globalThis,'fetch',(url,options)=>{
    assert.equal(url,'https://www.amazon.com/dp/B012345678');
    assert.equal(options.redirect,'manual');
    assert.equal(options.credentials,'omit');
    return new Response('<meta content="Cedar &amp; canvas" property="og:title"><meta name="description" content="A bag"><meta property="product:price:currency" content="CAD"><meta property="product:price:amount" content="23.00"></head><img src="/ignored">',{headers:{'Content-Type':'text/html; charset=utf-8'}});
  });
  const {items:[item]}=await (await POST(request())).json();
  assert.equal(item.title,'Cedar & canvas');
  assert.equal(item.price,'CAD 23.00');
  assert.equal(item.description,'A bag');
  assert.equal(fetch.mock.callCount(),1);
  fetch.mock.mockImplementation(()=>Response.redirect('https://example.com/'));
  assert.equal((await POST(request())).status,422);
  fetch.mock.mockImplementation(()=>Response.json({title:'wrong content'}));
  assert.equal((await POST(request())).status,422);
});

test('framing follows custom endpoints and project imports accept only supported adjustments',()=>{
  const camera={move:'custom',x:90,y:20,z:145,look:'bw',light:115,layout:'quad',flip:true};
  const scene={...project.scenes[0],camera,zoom:120,horizontal:10,vertical:80};
  const loaded=readMotion({...project,scenes:[scene,...project.scenes.slice(1)]});
  assert.deepEqual(loaded.scenes[0].camera,camera);
  assert.deepEqual(framing(scene,0,false),{x:.1,y:.8,z:1.2,roll:0});
  const end=framing(scene,1,true);
  assert.ok(Math.abs(end.y-.2)<1e-8 && end.x===.9 && end.z===1.45);
  assert.deepEqual(readCamera({move:'bad',look:'constructor',layout:[],x:101,y:-1,z:99,flip:'true',light:201}),{});
  for(const move of movements) for(const t of [0,.5,1]){
    const frame=framing({camera:{move}},t,true);
    assert.ok(frame.z>=1 && frame.x>=0 && frame.x<=1 && frame.y>=0 && frame.y<=1);
  }
});

test('all layouts and artwork formats draw media and balance canvas transforms',()=>{
  const photo={width:1000,height:1500};
  let calls=0,depth=0;
  const gradient={addColorStop(){}};
  const ctx=new Proxy({
    save(){depth++}, restore(){depth--},
    createLinearGradient:()=>gradient,createRadialGradient:()=>gradient,
    drawImage(source,...coords){assert.equal(source,photo);assert.ok(coords.every(Number.isFinite));calls++},
  },{get:(obj,k)=>obj[k]??(()=>{})});
  for(const [width,height] of Object.values(mockSizes)){
    ctx.canvas={width,height};
    for(const layout of layouts){
      calls=0;
      drawSource(ctx,{camera:{layout,move:'pull',look:'stage'}},0,.4,[photo]);
      assert.equal(calls,({quad:4,duo:2,strip:3,tiles:9,pair:2,mirror:2})[layout]??1);
      assert.equal(depth,0);
    }
    for(const product of mockups){
      calls=0;
      renderMockup(ctx,photo,{product,scale:100,rotation:10,contain:true,surface:'#fff',background:'#111'});
      assert.ok(calls>0,product);
      assert.equal(depth,0);
    }
  }
});
const model={id:'sample',modality:'text-to-video',takesPrompt:true,aspects:['9:16'],promptMax:2000,durations:[5,10],credits:9};

test('the clip slider shows delivered seconds and preserves fixed model billing', () => {
  const lite = {...model,id:'veo-3.1-lite-kie',durations:[5],credits:3,presentation:{fixedDurationLabel:'8s'}};
  const flex = {...model,durations:[5,10,15,20,30]};
  const models = [lite,flex];
  assert.deepEqual(clipLengths(models,project,0,false),[5,8,10,15,20,30]);
  const quote = seconds => motionQuote(models,project,0,'video',false,'',seconds);
  assert.equal(quote(5).selected.id, flex.id);
  assert.equal(quote(8).selected.id, lite.id);
  assert.equal(quote(8).selected.draft.durationSeconds,5);
  assert.equal(quote(8).total,3*project.scenes.length);
  assert.equal(quote(30).total,54*project.scenes.length);
  assert.equal(currentPrice(planSequence(project,'video',quote(8).selected),models),true);
  const say = (key,vars) => key === 'clips' ? vars.count+' × '+vars.length : vars.seconds+' seconds';
  assert.equal(clipSummary(say,3,'30s'),'3 × 30s = 90 seconds');
  assert.equal(clipSummary(say,1,'8s'),'8s');
  assert.equal(clipSummary(say,3,'about 8s'),'3 × about 8s');
});

test('clip choices require every shot to fit and keep the photo in the sequence', () => {
  const photo = {...model,id:'photo',modality:'image-to-video',media:{image:{required:true}},durations:[5,30]};
  const draft = {...project,scenes:project.scenes.map((scene,i)=>i===1 ? {...scene,step:'Longer scene '.repeat(10)} : scene)};
  const short = {...photo,id:'short',durations:[20],promptMax:shotPrompt(draft,0).length};
  const models = [photo,short,model];
  assert.deepEqual(clipLengths(models,draft,0,true),[5,30]);
  assert.deepEqual(clipLengths(models,draft,0,false),[5,10]);
  const quote = motionQuote(models,draft,0,'video',true,'',30);
  const references = draft.scenes.map(()=>crypto.randomUUID());
  const plan = planSequence(draft,'video',quote.selected,references);
  assert.equal(plan.seconds,30);
  assert.deepEqual(plan.references,references);
  assert.equal(currentPrice(plan,models),true);
  assert.equal(currentPrice({...plan,references:null},models),false);
});

test('starter assembly retains full shot length through project reload and respects timed edits', () => {
  for (const seconds of [5,8,10,15,20,30]) {
    const timed = withClipTiming(project,seconds+'s');
    assert.equal(timed.seconds,seconds);
    const recovered = readMotion(JSON.parse(JSON.stringify(timed)));
    assert.equal(clipRange(recovered).to,seconds * project.scenes.length);
  }
  assert.equal(withClipTiming(project,'about 12s'),project);
  assert.equal(withClipTiming({...project,trim:{from:1,to:4}},'30s').seconds,project.seconds);
  assert.equal(withClipTiming({...project,cues:[{start:0,end:1,text:'cue'}]},'30s').seconds,project.seconds);
});

test('manual choices constrain length and mapped seconds retain the quoted billing unit', () => {
  const mapped = {...model,id:'mapped',durations:[5],presentation:{durationByOption:{5:'6'}}};
  const flex = {...model,id:'flex',durations:[5,10,15,20,30],credits:15};
  const models = [mapped,flex,model];
  const price = (choice,length) => motionPricing(models,project,0,'video',false,choice,length);
  assert.deepEqual(price('',null).lengths,[5,6,10,15,20,30]);
  assert.deepEqual(price('mapped',30).lengths,[6]);
  assert.equal(price('mapped',30).selected.id,'mapped');
  assert.deepEqual(price('sample',30).lengths,[5,10]);
  assert.equal(price('sample',30).selected.id,'sample');
  assert.equal(price('flex',10).selected.id,'flex');
  assert.equal(price('flex',10).offers.find(offer=>offer.id==='mapped').length,'6s');
  assert.equal(price('',30).selected.id,'flex');
  const quote = price('mapped',6);
  assert.equal(quote.selected.length,'6s');
  assert.equal(quote.selected.draft.durationSeconds,5);
  assert.equal(quote.total,9 * project.scenes.length);
  const plan = planSequence(withClipTiming(project,quote.selected.length),'video',quote.selected);
  assert.equal(currentPrice(plan,models),true);
  assert.equal(currentPrice({...plan,seconds:6},models),false);
  assert.equal(currentPrice({...plan,length:'5s'},models),false);
  assert.equal(currentPrice(plan,[{...mapped,presentation:{durationByOption:{5:'7'}}}]),false);
});

test('a local reference uses image pricing on every clip, including a retake', async () => {
  const image = { ...model, id:'photo', modality:'image-to-video', media:{image:{required:true}}, credits:15, aspects:null };
  const quote = motionQuote([model,image],project,0,'video',true);
  assert.equal(quote.total,15*project.scenes.length);
  const file = new File(['fixture'],'photo.jpg',{type:'image/jpeg'});
  const plan = planSequence(project,'video',quote.selected,null,file);
  assert.equal(currentPrice(plan,[image]),true);
  assert.equal(currentPrice(plan,[model]),false);
  assert.equal(currentPrice(plan,[{...image,credits:16}]),false);
  const take = planVersions(project,'video',quote.selected,0,1,null,file);
  assert.equal(currentPrice(take,[image]),true);
  // A File is never eligible for persistence or submission, even on a paid press.
  await assert.rejects(runSequence(plan,{approved:true, consent:true}),/source/);
  const { file: local, ...draft } = plan;
  assert.equal(local,file);
  const upload = 'uploads/'+crypto.randomUUID()+'/'+crypto.randomUUID()+'.jpg';
  assert.equal(currentPrice({...draft,upload},[image]),true);
  await assert.rejects(runSequence({...draft,upload:'https://example.com/photo.jpg'},{}),/source/);
  await assert.rejects(runSequence({...draft,upload,references:[crypto.randomUUID()]},{}),/source/);
});

test('all goals and starting tools resolve to real catalogue entries',()=>{
  for(const list of Object.values(goals)) {
    assert.ok(list.every(group=>collections.some(item=>item.id===group)));
  }
  for(const [,id] of starts) assert.ok(motionTemplates.some(template=>template.id===id));
  assert.deepEqual(filterState(new URLSearchParams('goal=shop&collection=motion-all&frame=1:1'),collections),
    {expanded:true,group:'',intent:'shop',aspect:'1:1'});
  assert.equal(filterState(new URLSearchParams('goal=constructor&frame=invalid'),collections).expanded,false);
});

test('story choices, saved fields, render treatment and each workspace format survive review',()=>{
  assert.equal(new Set([...plans,...additionalPlans]).size,89);
  assert.equal(Object.keys(formats).length,10);
  for (const ratio of Object.keys(formats)) {
    const restored=readMotion({...project,ratio,treatment:planTreatment('clay'),elements:{productDetail:'Canvas case'}});
    assert.equal(restored.ratio,ratio);
    assert.match(shotPrompt(restored,0),/Canvas case.*clay figures/);
  }
  const record={name:'Shop',details:{prop:'  Coat  ',url:'ignored'}};
  assert.deepEqual(savedDetails([record]),[{name:'Shop',details:{prop:'Coat'}}]);
  assert.equal(savedDetails([{name:'Invalid',details:{prop:'x'.repeat(101)}}]),null);
  const lines=articleBeats(Array.from({length:26},(_,i)=>'Line '+i+'.').join(' ')).split('\n');
  assert.equal(lines.length,8);
  assert.equal(lines[0],'Line 0.');
  assert.equal(lines.at(-1),'Line 25.');
  assert.ok(articleBeats('a'.repeat(1600)).split('\n').every(line=>line.length<=100));
});

test('duration selection and version count retain the quoted model and charge ceiling',()=>{
  assert.deepEqual(clipLengths([model],project,0,false),[5,10]);
  const quote=motionQuote([model],project,0,'video',false,'',10);
  assert.equal(quote.selected.draft.durationSeconds,10);
  assert.equal(motionQuote([model],project,0,'video',false,'',20).total,null);
  const plan={model:model.id,project,kind:'video',variantScene:2,shots:Array.from({length:4},()=>({})),
    seconds:10,aspect:'9:16',length:'10s',credits:quote.selected.credits};
  assert.equal(currentPrice(plan,[model]),true);
  assert.equal(currentPrice(plan,[{...model,credits:99}]),false);
  assert.equal(currentPrice(plan,[{...model,durations:[5]}]),false);
  assert.equal(validShotCount({...plan,variantScene:3},project),false);
  assert.equal(validShotCount({...plan,shots:[]},project),false);
  assert.equal(validShotCount({...plan,shots:[...plan.shots,{}]},project),false);
  assert.equal(validShotCount({...plan,garment:[{},{}]},project),false);
  const fixed={...model,presentation:{fixedDurationLabel:'8s'},durations:[5]};
  assert.deepEqual(clipLengths([fixed],project,0,false),[]);
  assert.equal(currentPrice({...plan,length:'8s',seconds:5,credits:9},[fixed]),true);
});
