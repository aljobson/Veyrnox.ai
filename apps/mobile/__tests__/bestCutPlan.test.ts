import { buildBestCutPlanResult, buildBestCutPlan, bestCutTokens, validateBestCutPlan, BEST_CUT_LANGUAGES, type BestCutInput } from '../src/lib/bestCutPlan';
import { bestCutCaptions, sameRetainedCaptions } from '../src/lib/bestCutCaptions';
import { applyBestCut, bestCutBefore } from '../src/lib/applyBestCut';
import { bestCutBlocks, bestCutPrice } from '../src/lib/bestCutFlow';
import { parseSmartCutAnalysis, type SpeechAnalysis } from '../src/lib/speechCut';

// Each utterance: [text, startSeconds]; words last 0.3 s with 0.05 s gaps, so one utterance is one planner utterance.
function analysis(id: string, utterances: [string, number][], duration: number, language = 'en'): SpeechAnalysis {
    const chunks = utterances.flatMap(([text, start]) => {
        const parts = language === 'zh' || language === 'ja' ? Array.from(text) : text.split(' ');
        return parts.map((word, i) => ({ start: Math.round((start + i * .35) * 100) / 100, end: Math.round((start + i * .35 + .3) * 100) / 100, text: word }));
    });
    return { version: 1, assetId: id, duration, provider: 'fal-scribe-v2', transcript: chunks.map(c => c.text).join(' '), language, chunks };
}
const input = (id: string, u: [string, number][], duration = 20, language = 'en'): BestCutInput => ({ mediaId: id, analysis: analysis(id, u, duration, language) });
const media = (id: string, seconds: number) => ({ id, name: id, kind: 'video' as const, frames: seconds * 30, hasAudio: true, width: 0, height: 0 });

