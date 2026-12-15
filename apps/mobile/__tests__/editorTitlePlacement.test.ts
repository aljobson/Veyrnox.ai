import { measuredPlan, titleOnly } from '../src/lib/editorTitleFit';
import { checkPlan } from '../src/lib/editorAgentPlan';
import { emptyTimeline } from '../src/lib/nativeEditorModel';
import { bestCutCaptions } from '../src/lib/bestCutCaptions';
import type { BestCutPlan } from '../src/lib/bestCutPlan';

import { placeTitle, TITLE_FRAMES } from '../src/lib/editorTitlePlacement';
import { mediaFrames } from '../src/lib/editorOverlay';

test('an empty timeline keeps the old behaviour: at the playhead, three seconds', () => {
    expect(placeTitle(0, 0, 0)).toEqual({ start: 0, len: TITLE_FRAMES });
    expect(placeTitle(500, 0, 120)).toEqual({ start: 120, len: TITLE_FRAMES });
});
test('with video, a title in the middle of the clip is left where it was', () => {
    expect(placeTitle(100, 1000, 1000)).toEqual({ start: 100, len: TITLE_FRAMES });
});
test('with video, a title at or past the end is pulled back so it ends at the clip end', () => {
    expect(placeTitle(1000, 1000, 1000)).toEqual({ start: 910, len: TITLE_FRAMES });
    expect(placeTitle(5000, 1000, 1000)).toEqual({ start: 910, len: TITLE_FRAMES });
    expect(placeTitle(950, 1000, 1000)).toEqual({ start: 910, len: TITLE_FRAMES });
});
test('a clip shorter than the title gets a title as long as the clip', () => {
    expect(placeTitle(40, 60, 60)).toEqual({ start: 0, len: 60 });
});

test('the end a title must respect counts audio too, so a title never lengthens an audio-only project', () => {
    const end = mediaFrames({ video: [], audio: [{ start: 0, len: 120 } as never] });
    expect(placeTitle(500, end, 120)).toEqual({ start: 30, len: TITLE_FRAMES });
});

const title = { op: 'addText', text: 'Title', start: 0, len: 30 };
test.each(['9:16','16:9'] as const)('reserves the full span on %s across visible locked tracks', aspect => {
    const doc = emptyTimeline();
    doc.aspect = aspect;
    doc.tracks.push({ id:'text-1', kind:'text', name:'Captions', locked:true, muted:false, hidden:false });
    doc.text.push({ id:'t1', trackId:'text-1', start:29, len:2, text:'tail', x:.5, y:.85, size:6 });
    doc.seq = 1;
    const original = JSON.stringify(doc);
    const result = checkPlan(doc, { commands:[title, title] });
    expect(result.next?.text.map(c => c.y)).toEqual([.85,.2,.5]);
    expect(result.placements?.[0].frame).toEqual(29);
    expect(checkPlan(doc, { commands:[title,title,title] }).next).toBeUndefined();
    expect(JSON.stringify(doc)).toEqual(original);
    doc.text[0].start = 30;
    expect(checkPlan(doc, {commands:[title]}).next?.text[1].y).toBe(.85);
});

test('new captions keep a gap, group equal starts and hand shared frames to the incoming word', () => {
    const plan: BestCutPlan = { fps:30, ranges:[{from:0,to:90,mediaId:'m',start:0,label:''}],
        removedPauses:0, removedRetakes:0, removedRepeats:0, matchedLines:0, missingLines:[],
        droppedClips:0, warnings:[], warningDetails:[] };
    const chunks = [{start:.17,end:.41,text:'Welcome'}, {start:.41,end:.7,text:'to'},
        {start:.8,end:.82,text:'my'}, {start:.82,end:1,text:'channel'}];
    const result = bestCutCaptions(plan,[{mediaId:'m',analysis:{version:1,provider:'fal-scribe-v2',duration:3,
        assetId:'m',language:'en',transcript:'Welcome to my channel',chunks}}],'text-0',0);
    expect(result.items.map(c => [c.text,c.start,c.start+c.len])).toEqual([['Welcome',5,12],['to',12,21],['my channel',24,30]]);
    expect(result.omitted).toBe(false);
    const rounded = bestCutCaptions(plan,[{mediaId:'m',analysis:{version:1,provider:'fal-scribe-v2',duration:3,
        assetId:'m',language:'en',transcript:'A B',chunks:[{start:1,end:1,text:'A'},{start:1.2,end:1.4,text:'B'}]}}],'text-0',0);
    expect(rounded.omitted).toBe(true);
    expect(rounded.items.map(c => c.text)).toEqual(['B']);
});

