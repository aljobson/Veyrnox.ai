import test from 'node:test';
import assert from 'node:assert/strict';
import { hookHarness } from './helpers/editorRoundHarness.mjs';
import * as media from '../app/veyrnox/_lib/chatMedia.js';
import * as slots from '../lib/generationSourceSlots.mjs';
import * as attach from '../lib/createAttach.mjs';
import * as settings from '../app/veyrnox/_lib/generationSettings.js';
import * as batch from '../app/veyrnox/_lib/imageBatch.js';
import * as free from '../app/veyrnox/_lib/freeAllowance.js';
import * as performanceSubmit from '../app/veyrnox/_lib/performanceSubmit.js';
const flush = () => new Promise(resolve => setImmediate(resolve));

test('explicit catalog reload bypasses HTTP cache and replaces the shown price', async t => {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        calls.push({ url, options });
        return { ok:true, json:async () => ({models:[{id:'image',credits:calls.length === 1 ? 2 : 5,modality:'text-to-image'}]}) };
    });
    const h = hookHarness();
    const { useCatalog } = h.load('app/veyrnox/_lib/useCatalog.js', {
        './tokens.js': { MODELS:[], kindOf:() => 'image' },
        '../../../lib/publicModelIds.js': { internalModelId:id => id },
    });
    const render = () => h.render(useCatalog);
    render(); await flush(); let state = render();
    assert.equal(state.models[0].credits,2);
    state.reload(); render(); await flush(); state = render();
    assert.equal(state.models[0].credits,5);
    assert.deepEqual(calls,[{url:'/api/catalog',options:undefined},{url:'/api/catalog',options:{cache:'no-store'}}]);
    h.dispose();
});

test('chat media refreshes catalog and allowance after price_changed, then sends the reviewed retry price', async () => {
    const h = hookHarness({ browser:{ setTimeout:fn => { queueMicrotask(fn); return 1; }, clearTimeout() {}, addEventListener() {}, removeEventListener() {} } });
    const calls = []; let refreshed = 0, notices = 0, left = { image:1 };
    class GatewayError extends Error { constructor() { super('price_changed'); this.code='price_changed'; } }
    const { useChatMediaGeneration } = h.load('app/veyrnox/_components/chat/useChatMediaGeneration.js', {
        '../../../../lib/generationSourceSlots.mjs':slots, '../../../../lib/createAttach.mjs':attach,
        '../../_lib/chatMedia':media, '../../_lib/generationSettings':settings,
        '../../_lib/imageBatch':batch, '../../_lib/freeAllowance':free,
        '../../_lib/useFreeAllowance':{useFreeAllowance:() => left},
        '../../_lib/useStudioJobs':{useStudioJobs:() => ({ jobs:[],generating:false,startJobs() {},addJob() {},clearJobs() {} })},
        '../../_lib/jobHistory':{pushJobHistory() {}},
        '../../_lib/gateway':{GatewayError, makeIdempotencyKey:() => `key-${calls.length}`, notifyBalanceChanged() { notices++; left={}; },
            gatewayFetch:async (path, options) => {
                if (path === '/balance') return {balance:100};
                calls.push(JSON.parse(options.body));
                if (calls.length === 1) throw new GatewayError();
                return {job_id:'job',balance_after:95};
            }},
    });
    let props = {kind:'image',models:[{id:'image',name:'Image',kind:'image',credits:2,media:{},takesPrompt:true}],catalogLive:true,reloadCatalog() {refreshed++;}};
    const render = () => h.render(useChatMediaGeneration,props);
    render(); await flush(); let state=render();
    assert.equal(await state.generate('A lake'),false);
    state=render(); assert.equal(state.error.code,'price_changed');
    assert.equal(refreshed,1); assert.equal(notices,1);
    props={...props,models:[{...props.models[0],credits:5}]}; state=render();
    assert.equal(state.cost,5);
    assert.equal(await state.generate('A lake'),true);
    assert.deepEqual(calls.map(call => call.max_charge_credits),[0,5]);
    h.dispose();
});

test('EditSheet refreshes a refused price and shows the new cost before retry', async t => {
    const { nodes } = await import('./helpers/editorRoundHarness.mjs');
    const smartCut = await import('../app/veyrnox/_lib/smartCut.js');
    const shapes = await import('../lib/videoShape.mjs');
    const h = hookHarness();
    const calls = [], reads = [], submitted = [];
    class GatewayError extends Error { constructor() { super('price_changed'); this.code = 'price_changed'; this.status = 409; } }
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        reads.push({url, options});
        return {ok:true, json:async () => ({models:[{id:'clip-edit',credits:5}]})};
    });
    const { EditSheet } = h.load('app/veyrnox/_components/EditSheet.js', {
        './HardPaywallFlag': { usePaidPress: () => (_, send) => send },
        '../../../components/I18nProvider': {useI18n:() => ({locale:'en',t:(key,values) => values?.cost ? `${key}:${values.cost}` : key})},
        '../../../lib/videoShape.mjs':shapes,
        '../../../lib/i18n/translate.mjs':{pluralKey:(_t,_locale,key) => key,tOr:(_t,key) => key},
        '../_lib/smartCut':smartCut, '../_lib/jobHistory':{pushJobHistory() {}},
        '../_lib/performanceSubmit':performanceSubmit,
        './Modal':{Modal:'modal'},
        '../_lib/gateway':{GatewayError,makeIdempotencyKey:() => `key-${calls.length}`,
            gatewayFetch:async (path, options) => {
                if (path.endsWith('/media-info')) return {has_audio:true};
                calls.push(JSON.parse(options.body));
                if (calls.length === 1) throw new GatewayError();
                return {job_id:'new-job',balance_after:95};
            }},
    });
    const render = () => h.render(EditSheet,{clips:[{job_id:'clip'}],audios:[],credits5s:2,onClose() {},onSubmitted:r => submitted.push(r)});
    const row = () => nodes(render()).find(n => n.props?.onMetadata);
    row().props.onMetadata({duration:10});
    row().props.onChange({out_s:5});
    await flush();
    const button = () => nodes(render()).find(n => n.type === 'button' && String(n.props.children).startsWith('app.editor.sheet.createCost:'));
    assert.equal(button().props.children,'app.editor.sheet.createCost:2');
    assert.equal(button().props.disabled,false);
    await button().props.onClick();
    assert.ok(nodes(render()).some(n => n.props?.children === 'app.editor.sheet.error.price_changed'));
    assert.equal(button().props.children,'app.editor.sheet.createCost:5');
    assert.deepEqual(reads,[{url:'/api/catalog',options:{cache:'no-store'}}]);
    await button().props.onClick();
    assert.deepEqual(calls.map(call => call.max_charge_credits),[2,5]);
    assert.equal(submitted[0].credits,5);
    h.dispose();
});