describe('best cut planner', () => {
    test('is deterministic and byte identical for the same input', () => {
        const inputs = [input('a', [['hello there my friends.', 1], ['hello there my friends today.', 6]])];
        expect(JSON.stringify(buildBestCutPlan(inputs))).toBe(JSON.stringify(buildBestCutPlan(inputs)));
    });
    test('without a script keeps the later complete retake and removes the earlier one', () => {
        const plan = buildBestCutPlan([input('a', [['welcome to my channel today.', 1], ['welcome to my channel today.', 7]])])!;
        expect(plan.removedRetakes).toBe(1);
        expect(plan.ranges).toHaveLength(1);
        expect(plan.ranges[0].from).toBeGreaterThanOrEqual(Math.floor(6.8 * 30));
    });
    test('removes a false start that is a prefix of the next utterance', () => {
        const plan = buildBestCutPlan([input('a', [['so today', 1], ['so today we cook pasta.', 5]])])!;
        expect(plan.removedRetakes).toBe(1);
        expect(plan.ranges[0].from).toBeGreaterThanOrEqual(Math.floor(4.8 * 30));
    });
    test('collapses an adjacent repeated word and counts it', () => {
        const plan = buildBestCutPlan([input('a', [['we we should go now.', 1]])])!;
        expect(plan.removedRepeats).toBe(1);
        expect(plan.ranges.map(r => r.label).join(' ')).not.toMatch(/we we/);
    });
    test('a script reorders takes across clips and reports a missing line', () => {
        const inputs = [input('a', [['second line of the script here.', 1]]), input('b', [['first line of the script here.', 1]])];
        const plan = buildBestCutPlan(inputs, 'first line of the script here.\nsecond line of the script here.\nthird line never spoken at all.')!;
        expect(plan.ranges.map(r => r.mediaId)).toEqual(['b', 'a']);
        expect(plan.matchedLines).toBe(2);
        expect(plan.missingLines).toEqual([3]);
    });
    test('with a script the better of two takes wins', () => {
        const inputs = [input('a', [['alpha beta gamma delta epsilon.', 1], ['alpha alpha beta beta gamma delta epsilon.', 6]])];
        const plan = buildBestCutPlan(inputs, 'alpha beta gamma delta epsilon.')!;
        expect(plan.matchedLines).toBe(1);
        expect(plan.ranges[0].from).toBeLessThan(3 * 30);
    });
    test('unknown language keeps speech, warns, and never claims a take match', () => {
        const plan = buildBestCutPlan([input('a', [['abc def ghi jkl.', 1], ['abc def ghi jkl.', 6]], 20, 'xx')])!;
        expect(plan.warnings).toContain('language');
        expect(plan.removedRetakes).toBe(0);
    });
    test.each(BEST_CUT_LANGUAGES.map(l => [l]))('%s fixture plans a valid cut', (language: string) => {
        const text = language === 'zh' || language === 'ja' ? '今日は良い天気です。' : 'one two three four five.';
        const inputs = [input('a', [[text, 1], [text, 7]], 20, language)];
        const plan = buildBestCutPlan(inputs)!;
        expect(plan).not.toBeNull();
        expect(validateBestCutPlan(plan, inputs)).toBe(true);
        expect(plan.removedRetakes).toBe(1);
    });
    test('tokenises CJK per character and others per word', () => {
        expect(bestCutTokens('今日は', 'ja')).toEqual(['今', '日', 'は']);
        expect(bestCutTokens('Hello, World!', 'en')).toEqual(['hello', 'world']);
    });
    test('fails closed: too many clips, duplicate ids, overlong clip, bad fps', () => {
        const one = input('a', [['x y z w.', 1]]);
        expect(buildBestCutPlan(Array.from({ length: 11 }, (_, i) => input(`c${i}`, [['x y z w.', 1]])))).toBeNull();
        expect(buildBestCutPlan([one, one])).toBeNull();
        expect(buildBestCutPlan([input('a', [['x y z w.', 1]], 601)])).toBeNull();
        expect(buildBestCutPlan([input('a', [['x y z w.', 1]], 301), input('b', [['x y z w.', 1]], 301)])).toBeNull();
        expect(buildBestCutPlan([one], '', 'balanced', 29)).toBeNull();
    });
    test('plans speech after the first minute of a long paid source while keeping output within 60 seconds', () => {
        const inputs = [input('long', [['speech well after the first minute.', 100]], 146)];
        const plan = buildBestCutPlan(inputs)!;
        expect(plan).not.toBeNull();
        expect(plan.ranges[0].from).toBeGreaterThan(60 * 30);
        expect(plan.ranges.at(-1)!.start + plan.ranges.at(-1)!.to - plan.ranges.at(-1)!.from).toBeLessThanOrEqual(60 * 30);
        expect(validateBestCutPlan(plan, inputs)).toBe(true);
    });
    test('caps output at the last complete word and reports the omitted speech', () => {
        const inputs: BestCutInput[] = [
            { mediaId: 'intro', analysis: { version: 1, assetId: 'intro', duration: 1, provider: 'fal-scribe-v2', transcript: 'Intro.', language: 'en',
                chunks: [{ start: .12, end: .88, text: 'Intro.' }] } },
            { mediaId: 'main', analysis: { version: 1, assetId: 'main', duration: 60, provider: 'fal-scribe-v2', transcript: 'Main crossing.', language: 'en',
                chunks: [{ start: 0, end: 59, text: 'Main' }, { start: 59.2, end: 60, text: 'crossing.' }] } },
        ];
        const plan = buildBestCutPlan(inputs, 'Intro.\nMain crossing.')!;
        const end = plan.ranges.at(-1)!;
        expect(end.start + (end.to - end.from)).toBe(60 * 30);
        expect(end.to).toBe(59 * 30);
        expect(end.label).toBe('Main');
        expect(plan.warnings).toContain('output_limit_reached');
        expect(plan.warningDetails).toContainEqual(expect.objectContaining({
            code: 'output_limit_reached',
            parameters: expect.objectContaining({
                count: 1,
                omitted: [expect.objectContaining({ mediaId: 'main', label: 'crossing.' })],
            }),
        }));
    });
    test('validator rejects overlaps, out of bounds and non contiguous starts', () => {
        const inputs = [input('a', [['hello there my friend.', 1]])];
        const plan = buildBestCutPlan(inputs)!;
        expect(validateBestCutPlan({ ...plan, ranges: [{ ...plan.ranges[0], to: 99999 }] }, inputs)).toBe(false);
        expect(validateBestCutPlan({ ...plan, ranges: [plan.ranges[0], { ...plan.ranges[0], start: plan.ranges[0].to - plan.ranges[0].from }] }, inputs)).toBe(false);
        expect(validateBestCutPlan({ ...plan, ranges: [{ ...plan.ranges[0], start: 3 }] }, inputs)).toBe(false);
    });
});

