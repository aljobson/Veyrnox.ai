/** Original motion recipes. Each is a pure function of its progress, so a split, trimmed or reordered clip draws the same frame. */
const TURN=Math.PI*2;
/** A layer is never drawn at zero size: the phone renderer refuses it. */
const SMALLEST=.02;
const clamp=v=>Math.max(0,Math.min(1,v));
const smooth=p=>p*p*(3-2*p);
const easeOut=p=>1-(1-p)**3;
const overshoot=p=>1+2.70158*(p-1)**3+1.70158*(p-1)**2;
const spring=p=>p<=0?0:p>=1?1:2**(-10*p)*Math.sin((p*10-.75)*TURN/3)+1;
const landing=p=>p<.6?(p/.6)**2:1-.15*Math.sin((p-.6)/.4*Math.PI);
const appear=(t,p,speed)=>{t.opacity*=clamp(p*speed);};
const resize=(t,factor)=>{t.scale*=Math.max(SMALLEST,factor);};

/** Entrance and exit: p runs from 0 (hidden) to 1 (exactly the clip's own position). */
export const EDGE_MOTIONS=Object.freeze({
    pop(t,p){resize(t,.3+.7*overshoot(p));appear(t,p,3);},
    drop(t,p,exiting){t.y+=exiting?(1-p)**2*.8:-(1-landing(p))*.6;appear(t,p,4);},
    shrink(t,p){resize(t,p);appear(t,p,4);},
    rise(t,p){t.y+=(1-easeOut(p))*.12;appear(t,p,1);},
    grow(t,p){resize(t,1+(1-p)*.8);appear(t,p,1);},
    twirl(t,p,exiting){t.rotation+=(exiting?1:-1)*(1-overshoot(p))*120;appear(t,p,2);},
    elastic(t,p){resize(t,.2+.8*spring(p));appear(t,p,4);},
    stomp(t,p){resize(t,1+(1-p)**3*1.5);appear(t,p,3);},
    impact(t,p){resize(t,1+(1-p)**4*.9);t.rotation+=Math.sin(p*TURN*3)*(1-p)*4;appear(t,p,5);},
    lift(t,p){t.y+=(1-easeOut(p))*.04;appear(t,p,2);},
    gentle(t,p){resize(t,.96+.04*smooth(p));t.opacity*=smooth(p);}
});

const FLICKER=Object.freeze([0,0,.8,0,.6,0,0,0,0,.9,.2,0,0,0,0,0]);
const beat=u=>Math.exp(-(((u-.15)/.06)**2))+.7*Math.exp(-(((u-.38)/.06)**2));
/** Repeating motion: phase is the angle inside one period, turn its 0..1 position, a the strength. */
export const LOOP_MOTIONS=Object.freeze({
    breathe(t,{phase,a}){const swell=1-Math.cos(phase);t.scale*=1+swell*.04*a;t.opacity*=1-swell*.15*a;},
    pendulum(t,{phase,a}){t.rotation+=Math.sin(phase)*18*a;t.x-=Math.sin(phase)*.03*a;},
    shake(t,{phase,a}){t.x+=Math.sin(phase*6)*.012*a;t.rotation+=Math.sin(phase*5)*1.5*a;},
    jitter(t,{phase,a}){t.x+=(Math.sin(phase*7)+Math.sin(phase*11))*.006*a;t.y+=(Math.sin(phase*9)+Math.sin(phase*13))*.006*a;},
    orbit(t,{phase,a}){t.x+=Math.cos(phase)*.07*a;t.y+=Math.sin(phase)*.07*a;},
    heartbeat(t,{turn,a}){t.scale*=1+beat(turn)*.18*a;},
    flicker(t,{turn,a}){t.opacity*=1-FLICKER[Math.min(FLICKER.length-1,Math.floor(turn*FLICKER.length))]*a;}
});

/** One slow move across the whole clip, u from 0 to 1. Pans enlarge first, so a full-frame picture never shows its edge. */
export const CAMERA_MOTIONS=Object.freeze({
    'camera-in'(t,u,a){t.scale*=1+.3*a*u;},
    'camera-out'(t,u,a){t.scale*=1+.3*a*(1-u);},
    'camera-left'(t,u,a){t.scale*=1+.24*a;t.x+=(.5-u)*.24*a;},
    'camera-right'(t,u,a){t.scale*=1+.24*a;t.x+=(u-.5)*.24*a;},
    'camera-up'(t,u,a){t.scale*=1+.2*a+.2*a*u;t.y+=(.5-u)*.2*a;},
    'camera-down'(t,u,a){t.scale*=1+.2*a+.2*a*u;t.y+=(u-.5)*.2*a;},
    'glide-left'(t,u,a){t.x+=(.5-u)*.3*a;},
    'glide-right'(t,u,a){t.x+=(u-.5)*.3*a;}
});

/** Entrances and exits that uncover a title's words or letters. They move nothing, so they suit text only. */
export const TEXT_REVEALS=Object.freeze(['words','letters']);
/** One visible letter: accents, emoji parts and flag pairs stay together. The phone has no Intl.Segmenter, so both platforms use this. */
const LETTERS=/[\u{1f1e6}-\u{1f1ff}]{2}|[^](?:[\p{M}\u200c\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]|\u200d[^])*/gu;
/** One word. Japanese and Chinese are written without spaces, so there each character counts and keeps the punctuation after it. */
const WORDS=/\s*(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]\p{M}*[、。，．！？：；」』）】〉》…]*|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+)/gu;
/** How much of the text is uncovered at this frame, in UTF-16 units. The rest keeps its place, so nothing moves as it appears. */
export function revealedLength(item,offset) {
    const a=item.animation;let length=item.text.length;
    if(!a)return length;
    const at=offset+(a.offset||0),span=a.span||item.len;
    for(const [name,progress] of [[a.in,(at+1)/a.duration],[a.out,(span-1-at)/a.duration]]) {
        if(!TEXT_REVEALS.includes(name)||progress>=1)continue;
        const parts=item.text.match(name==='words'?WORDS:LETTERS)||[];
        length=Math.min(length,parts.slice(0,Math.ceil(clamp(progress)*parts.length)).join('').length);
    }
    return length;
}
export function moveEdge(name,t,p,exiting) {EDGE_MOTIONS[name]?.(t,p,exiting);}
export function moveThroughout(name,t,{at,period,span,a}) {
    const turn=((at/period)%1+1)%1;
    LOOP_MOTIONS[name]?.(t,{phase:at/period*TURN,turn,a});
    CAMERA_MOTIONS[name]?.(t,clamp(at/Math.max(1,span-1)),a);
}
