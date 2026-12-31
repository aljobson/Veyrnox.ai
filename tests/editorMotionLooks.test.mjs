import test from 'node:test';
import assert from 'node:assert/strict';
import { emptySequence,addSequenceMedia,addSequenceClip,addSequenceText,updateSequenceClip,updateSequenceTrack,splitSequenceClip,trimSequence } from '../app/veyrnox/_lib/editorSequence.mjs';
import { COMBOS,evaluatedTransform } from '../app/veyrnox/_lib/editorAnimation.mjs';
import { ANIMATION_CATALOG,LOOP_CATALOG,MOTION_LOOKS,applyAnimationCatalog,applyMotionLook,motionLookOf } from '../app/veyrnox/_lib/editorAnimationCatalog.mjs';
import { CAMERA_MOTIONS,EDGE_MOTIONS,LOOP_MOTIONS,revealedLength } from '../app/veyrnox/_lib/editorMotionRecipes.mjs';
import { captionPresentation } from '../app/veyrnox/_lib/editorWords.mjs';
import { paintStyledText } from '../app/veyrnox/_lib/editorSequenceRender.mjs';
import { validateSequence } from '../app/veyrnox/_lib/editorSequenceValidation.mjs';

const fixture=()=>addSequenceText(addSequenceClip(addSequenceMedia(emptySequence(),{id:'source',kind:'video',frames:300,name:'Original',width:640,height:360,hasAudio:true}),'video','source',{len:120}),{text:'One two three four',start:0,len:120});
const video={track:'video',id:'v1'},title={track:'text',id:'t2'};
const ok=tl=>{assert.equal(tl.error,undefined);assert.equal(validateSequence(tl),null);return tl;};
const near=(actual,expected,tolerance=1e-9)=>{for(const key of Object.keys(expected))assert.ok(typeof expected[key]!=='number'?actual[key]===expected[key]:Math.abs(actual[key]-expected[key])<=tolerance,`${key}: ${actual[key]} != ${expected[key]}`);};
const still={in:'none',out:'none',duration:30};
const revealedText=(item,frame)=>item.text.slice(0,revealedLength(item,frame));