describe('best cut captions and apply', () => {
    const inputs = [input('a', [['we should cook some pasta.', 1], ['we should cook some pasta.', 8]])];
    test('captions follow kept ranges and drop words that were cut', () => {
        const plan = buildBestCutPlan(inputs)!;
        const { items, omitted } = bestCutCaptions(plan, inputs, 'text-0', 0);
        expect(omitted).toBe(false);
        expect(items.map(i => i.text).join(' ')).toBe('we should cook some pasta.');
        expect(items[0].start).toBeGreaterThanOrEqual(0);
        expect(items.every(i => i.len > 0 && i.start + i.len <= plan.ranges.at(-1)!.start + plan.ranges.at(-1)!.to)).toBe(true);
    });
    test('groups words when the layer cap is hit and omits captions for unknown language', () => {
        const plan = buildBestCutPlan(inputs)!;
        expect(bestCutCaptions(plan, inputs, 't', 0, 3).items.length).toBeLessThanOrEqual(3);
        const und = [input('a', [['abc def ghi jkl.', 1]], 20, 'und')];
        expect(bestCutCaptions(buildBestCutPlan(und)!, und, 't', 0).omitted).toBe(true);
    });
    test('apply yields a valid timeline, with editable text layers, and leaves the input timeline untouched', () => {
        const before = bestCutBefore([media('a', 20)]);
        const snapshot = JSON.stringify(before);
        const plan = buildBestCutPlan(inputs)!;
        const result = applyBestCut(before, plan, inputs)!;
        expect(result).not.toBeNull();
        expect(JSON.stringify(before)).toBe(snapshot); // Undo is the untouched previous value: one history entry.
        expect(result.timeline.text.length).toBeGreaterThan(0);
        expect(result.timeline.video.length).toBe(plan.ranges.length);
        expect(applyBestCut(before, plan, inputs, false)!.timeline.text).toHaveLength(0);
    });
    test('apply refuses a plan for a different frame rate', () => {
        const before = { ...bestCutBefore([media('a', 20)]), fps: 24 };
        expect(applyBestCut(before, buildBestCutPlan(inputs)!, inputs)).toBeNull();
    });
});

describe('best cut price display', () => {
    const quote = { credits: 3, max_seconds: 60 as const, languages: [] };
    test('before preflight shows the maximum from the catalog quote only', () => {
        expect(bestCutPrice(quote, 4, 20)).toEqual({ total: 12, remaining: 8, maximum: true });
    });
    test('the quote counts every started minute of every clip, as the server charges it', () => {
        const priced = { credits: 5, max_seconds: 600, billing_block_seconds: 60, languages: [] };
        expect(bestCutBlocks(priced, [])).toBe(0);
        expect(bestCutBlocks(priced, [{ duration: 60 }])).toBe(1);
        expect(bestCutPrice(priced, bestCutBlocks(priced, [{ duration: 78.6 }]), 100).total).toBe(10);
        expect(bestCutPrice(priced, bestCutBlocks(priced, [{ duration: 78.6 }, { duration: 8 }]), 100).total).toBe(15);
        expect(bestCutBlocks(quote, [{ duration: 78.6 }, { duration: 8 }])).toBe(2);
    });
    test('after preflight cache hits are free and totals are exact', () => {
        expect(bestCutPrice(quote, 3, 20, [{ cached: true, credits: 0 }, { cached: false, credits: 3 }, { cached: false, credits: 3 }])).toEqual({ total: 6, remaining: 14, maximum: false });
    });
    test('no price literal lives in the app layer', () => {
        const fs = require('fs');
        for (const f of ['bestCutFlow.ts', 'bestCutPlan.ts']) expect(fs.readFileSync(`${process.cwd()}/src/lib/${f}`, 'utf8')).not.toMatch(/credits\s*[:=]\s*[1-9]\b/);
    });
});