test.each([true,false])('AI titles choose visible unlocked lanes, hidden first = %s', first=>{
    const doc=emptyTimeline();
    doc.aspect='9:16';
    const original=doc.tracks.find(t=>t.kind==='text')!;
    original.hidden=true;
    const visible={...original,hidden:false,id:'text-1'};
    if(first) doc.tracks.push(visible); else doc.tracks.unshift(visible);
    const before=JSON.stringify(doc);
    const placed=checkPlan(doc,{commands:[{...title,text:'Welcome to my channel'}]});
    expect(placed.next?.text[0]).toMatchObject({trackId:visible.id,y:.85});
    expect(JSON.stringify(doc)).toEqual(before);
    visible.hidden=true;
    expect(checkPlan(doc,{commands:[title]}).next).toBeUndefined();
    visible.hidden=false;
    visible.locked=true;
    expect(checkPlan(doc,{commands:[title]}).next).toBeUndefined();
});

test('width and occupied positions have separate atomic refusals',()=>{
    const doc=emptyTimeline();
    doc.aspect='9:16';
    const width=measuredPlan(checkPlan(doc,{commands:[title,{...title,text:'W'.repeat(150)}]}),
        text=>({scale:text.startsWith('W')?.79:1,left:-.4,right:.4,top:-.04,bottom:.04}));
    const crowded=checkPlan(doc,{commands:[title,title,title,title]});
    expect(width.next).toBeUndefined();
    expect(crowded.next).toBeUndefined();
    expect(width.error).toMatch(/shorter/i);
    expect(crowded.error).toMatch(/No clear space/i);
    expect(crowded.error).not.toMatch(/timing/i);
});

test.each(['9:16','16:9'] as const)('new titles on %s require measured paint and unrounded scale',aspect=>{
    const doc=emptyTimeline(); doc.aspect=aspect;
    const bounds={scale:.8,left:-.45,right:.45,top:-.04,bottom:.04};
    for(const text of ['i'.repeat(90),'مرحبا بكم في قناتي','こんにちは世界','森'.repeat(24)]) {
        const plan=checkPlan(doc,{commands:[{...title,text}]});
        expect(measuredPlan(plan,()=>bounds).ok).toBe(true);
        for(const bad of [{scale:.79999},{left:-.45001},{right:.451},{bottom:.11},{scale:NaN}])
            expect(measuredPlan(plan,()=>({...bounds,...bad})).next).toBeUndefined();
        expect(measuredPlan(plan,()=>null).next).toBeUndefined();
    }
    expect(doc.text).toEqual([]);
});
test('only clear standalone title requests can be stopped before Send',()=>{
    for(const s of ['Add a title','Add title “Sunset”','Title: Morning','Add a title Welcome to my channel','タイトルを追加']) expect(titleOnly(s)).toBe(true);
    for(const s of ['Split and lower volume','Remove the title','Add a title and split the clip','Move title up','Text color','Add a title then trim the clip']) expect(titleOnly(s)).toBe(false);
});

test.each(['9:16','16:9','custom:4x3'] as const)('use frozen %s export dimensions without rewriting source aspect',aspect=>{
    const doc=emptyTimeline();
    doc.aspect='source';
    const plan=checkPlan(doc,{commands:[title]},undefined,undefined,aspect);
    const sizes:number[][]=[];
    const result=measuredPlan(plan,(_,w,h)=>{
        sizes.push([w,h]);
        return {scale:1,left:-.4,right:.4,top:-.04,bottom:.04};
    });
    expect(result.next?.aspect).toBe('source');
    expect(sizes).toEqual(aspect==='9:16'?[[720,1280],[1080,1920],[2160,3840]]:
        aspect==='16:9'?[[1280,720],[1920,1080],[3840,2160]]:[[960,720],[1440,1080],[2880,2160]]);
});
