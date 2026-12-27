import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { catalogOutput, pricedDuration } from '../lib/veoLiteDuration.js';
import { toPublicModels } from '../lib/publicCatalog.js';
import { withPublicModelIds } from '../lib/publicModelIds.js';
import { fromApi } from '../app/veyrnox/_lib/useCatalog.js';
import { clipCredits } from '../app/veyrnox/_lib/tokens.js';
import { cancelCandidate, pendingSchedule } from '../app/lib/publishCancellation.js';
import { fallbackModels } from '../app/veyrnox/_lib/modelList.js';
import { modelPreview } from '../app/veyrnox/_lib/modelPreviews.js';

test('Veo Lite offers 4, 6 and 8 seconds for one priced clip', () => {
    const [model] = withPublicModelIds(toPublicModels([{id:'veo-3.1-lite-kie',modality:'text-to-video',name:'Veo 3.1 Lite (8s)',provider:'crun',provider_endpoint:'crun:google/veo3-1-lite-t2v',credits_5s:23}])).map(catalogOutput);
    assert.equal(model.name,'Veo 3.1 Lite');
    assert.deepEqual(model.durations,[4,6,8]);
    assert.deepEqual(model.capabilities.lengths,[4,6,8]);
    assert.deepEqual(model.capabilities.presentation.durationByOption,{4:'4',5:'8',6:'6'});
    const [picker] = fromApi([model]);
    assert.deepEqual(picker.durations,[4,6,5]);
    for (const n of picker.durations) assert.equal(clipCredits(picker.credits,n,picker.id),23);
    assert.equal(clipCredits(23,6,'magi-2'),46);
    assert.equal(pricedDuration(picker.id,8),5);
    assert.equal(pricedDuration('another-model',8),8);
    assert.equal(pricedDuration(picker.id,'8'),'8');
});

test('each model has local media and completed library clips render playable previews',async()=>{
    const rows=fallbackModels();
    assert.ok(rows.length);
    const check=path=>assert.ok(statSync(new URL('../public'+path,import.meta.url)).size>1000,path);
    for(const model of rows){
        const media=modelPreview(model);
        check(media.poster);
        if(model.kind==='video') check(media.video);
    }
    const index=fixture('en','/models',{moduleMocks:{
        '../_lib/modelList.js':{listModels:async()=>rows},
        '../_sections/footer':{FooterForest:()=>null},
    }});
    const catalog=index.render(await index.load('app/veyrnox/models/page.js').default());
    assert.equal(catalog.match(/<(?:video|img) /g)?.length,rows.length);
    const f=fixture('en','/m/library',{moduleMocks:{'../_MobileNav':{MobileTabs:()=>null}}});
    const html=f.render(await f.load('app/veyrnox/m/library/page.js').default());
    assert.equal(html.match(/<video /g)?.length,2);
    const urls=[...html.matchAll(/(?:src|poster)="(\/showcase\/[^"]+)"/g)];
    assert.equal(urls.length,4);
    for(const [,url] of urls) check(url);
});

test('unseeded Beats opens chooser while supplied ids stay on the ownership-checked path',async()=>{
    const home=()=>null, seed=()=>null;
    const f=fixture('en','/app/music/beats/new',{moduleMocks:{
        '../../../../../../lib/musicBackend.js':{musicBeatEditorEnabled:()=>true,musicBeatV5WritesEnabled:()=>false,musicBeatCloudEnabled:()=>false},
        '../../../../_components/music/beat/BeatsHomeLoader':{BeatsHomeLoader:home},
        '../../../../_components/music/beat/BeatSongSeedLoader':{BeatSongSeedLoader:seed},
    }});
    const page=f.load('app/veyrnox/app/music/beats/new/page.js').default;
    const fresh=await page({searchParams:{}});
    assert.equal(fresh.type,home);
    assert.equal(fresh.props.openPicker,true);
    for(const song of ['unknown','',['duplicate','ids']]) assert.equal((await page({searchParams:{song}})).type,seed);
});

test('history cancellation requires a fresh matching writable scheduled row',async()=>{
    const post={id:'post',scheduled_at:'2026-12-30T12:00:00Z',status:'scheduled',targets:[{publish_status:'pending'}]};
    const row={...post,can_cancel:true,updated_at:'version'};
    const page={posts:[row]};
    const view={brand:'brand',role:'editor',client:{
        bootstrap:async()=>({brand:'brand',role:'editor'}),list:async()=>page,
        rowAllowed:(item,mode)=>mode==='cancel' && item?.can_cancel && item.updated_at,
    }};
    const candidate=()=>cancelCandidate(view,post,()=>true);
    assert.equal(await candidate(),row);
    assert.equal(pendingSchedule({...post,status:'published'}),false);
    assert.equal(pendingSchedule({...post,targets:[{publish_status:'sent'}]}),false);
    page.readOnly=true; await assert.rejects(candidate);
    page.readOnly=false; row.can_cancel=false; await assert.rejects(candidate);
    row.can_cancel=true; row.id='other'; await assert.rejects(candidate);
    row.id=post.id; view.role='viewer'; await assert.rejects(candidate);
});