test('every entrance starts hidden, settles exactly in place, and every exit ends hidden',()=>{
    const clip=fixture().video[0],base=evaluatedTransform(clip,0,false);
    for(const name of Object.keys(EDGE_MOTIONS)) {
        const incoming={...clip,animation:{...still,in:name}},outgoing={...clip,animation:{...still,out:name}};
        assert.equal(evaluatedTransform(incoming,0).opacity,0,`${name} must start hidden`);
        assert.equal(evaluatedTransform(outgoing,119).opacity,0,`${name} must end hidden`);
        near(evaluatedTransform(incoming,30),base);near(evaluatedTransform(outgoing,89),base);
    }
});
test('no motion ever gives the renderer a zero size, an opacity outside 0 to 1, or a missing number',()=>{
    const clip=fixture().video[0];
    const animations=[...Object.keys(EDGE_MOTIONS).map(name=>({...still,in:name,out:name})),...COMBOS.map(combo=>({...still,combo,period:47,amount:1}))];
    for(const animation of animations)for(let frame=0;frame<120;frame++) {
        const t=evaluatedTransform({...clip,animation},frame);
        for(const key of ['x','y','scale','rotation','opacity'])assert.ok(Number.isFinite(t[key]),`${JSON.stringify(animation)} ${key}`);
        assert.ok(t.scale>0&&t.opacity>=0&&t.opacity<=1,`${JSON.stringify(animation)} at ${frame}: ${t.scale} ${t.opacity}`);
    }
});
test('new loops repeat exactly and do nothing at zero strength',()=>{
    const clip=fixture().video[0],base=evaluatedTransform(clip,0,false);
    for(const combo of Object.keys(LOOP_MOTIONS)) {
        const active={...clip,animation:{...still,combo,period:40,amount:.8}},off={...active,animation:{...active.animation,amount:0}};
        for(const frame of [0,3,9,21,33]){near(evaluatedTransform(active,frame+40),evaluatedTransform(active,frame),1e-9);near(evaluatedTransform(off,frame),base);}
        assert.ok(Array.from({length:40},(_,frame)=>evaluatedTransform(active,frame)).some(t=>Math.abs(t.x-base.x)+Math.abs(t.y-base.y)+Math.abs(t.scale-base.scale)+Math.abs(t.rotation-base.rotation)+Math.abs(t.opacity-base.opacity)>.01),combo);
    }
});
test('a camera move on a full-frame picture never uncovers its edge',()=>{
    const clip=fixture().video[0];
    for(const combo of MOTION_LOOKS.camera.map(item=>item.combo))for(const amount of [.1,.5,1])for(let frame=0;frame<120;frame++) {
        const t=evaluatedTransform({...clip,animation:{...still,combo,amount}},frame),spare=(t.scale-1)/2+1e-9;
        assert.ok(Math.abs(t.x-.5)<=spare&&Math.abs(t.y-.5)<=spare,`${combo} at ${frame}`);
    }
    assert.ok(MOTION_LOOKS.camera.every(item=>item.combo in CAMERA_MOTIONS));
});
test('split and trim keep every new motion on the same frames',()=>{
    for(const name of Object.keys(EDGE_MOTIONS))for(const combo of ['heartbeat','flicker','camera-left','glide-right']) {
        const tl=ok(updateSequenceClip(fixture(),'video','v1',{animation:{in:name,out:name,duration:30,combo,period:45,amount:.7}})),original=tl.video[0];
        for(const clip of ok(splitSequenceClip(tl,'video','v1',47)).video)for(let frame=0;frame<clip.len;frame++)near(evaluatedTransform(clip,frame),evaluatedTransform(original,clip.start+frame));
        const trimmed=ok(trimSequence(tl,'video','v1','in',19)).video[0];
        for(let frame=0;frame<trimmed.len;frame++)near(evaluatedTransform(trimmed,frame),evaluatedTransform(original,frame+19));
    }
});
test('words and letters uncover a title in order and leave it whole',()=>{
    const item={...fixture().text[0],animation:{...still,in:'words',duration:40}};
    assert.equal(revealedText(item,0),'One');assert.equal(revealedText(item,10),'One two');assert.equal(revealedText(item,39),'One two three four');assert.equal(revealedText(item,80),'One two three four');
    assert.deepEqual(captionPresentation(item,10),{text:item.text,ranges:[],shown:7});assert.deepEqual(captionPresentation(item,39),{text:item.text,ranges:[]});
    const leaving={...item,animation:{...still,out:'words',duration:40}};
    assert.equal(revealedText(leaving,60),'One two three four');assert.equal(revealedText(leaving,119),'');
    const typed={...item,text:'Hi 👩‍👩‍👧!',animation:{...still,in:'letters',duration:5}};
    assert.deepEqual([0,1,2,3,4].map(frame=>revealedText(typed,frame)),['H','Hi','Hi ','Hi 👩‍👩‍👧','Hi 👩‍👩‍👧!']);
    assert.equal(revealedText({...item,animation:undefined},0),item.text);
});
test('every look is valid, names real motions, and is recognised after it is applied',()=>{
    const names=new Set(ANIMATION_CATALOG.map(item=>item.id)),loops=new Set(LOOP_CATALOG.map(item=>item.id)),ids=Object.values(MOTION_LOOKS).flat().map(item=>item.id);
    assert.equal(new Set(ids).size,ids.length);assert.ok(ids.length>=47);
    for(const [group,looks] of Object.entries(MOTION_LOOKS))for(const item of looks) {
        assert.ok([item.in,item.out].every(name=>name===undefined||names.has(name))&&(item.combo===undefined||loops.has(item.combo)),item.id);
        const next=ok(applyMotionLook(fixture(),[title],group,item.id));
        assert.equal(motionLookOf(next.text[0],group),item.id);
        assert.equal(motionLookOf(ok(applyMotionLook(next,[title],group,'none')).text[0],group),'none');
    }
});
test('a look changes only its own channels, and None clears only those',()=>{
    let tl=ok(applyMotionLook(fixture(),[video],'in','in-pop'));tl=ok(applyMotionLook(tl,[video],'camera','loop-camera-in'));tl=ok(applyMotionLook(tl,[video],'out','out-shrink'));
    const a=tl.video[0].animation;assert.deepEqual([a.in,a.out,a.combo],['pop','shrink','camera-in']);
    const cleared=ok(applyMotionLook(tl,[video],'in','none')).video[0].animation;assert.deepEqual([cleared.in,cleared.out,cleared.combo],['none','shrink','camera-in']);
    assert.equal(motionLookOf(tl.video[0],'loop'),null);
});
test('several titles change together or not at all, and text reveals are refused on a picture',()=>{
    const tl=addSequenceText(fixture(),{text:'Second',start:10,len:60}),titles=tl.text.map(item=>({track:'text',id:item.id}));
    assert.ok(ok(applyMotionLook(tl,titles,'text','text-words')).text.every(item=>item.animation.in==='words'));
    const locked=updateSequenceTrack(tl,tl.text[1].trackId,{locked:true}),before=JSON.stringify(locked);
    assert.match(applyMotionLook(locked,titles,'text','text-words').error,/Unlock/);assert.equal(JSON.stringify(locked),before);
    assert.ok(applyMotionLook(tl,[video],'text','text-words').error);assert.ok(applyAnimationCatalog(tl,video,'in','letters').error);
    assert.ok(applyMotionLook(tl,[title],'text','missing').error);assert.ok(applyMotionLook(tl,[title],'nope','none').error);assert.ok(applyMotionLook(tl,[],'in','in-pop').error);
});
test('Japanese and Chinese uncover a character at a time, and no accent, emoji or flag is ever split',()=>{
    const reveal=(text,name,duration)=>Array.from({length:duration},(_,frame)=>revealedText({text,len:120,animation:{...still,in:name,duration}},frame));
    assert.deepEqual(reveal('世界、元気',  'words',4),['世','世界、','世界、元','世界、元気']);
    assert.deepEqual(reveal('コーヒー OK','words',5),['コ','コー','コーヒ','コーヒー','コーヒー OK']);
    for(const text of ['नमस्ते दुनिया','e\u0301tude','🇬🇧🇫🇷 ok','👍🏽👩‍👩‍👧❤️','مرحبًا بكم']) {
        const edges=new Set([0]);for(const part of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text))edges.add(part.index+part.segment.length);
        // A Hindi conjunct may be typed in its parts; a sign on its own may not.
        for(const shown of reveal(text,'letters',40))assert.ok(edges.has(shown.length)||/[\u094d]$/.test(shown)&&!/^\p{M}/u.test(text.slice(shown.length)),`${text}: ${shown}`);
    }
});
test('captions that follow the words are uncovered too',()=>{
    const words=['One','two','three','four'].map((text,i)=>({text,start:i*30,len:30})),caption=mode=>({caption:true,text:'One two three four',start:0,len:120,words,wordStyle:{mode,color:'#ffe66d'},animation:{...still,in:'letters',duration:90}});
    for(const mode of ['highlight','karaoke'])assert.deepEqual(captionPresentation(caption(mode),0),{text:'One two three four',ranges:[{from:0,to:1}],shown:1});
    assert.deepEqual(captionPresentation(caption('karaoke'),119).shown,undefined);
    // One word at a time: each word is typed as it is spoken.
    assert.deepEqual([30,37,44,59].map(frame=>{const {text,shown=text.length}=captionPresentation(caption('word'),frame);return text.slice(0,shown);}),['t','tw','two','two']);
});
test('a half-uncovered title is painted where the whole title sits',()=>{
    const painted=(item,offset)=>{const texts=[],boxes=[];const g=new Proxy({save(){},restore(){},translate(){},rotate(){},scale(){},beginPath(){},rect(){},clip(){},measureText:text=>({width:text.length*10}),strokeText(){},fillText(text,x,y){texts.push([text,g.textAlign,x,y]);},fillRect(...box){boxes.push(box);}},{});paintStyledText(g,640,360,{...item,offset});return {texts,boxes};};
    const item={...fixture().text[0],text:'Hello\nthere',style:{...fixture().text[0].style,backgroundOpacity:.5},animation:{...still,in:'letters',duration:20}};
    const early=painted(item,2),late=painted(item,13),whole=painted(item,60);
    assert.deepEqual(early.boxes,whole.boxes);assert.deepEqual(late.boxes,whole.boxes);
    assert.deepEqual(early.texts,[['He','left',-25,whole.texts[0][3]]]);
    assert.deepEqual(late.texts,[whole.texts[0],['th','left',-25,whole.texts[1][3]]]);
    assert.deepEqual(painted({...item,text:'مرحبا'},3).texts.map(([text,align,x])=>[text.length,align,x]),[[1,'right',25]]);
    assert.deepEqual(painted({...item,animation:{...still,out:'letters',duration:20}},119),{texts:[],boxes:[]});
});
test('a new look fits a split clip without replaying what it does not own',()=>{
    const half=(look,group,index)=>{const tl=ok(updateSequenceClip(fixture(),'video','v1',{animation:{...still,in:'pop',out:'fade',duration:15}}));const split=ok(splitSequenceClip(tl,'video','v1',60)),clip=split.video[index];
        const next=ok(applyMotionLook(split,[{track:'video',id:clip.id}],group,look));return next.video.find(item=>item.id===clip.id);};
    const leaving=half('out-shrink','out',0);assert.equal(evaluatedTransform(leaving,59).opacity,0);assert.equal(evaluatedTransform(leaving,0).opacity,0);
    const second=half('out-shrink','out',1);assert.equal(evaluatedTransform(second,59).opacity,0);assert.equal(evaluatedTransform(second,0).opacity,1);
    const entering=half('in-rise','in',1);assert.equal(evaluatedTransform(entering,0).opacity,0);assert.equal(evaluatedTransform(entering,59).opacity,0);
    const first=half('in-rise','in',0);assert.equal(evaluatedTransform(first,59).opacity,1);
    const camera=half('loop-camera-in','camera',1);assert.ok(Math.abs(evaluatedTransform(camera,59).scale-1.15)<1e-9);
    const looped=half('loop-pulse','loop',1).animation;assert.deepEqual([looped.offset,looped.span],[60,120]);
});
test('a look given to several titles can carry one length, period and strength',()=>{
    const tl=addSequenceText(fixture(),{text:'Second',start:10,len:60}),titles=tl.text.map(item=>({track:'text',id:item.id}));
    const next=ok(applyMotionLook(tl,titles,'text','text-type-pulse',{duration:40,period:80,amount:.9}));
    assert.ok(next.text.every(({animation:a})=>a.duration===40&&a.period===80&&a.amount===.9));
    // An entrance has no period, so it leaves that of the loop alone.
    assert.equal(ok(applyMotionLook(tl,titles,'in','in-pop',{duration:40,period:80})).text[0].animation.period,60);
});