describe('best cut padding', () => {
    test('script reorder of neighbouring utterances in one clip never overlaps in the source', () => {
        // 'Second.' ends 0.1 s before 'First.' starts: padding must stop at the midpoint.
        const inputs = [{ mediaId: 'a', analysis: { version: 1 as const, assetId: 'a', duration: 3, provider: 'fal-scribe-v2' as const, transcript: 'Second. First.', language: 'en',
            chunks: [{ start: 0, end: 1, text: 'Second.' }, { start: 1.1, end: 2, text: 'First.' }] } }];
        const plan = buildBestCutPlan(inputs, 'First.\nSecond.')!;
        expect(plan).not.toBeNull();
        expect(plan.ranges.map(r => r.label)).toEqual(['First.', 'Second.']);
        expect(validateBestCutPlan(plan, inputs)).toBe(true);
    });
});
test('camera-roll media must carry bounded width and height or the editor validator refuses the timeline', () => {
    const { validateAgentTimeline } = require('../src/lib/editorAgentOperations');
    const { width, height, ...bare } = media('l-1', 5);
    expect(validateAgentTimeline(bestCutBefore([media('l-1', 5)]))).toBeNull();
    expect(validateAgentTimeline(bestCutBefore([bare as never]))).not.toBeNull();
});

describe('Balanced opening retake', () => {
    const spans: [string,number,number][] = [
        ['Welcome to my channel um today.',.608,2.394],
        ['Welcome to my channel today we cook pasta.',4.208,6.558],
        ['Add the salt and stir the pot.',8.406,10.001],
    ];
    function speaking(first = spans[0][0], second = spans[1][0], gap = 1.814) {
        const result = input('landscape', [], 12);
        result.analysis.chunks = spans.flatMap(([line,a,b],j) => {
            const start = j === 1 ? 2.394 + gap : a;
            return [first,second,line][j].split(' ').map((text,i,w) => ({
                text, start: +(start+(b-a)*i/w.length).toFixed(3), end: +(start+(b-a)*(i+1)/w.length).toFixed(3),
            }));
        });
        result.analysis.transcript = result.analysis.chunks.map(w=>w.text).join(' ');
        return result;
    }
    function alternative(inputs: BestCutInput[], fps = 30) {
        const result = buildBestCutPlanResult(inputs, '', 'balanced', fps, true);
        return result.ok ? result.opening?.plan : undefined;
    }
    test('a later one-word source can produce a three-frame tail in the real planner',()=>{
        const tail=input('tail',[['Stop.',0]],.5);
        tail.analysis.chunks[0].end=.01;
        const inputs=[speaking(),tail];
        const plan=alternative(inputs)!;
        const saved=applyBestCut(bestCutBefore([media('landscape',12),media('tail',.5)]),plan,inputs);
        expect(saved?.timeline.video.at(-1)).toMatchObject({mediaId:'tail',len:3});
    });
    test('only the speaking source contributes after silent input, with the full original available for undo', () => {
        const parsed = parseSmartCutAnalysis(speaking().analysis);
        if (!parsed.ok) throw Error(parsed.error);
        const inputs = [{mediaId:'landscape',analysis:parsed.analysis}], before = bestCutBefore([media('silent',12),media('landscape',12)]);
        const original = JSON.stringify({inputs,before});
        const normal = buildBestCutPlan(inputs)!;
        expect(normal.ranges.map(r=>[r.from,r.to,r.start])).toEqual([[15,75,0],[123,200,60],[249,303,137]]);
        expect(bestCutCaptions(normal,inputs,'text-0',0).items).toHaveLength(21);
        expect(buildBestCutPlanResult(inputs)).toEqual({ok:true,plan:normal});
        const plan = alternative(inputs)!;
        const captions = bestCutCaptions(plan, inputs, 'text-0', 0).items;
        expect([plan.ranges.map(r=>[r.from,r.to,r.start]),captions.length]).toEqual([[[123,200,0],[249,303,77]],15]);
        expect(plan).toMatchObject({removedRetakes:1, matchedLines:0, missingLines:[]});
        expect(captions.map(c=>c.text).join(' ')).toBe(spans.slice(1).map(s=>s[0]).join(' '));
        expect([captions[0].start,captions[8].start,captions[14].start+captions[14].len]).toEqual([3,80,128]);
        const saved = applyBestCut(before,plan,inputs)!.timeline;
        expect(JSON.parse(JSON.stringify(saved)).video.map((c:{mediaId:string;in:number})=>[c.mediaId,c.in])).toEqual([['landscape',123],['landscape',249]]);
        expect(JSON.stringify({inputs,before})).toBe(original);
        expect(bestCutCaptions(plan,inputs,'text-0',0,3).omitted).toBe(true);
        expect(bestCutCaptions(plan,inputs,'text-0',0,8).items.map(c=>c.text).join(' ')).toBe(captions.map(c=>c.text).join(' '));
        const script = buildBestCutPlan(inputs,spans.slice(1).map(s=>s[0]).join('\n'))!;
        expect(script.matchedLines).toBe(2);
        expect(script.ranges).toEqual(plan.ranges);
        for(const mode of ['punchy','educational','steps'] as const) {
            const other=buildBestCutPlan(inputs,'',mode)!;
            expect(other.ranges.map(r=>[r.from,r.to])).toEqual([[15,75],[123,200],[249,303]]);
            expect(bestCutCaptions(other,inputs,'text-0',0).items).toHaveLength(21);
        }
        expect(buildBestCutPlan(inputs,'','vlog')!.ranges.map(r=>[r.from,r.to])).toEqual([[249,308]]);
    });
    test.each([24,25,30,60])('whole words and contiguous frames at %i fps',fps=>{
        for (const gap of [.45,.451,1.999,2]) {
            const inputs=[speaking('Welcome to my garden uh today.', 'Welcome to my garden today we plant beans.',gap)];
            expect(buildBestCutPlan(inputs)!.removedRetakes).toBe(0);
            // Short gaps share one range in the ordinary plan. Never split it for this choice.
            if (gap < .75) { expect(alternative(inputs,fps)).toBeUndefined(); continue; }
            const plan=alternative(inputs,fps)!;
            expect(plan.removedRetakes).toBe(1);
            expect(validateBestCutPlan(plan,inputs)).toBe(true);
            expect(bestCutCaptions(plan,inputs,'text-0',0).items).toHaveLength(15);
        }
    });
    test('uncertain timing, changes and emphasis retain the opening',()=>{
        const keep = (item:BestCutInput) => {
            expect(buildBestCutPlan([item])!.removedRetakes).toBe(0);
            expect(alternative([item])).toBeUndefined();
        };
        for (const tail of ['yet','cannot','a dozen meals','scratch that','for nobody','unless cancelled','half a cup','half price','for members','with Sam']) {
            keep(speaking(undefined,'Welcome to my channel today we cook pasta '+tail+'.'));
        }
        keep(speaking('We cannot share this recipe um today.', 'We cannot share this recipe today we cook pasta.'));
        const reversed=speaking(); reversed.analysis.chunks.reverse(); keep(reversed);
        const tiny=speaking(); tiny.analysis.chunks[1].start-=.001; keep(tiny);
        const bad=speaking(); bad.analysis.chunks[4].text=['um'] as never; keep(bad);
        expect(alternative([speaking(),speaking()])).toBeUndefined();
        for(const gap of [.449,2.001]) keep(speaking(undefined,undefined,gap));
        for(const line of ['Um.', 'Uh.', 'Welcome to my channel "um" today.', 'Welcome to my channel um today?', 'Welcome to my kitchen um today.']) keep(speaking(line));
        for(const ending of ['we do not cook pasta.', 'we cook 2 meals.', 'we cook two meals.', 'we cook pasta!', 'actually we cook.', "we don't cook.", 'but we cook.', 'we cook we cook.', 'we cook pasta instead.']) keep(speaking(undefined,'Welcome to my channel today '+ending));
        keep(speaking(undefined,'Welcome to my channel tomorrow we cook pasta.'));
        keep(speaking('Go team um now.', 'Go team now we run together.'));
        const alone=speaking(); alone.analysis.chunks=alone.analysis.chunks.slice(0,6); keep(alone);
        const between=speaking(); between.analysis.chunks.splice(6,0,{text:'Pause.', start:3,end:3.2}); keep(between);
        const phrase=speaking(); phrase.analysis.provider='fal-wizper'; keep(phrase);
        const unknown=speaking(); unknown.analysis.language='und'; keep(unknown);
        const overlap=speaking(); overlap.analysis.chunks[1].start-=.01; keep(overlap);
        const a=speaking(), b=speaking(); b.mediaId='other';
        a.analysis.chunks=a.analysis.chunks.slice(0,6); b.analysis.chunks=b.analysis.chunks.slice(6);
        expect(buildBestCutPlan([a,b])!.removedRetakes).toBe(0);
    });
});

