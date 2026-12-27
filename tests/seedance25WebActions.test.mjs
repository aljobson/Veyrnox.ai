import { promptCount } from './helpers/promptCount.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as client from '../lib/seedance25Client.mjs';

const require = createRequire(import.meta.url);
// Exercise the component's actual handlers and shared request session with a hook harness,
// following appLanguageControls.test.mjs; provider requests never leave the process.
function component(request) {
    return harness(request, undefined, key => key);
}
function harness(request, upload = () => assert.fail('owned asset must not upload'), translate) {
    const state = [], refs = [];
    let cursor = 0, refCursor = 0;
    const react = {
        useState(initial) {
            const index = cursor++;
            if (!(index in state)) state[index] = initial;
            return [state[index], value => { state[index] = value; }];
        },
        useRef(initial) { const index = refCursor++; return refs[index] ||= { current: initial }; },
        useEffect() {}, useLayoutEffect(run) { run(); },
    };
    const dependencies = {
        react,
        'next/link': { default: 'a' },
        './PromptCount': promptCount,
        '../../../components/I18nProvider': { useI18n: () => ({ t: translate || ((key, values) => values?.credits === undefined ? key : `${key}|${values.credits}`) }) },
        '../../../lib/seedance25Client.mjs': client,
        '../_lib/gateway': { gatewayFetch: request, makeIdempotencyKey: () => 'stable-web-key', notifyBalanceChanged() {} },
        '../_lib/uploadSourceFile': { uploadSourceFile: upload },
        '../../lib/authClient': { getSession: () => ({ user: { id: 'owner' } }) },
        '../_lib/useOwnerProofModels.js': { useOwnerProofCatalog: models => models },
        '../_lib/useCatalog': { useCatalog: () => ({ models: [] }) },
    };
    const source = readFileSync('app/veyrnox/_components/Seedance25Actions.js', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
    const fixture = { exports: {} };
    new Function('require', 'module', 'exports', code)(id => dependencies[id] || require(id), fixture, fixture.exports);
    // React immediately rerenders when a changed input resets state during render.
    return props => {
        const paint = () => { cursor = 0; refCursor = 0; return fixture.exports.Seedance25Actions(props); };
        const before = [...state];
        const result = paint();
        return before.some((value, i) => value !== state[i]) ? paint() : result;
    };
}
function nodes(tree, match) {
    if (!tree || typeof tree !== 'object') return [];
    if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, match));
    return [...(match(tree) ? [tree] : []), ...nodes(tree.props?.children, match)];
}
const model = { id: 'seedance-2.5-edit', credits: 76, media: { video: { required: true, maxFiles: 1 } } };
test('web hides gated placeholders', () => {
    assert.equal(component(() => assert.fail('no request'))({ models: [{ ...model, gated: true }], assetId: 'asset' }), null);
});
for (const code of ['source_too_small', 'source_frame_rate_out_of_range', 'source_too_long', 'service_unavailable']) {
    test(`web shows safe next steps after a rejected quote (${code})`, async () => {
        const requests = [];
        const render = component(async path => {
            requests.push(path);
            throw Object.assign(new Error('private gateway details'), { code });
        });
        const props = { models: [model], assetId: 'asset' };
        const click = key => nodes(render(props), node => node.type === 'button' && String(node.props.children).split(' · ')[0] === `app.seedance25.${key}`)[0].props.onClick();
        click('edit');
        nodes(render(props), node => node.type === 'textarea')[0].props.onChange({ target: { value: 'Warmer light' } });
        await click('quote');
        assert.deepEqual(requests, ['/generations/quote']);
        const [alert] = nodes(render(props), node => node.props?.role === 'alert');
        assert.equal(alert.props.children, code === 'service_unavailable' ? 'app.seedance25.error' : 'app.seedance25.clip');
        assert.equal(nodes(render(props), node => node.props?.children === 'app.seedance25.confirm').length, 0);
    });
}
for(const task of ['edit','extend']) test(`web ${task}: confirms measured credits and shows no submitted cancel control`, async () => {
    const offer={...model,id:`seedance-2.5-${task}`,credits:task==='edit'?76:78};
    const credits=task==='edit'?152:78;
    const requests = [];
    const render = component(async (path, options) => {
        requests.push({ path, body: JSON.parse(options.body) });
        return path.endsWith('/quote') ? { model_id: offer.id, credits, units: task==='edit'?2:1, source_seconds: 5.055 } : { job_id: 'accepted-job' };
    });
    const props = { models: [offer], assetId: 'asset' };
    const button = (tree, key) => nodes(tree, node => node.type === 'button' && String(node.props.children).split(' · ')[0] === `app.seedance25.${key}`)[0];
    button(render(props), task).props.onClick();
    nodes(render(props), node => node.type === 'textarea')[0].props.onChange({ target: { value: 'Golden sky' } });
    await button(render(props), 'quote').props.onClick();
    await button(render(props), 'confirm').props.onClick();
    assert.equal(requests[1].body.confirmed_credits, credits);
    assert.deepEqual(requests[1].body.inputs, { prompt: 'Golden sky' });
    assert.deepEqual(requests[1].body.references, [{ slot: 'video', origin: 'asset', asset_id: 'asset' }]);
    const submitted = render(props);
    assert.equal(nodes(submitted, node => node.type === 'button').length, 0);
    assert.equal(submitted.props.href, '/app/library');
    assert.equal(submitted.props.children, 'app.seedance25.result');
});

