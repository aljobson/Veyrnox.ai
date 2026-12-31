import { helperEnglish, helperDiagnostic } from '../../../lib/helperMessages.mjs';
import { ANIMATIONS, COMBOS } from './editorAnimation.mjs';
import { updateSequenceClip, trackFor } from './editorSequence.mjs';
import { validateSequence } from './editorSequenceValidation.mjs';
import { CAMERA_MOTIONS, TEXT_REVEALS } from './editorMotionRecipes.mjs';
const preset=(id,name,description)=>Object.freeze({id,name,description});
/** Original motion and reveal recipes. Cards refer to the actual shared frame evaluator, never downloaded assets. */
export const ANIMATION_CATALOG=Object.freeze([
    preset('none','None','Keep the original motion and opacity.'),
    preset('fade','Fade','Reveal or conceal the clip by changing opacity.'),
    preset('slide-left','Slide left','Enter from the left; exit to the right.'),
    preset('slide-right','Slide right','Enter from the right; exit to the left.'),
    preset('slide-up','Slide up','Enter from above or exit above the picture.'),
    preset('slide-down','Slide down','Enter from below or exit below the picture.'),
    preset('zoom','Zoom','Grow from half size on entry; shrink on exit.'),
    preset('spin','Half turn','Turn 180 degrees while revealing or concealing the clip.'),
    preset('bounce','Damped bounce','Settle into place with a shrinking vertical bounce.'),
    preset('wipe-left','Wipe from left','Reveal from the left on entry; retract toward the left on exit.'),
    preset('wipe-right','Wipe from right','Reveal from the right on entry; retract toward the right on exit.'),
    preset('wipe-up','Wipe from top','Reveal from the top on entry; retract toward the top on exit.'),
    preset('wipe-down','Wipe from bottom','Reveal from the bottom on entry; retract toward the bottom on exit.'),
    preset('pop','Pop','Spring just past full size, then settle.'),
    preset('drop','Drop','Fall in from above and land; fall away on exit.'),
    preset('shrink','Shrink','Grow from a point on entry; shrink to a point on exit.'),
    preset('rise','Rise','Fade while moving up a short way into place.'),
    preset('grow','Grow through','Fade while settling from a larger size.'),
    preset('twirl','Twirl','Turn part way, swing past and settle.'),
    preset('elastic','Elastic','Stretch past full size several times before settling.'),
    preset('stomp','Stomp','Land hard from far above the picture.'),
    preset('impact','Impact','Hit at full size with a short rattle.'),
    preset('lift','Soft lift','Fade while lifting very slightly.'),
    preset('gentle','Gentle','Fade with a barely visible change of size.'),
    preset('words','Word by word','Uncover a title one word at a time.'),
    preset('letters','Typewriter','Uncover a title one letter at a time.')
]);
export const LOOP_CATALOG=Object.freeze([
    preset('none','None','Keep the original motion.'),
    preset('float','Float','Move gently above and below the original position.'),
    preset('pulse','Pulse','Grow and shrink around the original scale.'),
    preset('spin','Turn','Turn continuously around the clip centre.'),
    preset('drift','Drift','Follow a smooth elliptical path.'),
    preset('sway','Sway','Move gently from side to side.'),
    preset('wobble','Wobble','Rock the angle with a small sideways motion.'),
    preset('bounce','Loop bounce','Rise and return with a small change of scale.'),
    preset('breathe','Breathe','Swell slowly while softening slightly.'),
    preset('pendulum','Pendulum','Swing like a weight on a string.'),
    preset('shake','Shake','Tremble quickly from side to side.'),
    preset('jitter','Jitter','Move restlessly around the original position.'),
    preset('orbit','Orbit','Travel in a small circle.'),
    preset('heartbeat','Heartbeat','Beat twice, then rest.'),
    preset('flicker','Neon flicker','Flicker like a neon sign.'),
    preset('camera-in','Slow push in','Move closer across the whole clip.'),
    preset('camera-out','Slow pull out','Move away across the whole clip.'),
    preset('camera-left','Pan left','Slide the picture left across the whole clip.'),
    preset('camera-right','Pan right','Slide the picture right across the whole clip.'),
    preset('camera-up','Drift up and in','Move up and closer across the whole clip.'),
    preset('camera-down','Drift down and in','Move down and closer across the whole clip.'),
    preset('glide-left','Glide left','Travel slowly left across the whole clip.'),
    preset('glide-right','Glide right','Travel slowly right across the whole clip.')
]);
const look=(id,change)=>Object.freeze({id,...change});
const entrance=(id,duration=15)=>look(`in-${id}`,{in:id,duration}), exit=(id,duration=15)=>look(`out-${id}`,{out:id,duration});
const loop=(id,period=60,amount=.5)=>look(`loop-${id}`,{combo:id,period,amount});
/** One tap each. A look names only the channels it sets, so an entrance keeps the clip's own exit and loop. */
export const MOTION_LOOKS=Object.freeze({
    in:Object.freeze(['fade','slide-left','slide-right','slide-up','slide-down','zoom','pop','spin','bounce','drop','rise','elastic','wipe-left','wipe-right','wipe-up','wipe-down'].map(id=>entrance(id,id==='elastic'||id==='drop'?24:15))),
    out:Object.freeze(['fade','slide-left','slide-right','slide-up','slide-down','zoom','spin','shrink','drop','wipe-left','wipe-right','wipe-up','wipe-down'].map(id=>exit(id))),
    both:Object.freeze([
        look('both-pop',{in:'pop',out:'fade',duration:15}),look('both-rise',{in:'rise',out:'fade',duration:18}),look('both-through',{in:'zoom',out:'grow',duration:18}),
        look('both-twirl',{in:'twirl',out:'fade',duration:20}),look('both-elastic',{in:'elastic',out:'shrink',duration:24}),look('both-stomp',{in:'stomp',out:'fade',duration:12})
    ]),
    loop:Object.freeze([loop('pulse'),loop('breathe',120),loop('float',90),loop('drift',90),loop('glide-left'),loop('glide-right'),loop('sway',90),loop('pendulum',90),loop('shake',30),loop('jitter',45),loop('orbit',120),loop('heartbeat',36),loop('wobble'),loop('bounce'),loop('spin',120,1)]),
    camera:Object.freeze(['camera-in','camera-out','camera-left','camera-right','camera-up','camera-down'].map(id=>loop(id))),
    text:Object.freeze([
        look('text-words',{in:'words',duration:45}),look('text-letters',{in:'letters',duration:45}),look('text-type-pulse',{in:'letters',combo:'pulse',duration:30,period:45,amount:.4}),
        look('text-word-beat',{in:'words',combo:'heartbeat',duration:45,period:36,amount:.5}),look('text-flicker',{in:'fade',combo:'flicker',duration:6,period:75,amount:1}),
        look('text-lift',{in:'lift',out:'fade',duration:10}),look('text-impact',{in:'impact',out:'fade',duration:12}),look('text-gentle',{in:'gentle',out:'gentle',duration:24})
    ])
});
/** What each group owns: "None" clears these channels and no others. */
const GROUP_CHANNELS=Object.freeze({in:['in'],out:['out'],both:['in','out'],loop:['combo'],camera:['combo'],text:['in','out','combo']});
const STILL=Object.freeze({in:'none',out:'none',duration:15,combo:'none',period:60,amount:.5});
const needsText=animation=>[animation.in,animation.out].some(name=>TEXT_REVEALS.includes(name));
/** The look this clip has in a group, 'none', or null for a motion that is not one of the group's looks. */
export function motionLookOf(clip,group) {
    const a={...STILL,...clip?.animation},owned=GROUP_CHANNELS[group];
    if(!owned)return null;
    if(owned.every(key=>a[key]==='none'))return 'none';
    return MOTION_LOOKS[group].find(item=>owned.every(key=>a[key]===(item[key]||'none')))?.id??null;
}
const TIMING=Object.freeze(['duration','period','amount']);
/** A split or trimmed clip keeps its place in the original motion. A new look is fitted to this clip, without replaying a channel it does not own. */
function fitted(clip,animation,group,chosen) {
    const {offset=0,span}=animation;
    if(span===undefined||chosen.id===undefined||(group==='loop'&&!CAMERA_MOTIONS[chosen.combo]))return {};
    if(group==='out')return {offset,span:offset+clip.len};
    if(group==='in')return {offset:0,span:Math.max(1,span-offset)};
    return {offset:0,span:clip.len};
}
/** Applies a look, or 'none', to one clip or to several titles as a single checked replacement. `timing` replaces the look's own length, period and strength. */
export function applyMotionLook(tl,targets,group,id,timing={}) {
    const owned=GROUP_CHANNELS[group],chosen=id==='none'?{}:MOTION_LOOKS[group]?.find(item=>item.id===id);
    if(!owned||!chosen||!targets.length)return {error:'Choose a current animation preset.'};
    let next=tl;
    for(const target of targets) {
        const problem=animationSelectionProblem(next,target);if(problem)return {error:problem};
        const clip=next[target.track].find(item=>item.id===target.id),base={...STILL,...clip.animation};
        const animation={...base,...Object.fromEntries(owned.map(key=>[key,chosen[key]||'none'])),...Object.fromEntries(TIMING.filter(key=>chosen[key]!==undefined).map(key=>[key,timing[key]??chosen[key]])),...fitted(clip,base,group,chosen)};
        if(target.track!=='text'&&needsText(animation))return {error:'Choose a current animation preset.'};
        next=updateSequenceClip(next,target.track,target.id,{animation});
        if(next.error)return next;
    }
    return next;
}
export function searchAnimations(mode='in',query='') {
    const words=String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (mode==='loop'?LOOP_CATALOG:ANIMATION_CATALOG).filter(item=>words.every(word=>`${item.name} ${item.description}`.toLowerCase().includes(word)));
}
export function animationSelectionProblem(tl,selected) {
    if(!['video','text'].includes(selected?.track) || typeof selected.id!=='string')return helperEnglish('select_one_visual_clip_title_or_caption');
    const clip=tl[selected.track]?.find(item=>item.id===selected.id);
    if(!clip)return helperEnglish('select_a_current_visual_clip_title_or_caption');
    if(trackFor(tl,clip)?.locked)return helperEnglish('unlock_this_track_before_changing_animation');
    return null;
}
/** Parent history receives one checked replacement. Applying one channel preserves every other channel and motion key. */
export function applyAnimationCatalog(tl,selected,mode,presetId,{duration=15,period=60,amount=.5,restart=false}={}) {
    const problem=validateSequence(tl)||animationSelectionProblem(tl,selected);if(problem)return {error:problem};
    if(!['in','out','loop'].includes(mode) || !(mode==='loop'?COMBOS:ANIMATIONS).includes(presetId))return {error:'Choose a current animation preset.'};
    if(!Number.isInteger(duration)||duration<1||duration>120||!Number.isInteger(period)||period<1||period>18000||!Number.isFinite(amount)||amount<0||amount>1||typeof restart!=='boolean')return {error:'Choose valid animation timing and strength.'};
    if(selected.track!=='text'&&TEXT_REVEALS.includes(presetId))return {error:'Choose a current animation preset.'};
    const clip=tl[selected.track].find(item=>item.id===selected.id),base=clip.animation||{in:'none',out:'none',duration:15};
    const animation={...base,...(mode==='loop'?{combo:presetId,period,amount}:{[mode]:presetId,duration}),...(restart?{offset:0,span:clip.len}:{})};
    return updateSequenceClip(tl,selected.track,selected.id,{animation});
}
export function resetAnimationCatalog(tl,selected) {
    const problem=validateSequence(tl)||animationSelectionProblem(tl,selected);if(problem)return {error:problem};
    return updateSequenceClip(tl,selected.track,selected.id,{animation:{in:'none',out:'none',duration:15,combo:'none',period:60,amount:.5}});
}

/** Locale-neutral display diagnostic; the legacy string interface remains available. */
export const animationSelectionProblemDiagnostic = (...args) => helperDiagnostic(animationSelectionProblem(...args));
