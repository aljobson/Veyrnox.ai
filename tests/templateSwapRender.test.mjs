import { promptCount } from './helpers/promptCount.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { translator } from '../lib/i18n/translate.mjs';
import { swapImageCounts, swapFullBody } from '../app/veyrnox/_lib/templateSwapClient.mjs';
import * as templateSwapOffer from '../app/veyrnox/_lib/templateSwapOffer.js';
import * as offeredDurations from '../app/veyrnox/_lib/templateOfferedDurations.js';
const t = translator('en');
let available = false;
const offer = { id:'test',model:'kling-o1-reference',credits:73,durationSeconds:5,images:2,role:'the dancer' };
const model = {id:offer.model,name:'Catalog O1 label'};
let catalogModels = [model], swapAttempts = [];
const preset = {id:'test',name:'Template',category:'swap',model:'Legacy model',needs:'legacy input',prompt:'Legacy prompt',sourcePromptStatus:'recorded'};
function load(file, mocks) {
  const mod={exports:{}};
  const output=ts.transpileModule(readFileSync(new URL('../'+file,import.meta.url),'utf8'), {fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  new Function('require','module','exports',output)(id=>{
    if (id === './HardPaywallFlag') return { usePaidPress: () => (_, send) => send, useOfferBalance: () => 1000 };
    if(id==='react') return mocks.react || React;if(id==='react/jsx-runtime') return jsx;
    if(Object.hasOwn(mocks,id)) return mocks[id];
    throw Error(`missing mock ${id} in ${file}`);
  },mod,mod.exports);return mod.exports;
}
const shared = {
  '../../../components/I18nProvider.jsx':{useI18n:()=>({t})},
  '../_lib/useTemplateSwapAvailable.js':{useTemplateSwapAvailable:()=>({id:'test',offer:available?offer:null,loading:false})},
  '../_lib/useCatalog.js':{useCatalog:()=>({models:catalogModels,live:true})},
  '../_lib/templateSwapOffer.js':templateSwapOffer,
};
const boundary=load('app/veyrnox/_components/TemplateSwapBoundary.js',shared);
const attempts={SwapAttemptStatus:()=>null,swapControl:'min-h-11'};
const composer=load('app/veyrnox/_components/SwapComposer.js',{
  ...shared,'../_lib/useSwapDraft.js':{useSwapDraft:()=>({accountId:'A',attempts:swapAttempts})},
  '../_lib/templateSwapRuntime.js':{swapActions:{}},'../_lib/templateSwapClient.mjs':{swapErrorKey:()=>'',unsettled:()=>false,swapImageCounts,swapFullBody},
  '../_lib/useOnlineStatus.js':{useOnlineStatus:()=>true},'./SwapAttemptStatus.js':attempts,'./TemplatePhotoExample.js':{TemplatePhotoExample:()=>null},
  './TemplateSwapBoundary.js':{useResolvedSwap:()=>null},
});
const recipe=load('app/veyrnox/_components/TemplateRecipe.js',{
  ...shared,'./TemplateSwapBoundary.js':boundary,'./SwapAttemptStatus.js':attempts,'./TemplatePhotoExample.js':{TemplatePhotoExample:()=>null},
  '../../../lib/i18n/presetSteps.mjs':{presetStep:()=>''},'next/link':{default:'a',__esModule:true},
  '../_lib/templatePromptDisplay': { useTemplatePromptDisplay: () => ({ hidden: false, revealed: false, unedited: false, reveal() {} }) }, './TemplatePromptReady': { TemplatePromptReady: () => null }, '../_lib/useSwapSceneAvailable':{useSwapSceneAvailable:()=>true},'../_lib/useTemplateClipAvailable':{useTemplateClipAvailable:()=>null},
  './PromptCount':promptCount,'../_lib/templateDraft':{TEMPLATE_PROMPT_MAX:2000},'../_lib/templateSourceBlock':{templateSourceUnsupported:()=>true},
  '../../../lib/templatePromptPlaceholder.js':{isTemplatePromptPlaceholder:()=>false},'../_lib/privateTemplatePrompt.js':{ownPromptOf:()=>''},
  '../_lib/templateOfferedDurations.js':offeredDurations,'../_lib/filmStudioSwitch':{FILM_STUDIO_ENABLED:false},'../_lib/tokens':{MODELS:catalogModels,templateModelId:()=>model.id},
  './UseTemplate':{UseTemplate:({templateSwap})=>templateSwap?React.createElement(composer.SwapComposer,{offer:templateSwap}):React.createElement('span',null,'Legacy composer')},
});
const noop=()=>null;
const page=load('app/veyrnox/presets/[id]/page.js',{
  '../../_lib/privateTemplateRecipe.js':{privateTemplateRecipe:x=>x},'../../../../lib/templatePromptPrivacy.js':{templatePromptsPrivate:()=>false},'../../_lib/templatePromptVisibility.js':{isVideoTemplate:()=>true},
  '../../_components/TemplateSwapBoundary.js':boundary,'../../../../lib/i18n/translate.mjs':{tOr:(t,k,f)=>t.messages[k]?t(k):f},
  '../../../../lib/publicModelIds.js':{publicModelId:x=>x},
  '../../../../lib/templateFraming.js':{templateSourceAspect:()=>null},'../../../../lib/i18n/server':{getT:async()=>({locale:'en',t})},
  '../../../../lib/i18n/metadata.mjs':{},'../../../../lib/i18n/rich':{rich:(text,v)=>React.createElement(React.Fragment,null,text.replace('{model}',''),v.model)},
  '../../../../lib/i18n/locales.mjs':{localizedHref:(_,p)=>p},'next/link':{default:'a',__esModule:true},'next/navigation':{notFound(){throw Error('404');}},'next/server':{},
  '../../_components/NavBar':{MarketingNav:noop},'../../_components/Main':{Main:({children})=>React.createElement('main',null,children)},
  '../../_components/TemplateRecipe':recipe,'../../_components/FilmPlayer':{FilmPlayer:noop},'../../_components/ClipBadge':{ClipBadge:noop},
  '../../_lib/showcase':{SHOWCASE_CLIPS:{}},'../../_lib/tokens':{presetTitle:x=>x,templateModelId:()=> 'legacy',MODELS:[{id:'legacy',name:'Legacy runs-on'}]},'../../_lib/templateCardOffer.js':{templateModelName:()=>'Legacy runs-on'},
  '../../_lib/templateOfferedDurations.js':offeredDurations,'../../_lib/templateIds.js':{publicTemplateId:x=>x},'../../_lib/templates':{ALL_TEMPLATES:[preset],templateById:()=>preset},
  '../../_lib/duplicateTemplateIds.js':{duplicateKeeperId:()=>null},'../../_lib/imageTemplates.js':{IMAGE_TEMPLATES:[]},'../../_lib/templateRecipe.js':{templateRecipe:x=>x},
  '../../_components/TemplateImage':{TemplateImage:noop},'../../_lib/templateRecreate.js':{templateRecreateEnabled:()=>false},'../../../seo':{},
});
test('complete public page replaces legacy notice, CTA, model and inputs only on availability 200',async()=>{
  for(const enabled of [false,true]){
    available=enabled;
    const html=renderToStaticMarkup(await page.default({params:Promise.resolve({id:'test'})}));
    for(const marker of ['data-source-unsupported','data-swap-scene-cta','Legacy runs-on','legacy input','Legacy composer']) assert.equal(html.includes(marker),!enabled,marker);
    for(const marker of ['data-swap-composer','Catalog O1 label','73 credits','the dancer']) assert.equal(html.includes(marker),enabled,marker);
    if(enabled) assert.equal((html.match(/type="file"/g)||[]).length,1);
  }
});
test('Create preset and template query use shared availability and catalog-only presentation',()=>{
  for(const query of ['preset=test','template=test','template_id=test']){
    const entry=load('app/veyrnox/_components/SwapCreateEntry.js',{
      'next/navigation':{useSearchParams:()=>new URLSearchParams(query)},'./ClipToolEntry.js':{ClipToolEntry:()=>null},'./TemplateSwapBoundary.js':boundary,'./SwapComposer.js':composer,'./SwapAttemptStatus.js':attempts,'./TemplatePhotoExample.js':{TemplatePhotoExample:()=>null},'./SwapTemplatePreview.js':{SwapTemplatePreview:()=>null},
    });
    for(const enabled of [false,true]){
      available=enabled;
      const html=renderToStaticMarkup(React.createElement(entry.SwapCreateEntry,null,React.createElement('div',null,'Legacy Create')));
      assert.equal(html.includes('data-swap-composer'),enabled);assert.equal(html.includes('Legacy Create'),!enabled);
    }
  }
});
test('an intentionally unlisted swap model keeps its reviewed template usable',()=>{
  available=true; catalogModels=[];
  swapAttempts=[{key:'ready',state:'ready',files:[{},{}],urls:['blob:front','blob:crop']}];
  try {
    const entry=load('app/veyrnox/_components/SwapCreateEntry.js',{
      'next/navigation':{useSearchParams:()=>new URLSearchParams('preset=test')},'./ClipToolEntry.js':{ClipToolEntry:()=>null},'./TemplateSwapBoundary.js':boundary,'./SwapComposer.js':composer,'./SwapAttemptStatus.js':attempts,'./TemplatePhotoExample.js':{TemplatePhotoExample:()=>null},'./SwapTemplatePreview.js':{SwapTemplatePreview:()=>null},
    });
    const html=renderToStaticMarkup(React.createElement(entry.SwapCreateEntry,null,React.createElement('div',null,'Legacy Create')));
    assert.match(html,/Kling O1 · Reference/, 'the bundled swap name, the one the template card shows');
    assert.doesNotMatch(html,/Checking the model/);
    assert.doesNotMatch(html,/<button[^>]*disabled[^>]*>Generate/);
  } finally { available=false; catalogModels=[model]; swapAttempts=[]; }
});
test('rendered reconciliation survives a gate 404 and is invisible to another account', async () => {
  const {createSwapStore}=await import('../app/veyrnox/_lib/templateSwapStore.mjs');
  const store=createSwapStore();store.session('A');
  const record={accountId:'A',templateId:'test',key:'original',state:'unknown',body:{max_charge_credits:47},references:[{key:'front'},{key:'crop'}]};
  store.put(record);
  const realStatus=load('app/veyrnox/_components/SwapAttemptStatus.js',{
    ...shared,'../_lib/useSwapDraft.js':{useSwapDraft:id=>({attempts:store.get(id)})},
    '../_lib/templateSwapRuntime.js':{swapActions:{}},
    '../_lib/templateSwapClient.mjs':await import('../app/veyrnox/_lib/templateSwapClient.mjs'),
    '../app/create/GeneratingProgress.js':{GeneratingProgress:()=>null},
    './SwapAttemptResult.js':{SwapAttemptResult:()=>null},
    '../_lib/resultPresence.js':{useResultPresence(){}},
  });
  const saved=attempts.SwapAttemptStatus;attempts.SwapAttemptStatus=realStatus.SwapAttemptStatus;
  try{
    for(const [gate,state,text] of [[true,'unknown','We could not confirm this run; checking.'],[false,'unknown','We could not confirm this run; checking.'],[false,'refund_pending','Refund in progress.'],[false,'refunded','Credits returned.']]){
      available=gate;store.update(store.ticket(record.key),{state});
      const html=renderToStaticMarkup(await page.default({params:Promise.resolve({id:'test'})}));
      assert.ok(html.includes(text));assert.equal(html.includes('Credits returned.'),state==='refunded');assert.ok(!html.includes('Nothing was charged'));
      assert.deepEqual(store.get('test')[0].references,record.references);
    }
    store.session('B');const html=renderToStaticMarkup(await page.default({params:Promise.resolve({id:'test'})}));
    assert.ok(!html.includes('data-swap-attempt'));assert.ok(!html.includes('Credits returned.'));
  }finally{attempts.SwapAttemptStatus=saved;}
});

import { readSwapResult, resultAspect } from '../app/veyrnox/_lib/swapResult.mjs';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
test('swap result reads the asset endpoint after status and retains URLs only in its result', async () => {
  const calls=[];
  const result=await readSwapResult('job',async path=>{calls.push(path);return path.endsWith('/asset') ? {url:'https://signed.invalid',mime_type:'video/mp4'}:{state:'succeeded'};});
  assert.deepEqual(calls,['/jobs/job','/jobs/job/asset']);
  assert.deepEqual(result,{job_id:'job',asset_url:'https://signed.invalid',mime_type:'video/mp4'});
  assert.equal(resultAspect('16:9'),16/9); assert.equal(resultAspect(null),9/16);
});
test('template lookup rejection keeps the default aspect until video metadata arrives', async () => {
  const h = hookHarness();
  const { SwapAttemptResult } = h.load('app/veyrnox/_components/SwapAttemptResult.js', {
    ...shared, '../_lib/gateway.js': {},
    '../_lib/useTemplates.js': { fetchTemplate: async () => { throw Error('offline'); } },
    '../_lib/swapResult.mjs': { resultAspect, readSwapResult: async () => ({ job_id: 'j', asset_url: 'https://fresh.invalid', mime_type: 'video/mp4' }) },
    '../_lib/resultPresence.js': { useResultPresence() {} },
    './JobAssetPreview.js': { JobAssetPreview: 'player' },
  });
  const render = () => h.render(SwapAttemptResult, { jobId: 'j', templateId: 'template' });
  try {
    render(); await new Promise(resolve => setImmediate(resolve));
    const tree = render();
    assert.equal(tree.props.style.aspectRatio, 9 / 16);
    assert.equal(nodes(tree).filter(node => node.type === 'button').length, 0);
    nodes(tree).find(node => node.type === 'player').props.onLoadedMetadata({ currentTarget: { videoWidth: 1920, videoHeight: 1080 } });
    assert.equal(render().props.style.aspectRatio, 16 / 9);
  } finally { h.dispose(); }
});
test('asset read failure does not change a successful job or money state', async () => {
  const calls=[];
  await assert.rejects(readSwapResult('job',async(path,init)=>{calls.push([path,init]);if(path.endsWith('/asset'))throw Error('offline');return {state:'succeeded'};}),error => error.code === 'asset_unavailable' && error.cause.message === 'offline');
  assert.ok(calls.every(([,init])=>!init.method));
  const source=readFileSync(new URL('../app/veyrnox/_components/SwapAttemptResult.js',import.meta.url),'utf8');
  assert.match(source,/assetUnavailable/);assert.match(source,/onClick=\{retry\}/);
  assert.doesNotMatch(source,/markJobSettled|localStorage|pushJobHistory/);
});

test('an unconfirmed status is neutral, never reads an asset, and can be retried', async () => {
  for (const status of ['queued', 'running', 'failed', 'cancelled', null, 'unreachable']) {
    const h = hookHarness(), calls = [];
    let recovered = false;
    const gatewayFetch = async (path, init) => {
      calls.push([path, init]);
      if (path.endsWith('/asset')) return { url: 'https://fresh.invalid', mime_type: 'video/mp4' };
      if (recovered) return { state: 'succeeded' };
      if (status === 'unreachable') throw Error('offline');
      return { state: status };
    };
    const { SwapAttemptResult } = h.load('app/veyrnox/_components/SwapAttemptResult.js', {
      ...shared, '../_lib/gateway.js': { gatewayFetch }, '../_lib/useTemplates.js': {},
      '../_lib/swapResult.mjs': { readSwapResult, resultAspect },
      '../_lib/resultPresence.js': { useResultPresence() {} },
      './JobAssetPreview.js': { JobAssetPreview: 'player' },
    });
    const render = () => h.render(SwapAttemptResult, { jobId: 'j' });
    try {
      render(); await new Promise(resolve => setImmediate(resolve));
      const tree = render();
      const message = nodes(tree).find(node => node.props?.role === 'status').props.children;
      assert.match(message, /could not confirm this result/);
      assert.doesNotMatch(message, /ready|file could not be loaded|job failed/i);
      assert.deepEqual(calls.map(([path]) => path), ['/jobs/j']);
      recovered = true;
      nodes(tree).find(node => node.type === 'button').props.onClick();
      render(); await new Promise(resolve => setImmediate(resolve));
      assert.ok(nodes(render()).some(node => node.type === 'player'));
      assert.deepEqual(calls.map(([path]) => path), ['/jobs/j', '/jobs/j', '/jobs/j/asset']);
      assert.ok(calls.every(([, init]) => !init.method), 'retry only reads; it never changes money state');
    } finally { h.dispose(); }
  }
});

test('swap renders the inline player at landscape aspect and offers retry when a read fails', () => {
  for (const failed of [null,'asset','result']) {
    let state=0;
    const component=load('app/veyrnox/_components/SwapAttemptResult.js',{
      ...shared,
      react:{...React,useEffect(){},useRef:()=>({current:false}),useCallback:fn=>fn,useState:initial=>[[{job_id:'j',asset_url:'https://fresh.invalid',mime_type:'video/mp4'},16/9,failed,0][state++],()=>{}]},
      '../_lib/gateway.js':{},'../_lib/useTemplates.js':{},
      '../_lib/swapResult.mjs':{readSwapResult,resultAspect},'../_lib/resultPresence.js':{useResultPresence(){}},
      './JobAssetPreview.js':{JobAssetPreview:({job})=>React.createElement('video',{src:job.asset_url,controls:true})},
    });
    const html=renderToStaticMarkup(React.createElement(component.SwapAttemptResult,{jobId:'j',aspect:'16:9'}));
    if(failed){assert.match(html,/button/);assert.match(html,failed === 'asset' ? /file could not be loaded/ : /could not confirm this result/);assert.doesNotMatch(html,/job failed/i);if(failed === 'result') assert.doesNotMatch(html,/ready/i);}
    else {assert.match(html,/<video/);assert.match(html,/https:\/\/fresh.invalid/);assert.match(html,/aspect-ratio:1.777/);}
    if (failed) {
      state = 0;
      const status = load('app/veyrnox/_components/SwapAttemptStatus.js', {
        ...shared, '../_lib/useSwapDraft.js': { useSwapDraft: () => ({ attempts: [{ accountId: 'A', key: 'k', body: {}, state: 'succeeded', job_id: 'j' }] }) },
        '../_lib/templateSwapRuntime.js': { swapActions: {} },
        '../_lib/templateSwapClient.mjs': { unsettled: () => false },
        '../app/create/GeneratingProgress.js': {}, './SwapAttemptResult.js': component,
        '../_lib/resultPresence.js': { useResultPresence() {} },
      });
      const full = renderToStaticMarkup(React.createElement(status.SwapAttemptStatus));
      assert.equal((full.match(/href="\/app\/library"/g) || []).length, 1);
      assert.match(full, /Check again/);
      if (failed === 'result') assert.doesNotMatch(full, /ready/i);
    }
  }
});

test('model choice locks through queued and running and unlocks once settled or refund_pending', () => {
  const locked = ['processing', 'uploading', 'submitting', 'unknown', 'unresolved', 'queued', 'running'];
  const unlocked = ['ready', 'not_charged', 'upload_error', 'refund_pending', 'refunded', 'succeeded'];
  const choice = {
    options: [
      { key: 'v4', name: 'Kling 4.0', credits: 255, default: true },
      { key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: false },
    ],
    value: 'v4',
    choose() {},
  };
  let currentAttempts = [];
  const withChoice = load('app/veyrnox/_components/SwapComposer.js', {
    ...shared,
    '../_lib/useSwapDraft.js': { useSwapDraft: () => ({ accountId: 'A', attempts: currentAttempts }) },
    '../_lib/templateSwapRuntime.js': { swapActions: {} },
    '../_lib/templateSwapClient.mjs': { swapErrorKey: () => '', unsettled: () => false, swapImageCounts, swapFullBody },
    '../_lib/useOnlineStatus.js': { useOnlineStatus: () => true },
    './SwapAttemptStatus.js': attempts,
    './TemplatePhotoExample.js': { TemplatePhotoExample: () => null },
    './TemplateSwapBoundary.js': { useResolvedSwap: () => ({ choice }) },
  });
  const choiceOffer = { ...offer, name: 'Kling 4.0', credits: 255 };
  const note = t('presets.swap.modelLocked');
  for (const state of [...locked, ...unlocked]) {
    currentAttempts = [{ key: `k-${state}`, state, files: [{}, {}], urls: ['blob:front', 'blob:crop'] }];
    const html = renderToStaticMarkup(React.createElement(withChoice.SwapComposer, { offer: choiceOffer }));
    const buttons = html.match(/<button[^>]*aria-pressed="(?:true|false)"[^>]*>/g) || [];
    assert.equal(buttons.length, 2, `${state}: expected 2 option buttons`);
    const shouldLock = locked.includes(state);
    for (const button of buttons) {
      assert.equal(/\bdisabled(?:="")?\b/.test(button), shouldLock, `${state}: option disabled mismatch (${button})`);
    }
    assert.equal(html.replace(/&#x27;/g, "'").includes(note), shouldLock, `${state}: locked note presence mismatch`);
  }
});

test('whole-clip model links require a video and never fall through to the image form', async () => {
  const { appMessagesFor } = await import('../lib/i18n/appMessages.mjs');
  const t = translator('en', await appMessagesFor('en'));
  const actions = await import('../lib/seedance25Client.mjs');
  const models = ['seedance-2.5-edit', 'seedance-2.5-extend'].map((id, index) => ({
    id, credits: index ? 429 : 417, media: { video: { required: true, maxFiles: 1 } },
  }));
  const clip = load('app/veyrnox/_components/ClipToolEntry.js', {
    'next/link': 'a', '../../../components/I18nProvider': { useI18n: () => ({ t }) },
    '../../../lib/seedance25Client.mjs': actions,
    '../_lib/useCatalog': { useCatalog: () => ({ models, loading: false }) },
    '../_lib/useOwnerProofModels': { useOwnerProofCatalog: list => list },
    './NavBar': { AppNav: () => null }, './Main': { Main: 'main' }, './Seedance25Actions': { Seedance25Actions: () => null },
  });
  for (const model of models) {
    const entry = load('app/veyrnox/_components/SwapCreateEntry.js', {
      'next/navigation': { useSearchParams: () => new URLSearchParams({ model: model.id }) },
      './ClipToolEntry.js': clip, './TemplateSwapBoundary.js': boundary, './SwapComposer.js': composer,
      './SwapAttemptStatus.js': attempts, './SwapTemplatePreview.js': {},
    });
    const render = () => renderToStaticMarkup(React.createElement(entry.SwapCreateEntry, null, 'Image form'));
    assert.match(render(), /accept="video\/mp4"/);
    assert.match(render(), new RegExp(String(model.credits)));
    assert.match(render(), model.credits === 417 ? /Restyle<\/h1>/ : /Extend<\/h1>/);
    model.gated = true;
    assert.doesNotMatch(render(), /Image form|type="file"/);
  }
});