test('the caption grouping boundary cannot silently change the rest of an edit', () => {
    const inputs = [input('a', [['one two three four five six.',0], [Array(145).fill('word').join(' '), 4]], 58)];
    const plan = buildBestCutPlan([input('a', [['hello there.',0]], 58)])!;
    const second = { mediaId:'a', from:120, to:1740, start:90, label:'second' };
    const both = { ...plan, ranges:[{mediaId:'a', from:0, to:90, start:0, label:'first'}, second] };
    const short = { ...plan, ranges:[{...second, start:0}] };
    const cues = bestCutCaptions(both, inputs,'t',0).items;
    const alt = bestCutCaptions(short, inputs,'t',0).items;
    expect(alt).toHaveLength(145);
    expect(sameRetainedCaptions(cues, alt, 90)).toBe(false);
    expect(sameRetainedCaptions(cues, cues.slice(3).map(c => ({ ...c, start:c.start-90 })),90)).toBe(true);
});

test('pause length decides which silences go, without changing the editing style', () => {
    // "one two" then a 1.0 s silence, then "three four".
    const inputs = [input('a', [['one two', 1], ['three four.', 2.65]])];
    const cuts = (pauses: 'snappy' | 'natural' | 'relaxed') => { const result = buildBestCutPlanResult(inputs, '', 'balanced', 30, false, false, pauses);
        if (!result.ok) throw new Error(result.code); return [result.plan.ranges.length, result.plan.removedPauses]; };
    expect(cuts('relaxed')).toEqual([1, 0]);
    expect(cuts('natural')).toEqual([2, 1]);
    expect(cuts('snappy')).toEqual([2, 1]);
    expect(buildBestCutPlanResult(inputs, '', 'balanced')).toEqual(buildBestCutPlanResult(inputs, '', 'balanced', 30, false, false, 'natural'));
});
