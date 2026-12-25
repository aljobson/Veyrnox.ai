import test from 'node:test';
import assert from 'node:assert/strict';
import { collections, motionTemplates, readMotion, shotPrompt, startMotion } from '../app/veyrnox/_lib/motionTemplates.mjs';
import { plans, additionalPlans, planTreatment, articleBeats, savedDetails } from '../app/veyrnox/_lib/motionPlans.mjs';
import { goals, starts, filterState } from '../app/veyrnox/_lib/motionDiscovery.mjs';
import { formats } from '../app/veyrnox/_lib/motionFormats.mjs';
import { motionQuote, clipLengths } from '../app/veyrnox/_lib/motionDraft.js';
import { validShotCount, currentPrice } from '../app/veyrnox/_lib/motionSequence.js';
import { framing, readCamera, drawSource, layouts, movements } from '../app/veyrnox/_lib/motionCamera.mjs';
import { mockups, mockSizes, renderMockup } from '../app/veyrnox/_lib/motionMockups.mjs';
import { publicSource, pageDetails } from '../app/veyrnox/_lib/motionLinks.mjs';
import { highlights, clippedCues, clipRange } from '../app/veyrnox/_lib/motionCuts.mjs';
import { POST } from '../app/api/v1/storefront/route.js';

const project=startMotion(motionTemplates[0]);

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