const press = (tree, key) => nodes(tree, node => node.type === 'button' && String(node.props.children).split(' · ')[0] === `app.seedance25.${key}`)[0];
const typed = (render, props, value) => nodes(render(props), node => node.type === 'textarea')[0].props.onChange({ target: { value } });
const quoted = (offer, units) => ({ model_id: offer.id, credits: offer.credits * units, units, source_seconds: 5.055 * units });

test('web states each output contract and its estimate before the quote', () => {
    const extendOffer = { ...model, id: 'seedance-2.5-extend', credits: 78 };
    for (const [offer, action, line] of [[model, 'edit', 'app.seedance25.restyleOutput|76–152'], [extendOffer, 'extend', 'app.seedance25.extendOutput|78']]) {
        const render = harness(() => assert.fail('no request before Check price'));
        const props = { models: [offer], assetId: 'asset' };
        press(render(props), action).props.onClick();
        const tree = render(props);
        assert.equal(nodes(tree, node => node.props?.children === line).length, 1);
        assert.equal(press(tree, 'quote').props.children, 'app.seedance25.quote');
    }
});

test('web puts exact credits on the confirmation and retries the same submission', async () => {
    const requests = [];
    let lost = true;
    const render = harness(async (path, options) => {
        requests.push({ path, body: JSON.parse(options.body) });
        if (path.endsWith('/quote')) return quoted(model, 2);
        if (lost) { lost = false; throw new Error('network'); }
        return { job_id: 'accepted-job' };
    });
    const props = { models: [model], assetId: 'asset' };
    press(render(props), 'edit').props.onClick();
    typed(render, props, 'Golden sky');
    await press(render(props), 'quote').props.onClick();
    const confirm = press(render(props), 'confirm');
    assert.equal(confirm.props.children, 'app.seedance25.confirm · app.seedance25.price|152');
    await confirm.props.onClick();
    const retry = press(render({ models: [model], assetId: 'asset' }), 'retry');
    assert.equal(retry.props.children, 'app.seedance25.retry · app.seedance25.price|152');
    await retry.props.onClick();
    assert.deepEqual(requests.map(request => request.path), ['/generations/quote', '/generations', '/generations']);
    assert.deepEqual(requests[2].body, requests[1].body);
    assert.equal(requests[2].body.idempotency_key, 'stable-web-key');
    assert.equal(render(props).props.href, '/app/library');
});

test('web drops a pending quote, selection and confirmation when the clip changes', async () => {
    const requests = [];
    let answer;
    const render = harness((path, options) => {
        requests.push({ path, body: JSON.parse(options.body) });
        if (requests.length === 1) return new Promise(resolve => { answer = resolve; });
        return Promise.resolve(path.endsWith('/quote') ? quoted(model, 1) : { job_id: 'next-job' });
    });
    const first = { models: [model], assetId: 'first' }, next = { models: [model], assetId: 'next' };
    press(render(first), 'edit').props.onClick();
    typed(render, first, 'Golden sky');
    const pending = press(render(first), 'quote').props.onClick();
    await new Promise(setImmediate);
    assert.equal(requests.length, 1);
    const changed = render(next);
    assert.equal(nodes(changed, node => node.props?.['aria-pressed'] === true).length, 0);
    assert.equal(nodes(changed, node => node.type === 'textarea').length, 0);
    answer(quoted(model, 1));
    await pending;
    const settled = render(next);
    assert.equal(press(settled, 'confirm'), undefined);
    assert.equal(nodes(settled, node => node.props?.role === 'alert' || node.props?.role === 'status').length, 0);
    press(settled, 'edit').props.onClick();
    await press(render(next), 'quote').props.onClick();
    await press(render(next), 'confirm').props.onClick();
    assert.deepEqual(requests.map(request => request.body.references[0].asset_id), ['first', 'next', 'next']);
    assert.equal(requests[2].body.confirmed_credits, 76);
});

test('web ignores a confirmation rendered for the previous clip', async () => {
    const requests = [];
    const render = harness(async path => { requests.push(path); return quoted(model, 1); });
    const first = { models: [model], assetId: 'first' }, next = { models: [model], assetId: 'next' };
    press(render(first), 'edit').props.onClick();
    typed(render, first, 'Golden sky');
    await press(render(first), 'quote').props.onClick();
    const old = press(render(first), 'confirm');
    render(next);
    await old.props.onClick();
    assert.deepEqual(requests, ['/generations/quote']);
    assert.equal(press(render(next), 'confirm'), undefined);
});

test('web quotes a replaced file from its own upload', async () => {
    const bodies = [], uploads = [];
    const render = harness(async (path, options) => { bodies.push(JSON.parse(options.body)); return quoted(model, 1); },
        async source => { uploads.push(source.name); return `key-${source.name}`; });
    const a = { models: [model], file: { name: 'a.mp4' } }, b = { models: [model], file: { name: 'b.mp4' } };
    press(render(a), 'edit').props.onClick();
    typed(render, a, 'Golden sky');
    await press(render(a), 'quote').props.onClick();
    assert.equal(press(render(b), 'confirm'), undefined);
    press(render(b), 'edit').props.onClick();
    await press(render(b), 'quote').props.onClick();
    assert.deepEqual(uploads, ['a.mp4', 'b.mp4']);
    assert.deepEqual(bodies.map(body => body.references[0].key), ['key-a.mp4', 'key-b.mp4']);
});
