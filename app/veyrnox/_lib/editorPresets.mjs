import { helperEnglish } from '../../../lib/helperMessages.mjs';
import { addSequenceText, updateSequenceClip, addSequenceMedia, addSequenceClip, addSequenceTrack, sequenceEnd } from './editorSequence.mjs';
import { FILTER_DEFAULTS, TEXT_DEFAULTS } from './editorSequenceValidation.mjs';
import { titlePlace } from './editorTitleLayer.mjs';
// Original preset definitions; no licensed CapCut assets or effects.
export const LOOKS = Object.freeze([
    { id: 'clean', name: 'Clean', filter: { ...FILTER_DEFAULTS } },
    { id: 'mono', name: 'Monochrome', filter: { ...FILTER_DEFAULTS, saturate: 0, contrast: 1.15 } },
    { id: 'warm', name: 'Warm film', filter: { ...FILTER_DEFAULTS, brightness: 1.08, saturate: 0.85, hue: -12 } },
    { id: 'vivid', name: 'Vivid', filter: { ...FILTER_DEFAULTS, saturate: 1.5, contrast: 1.1 } },
    { id: 'soft', name: 'Soft focus', filter: { ...FILTER_DEFAULTS, blur: 2, brightness: 1.05 } },
]);
export const TITLE_STYLES = Object.freeze([
    { name: 'Clean title', size: 8, y: 0.5, style: { ...TEXT_DEFAULTS } },
    { name: 'Lower third', size: 5, y: 0.85, style: { ...TEXT_DEFAULTS, align: 'left', background: '#101827', backgroundOpacity: 0.9 }, x: 0.08 },
    { name: 'Editorial', size: 9, y: 0.5, style: { ...TEXT_DEFAULTS, font: 'serif', weight: 'normal', strokeWidth: 0 } },
    { name: 'Caption highlight', size: 5, y: 0.85, style: { ...TEXT_DEFAULTS, color: '#ffe66d', backgroundOpacity: 0.7 } },
    { name:'Serif quote',size:7,y:.5,style:{...TEXT_DEFAULTS,font:'Georgia',weight:'normal',italic:true,lineHeight:1.4,strokeWidth:0,shadowColor:'#000000',shadowOpacity:.6,shadowBlur:6,shadowX:2,shadowY:2} },
    { name:'Neon heading',size:10,y:.5,style:{...TEXT_DEFAULTS,color:'#32d6c5',strokeWidth:0,shadowColor:'#32d6c5',shadowOpacity:1,shadowBlur:12,shadowX:0,shadowY:0} },
    { name:'Typewriter',size:6,y:.8,style:{...TEXT_DEFAULTS,font:'Courier New',weight:'normal',letterSpacing:2,background:'#101827',backgroundOpacity:.85,strokeWidth:0} },
    { name:'Warm label',size:5,y:.85,style:{...TEXT_DEFAULTS,color:'#101827',background:'#ffe66d',backgroundOpacity:1,strokeWidth:0} },
    { name:'Bold impact',size:12,y:.5,style:{...TEXT_DEFAULTS,font:'Impact',weight:'bold',stroke:'#000000',strokeWidth:5,letterSpacing:-1} },
    { name:'Minimal subtitle',size:4,y:.9,style:{...TEXT_DEFAULTS,weight:'normal',background:'#000000',backgroundOpacity:.55,strokeWidth:0} },
    { name:'Retro pop',size:9,y:.5,style:{...TEXT_DEFAULTS,color:'#ff8bd1',stroke:'#34205c',strokeWidth:5,shadowColor:'#32d6c5',shadowOpacity:1,shadowBlur:0,shadowX:5,shadowY:5} },
    { name:'Documentary',size:5,y:.82,style:{...TEXT_DEFAULTS,font:'Georgia',weight:'normal',align:'left',strokeWidth:0,background:'#000000',backgroundOpacity:.7},x:.08 },
    { name:'Kinetic block',size:10,y:.5,style:{...TEXT_DEFAULTS,color:'#101827',background:'#32d6c5',backgroundOpacity:1,strokeWidth:0,letterSpacing:1} },
    { name:'Luxury serif',size:8,y:.5,style:{...TEXT_DEFAULTS,font:'Times New Roman',weight:'normal',letterSpacing:4,strokeWidth:0,shadowColor:'#000000',shadowOpacity:.4,shadowBlur:8,shadowX:0,shadowY:3} },
    { name:'Breaking headline',size:8,y:.78,style:{...TEXT_DEFAULTS,align:'left',color:'#ffffff',background:'#c62828',backgroundOpacity:1,strokeWidth:0},x:.06 },
    { name:'Outlined',size:10,y:.5,style:{...TEXT_DEFAULTS,color:'#000000',stroke:'#ffffff',strokeWidth:4,shadowOpacity:0} },
]);
export function insertTitlePreset(tl, name, frame) {
    const preset = TITLE_STYLES.find(s => s.name === name);
    if (!preset) return { error: 'Choose a text style.' };
    const { name: _name, ...style } = preset;
    const title = { text: name === 'Lower third' ? 'Name\nYour role' : 'Your title', start: Math.min(frame, 17910), len: 90, ...style, animation: { in: 'fade', out: 'fade', duration: 15 } };
    const { timeline, trackId, y } = titlePlace(tl, title);
    return addSequenceText(timeline, { ...title, y, ...(trackId ? { trackId } : {}) });
}
/** Gives a title already on the timeline a preset's look. Its words, time, height and motion stay. */
export function restyleTitle(tl, id, name) {
    const preset = TITLE_STYLES.find(s => s.name === name), item = tl.text.find(text => text.id === id);
    if (!preset || !item) return { error: 'Choose a text style.' };
    // Text is drawn from its side, so a new side needs its own starting point.
    const sameSide = (item.style?.align ?? TEXT_DEFAULTS.align) === preset.style.align;
    return updateSequenceClip(tl, 'text', id, { size: preset.size, style: { ...preset.style }, ...(sameSide ? {} : { x: preset.x ?? 0.5 }) });
}
export function applyLook(tl, id, name, intensity = 1) {
    const preset = LOOKS.find(s => s.id === name); if (!preset) return { error: 'Choose a look.' };
    const filter = Object.fromEntries(Object.entries(preset.filter).map(([key, v]) => [key, FILTER_DEFAULTS[key] + (v - FILTER_DEFAULTS[key]) * intensity]));
    return updateSequenceClip(tl, 'video', id, { filter });
}

export const EDIT_TEMPLATE_CATALOG = Object.freeze([
    {name:'Title intro',description:helperEnglish('a_clean_animated_opening_title')},
    {name:'Slideshow',description:helperEnglish('append_selected_shots_with_gentle_motion')},
    {name:'Picture in picture',description:helperEnglish('overlay_one_source_at_the_playhead')},
    {name:'Vlog opener',description:helperEnglish('fast_threeshot_opener_with_a_headline')},
    {name:'Split screen',description:helperEnglish('place_two_sources_side_by_side')},
    {name:'Social quote',description:helperEnglish('a_bold_quote_card_for_vertical_posts')},
    {name:'Product promo',description:helperEnglish('a_product_shot_with_a_lower_headline')},
    {name:'End card',description:helperEnglish('append_a_short_closing_message')},
]);
export const EDIT_TEMPLATES = Object.freeze(EDIT_TEMPLATE_CATALOG.map(template=>template.name));
export function insertEditTemplate(tl, name, mediaIds, headline, frame) {
    if (!EDIT_TEMPLATES.includes(name)) return { error: 'Choose an edit template.' };
    const selected = mediaIds.map(id => tl.media[id]).filter(m => m && m.kind !== 'audio').slice(0, 5);
    if (!['Title intro','Social quote','End card'].includes(name) && !selected.length) return { error: 'Choose video or images in the media bin first.' };
    if(name==='Split screen'&&selected.length<2)return {error:'Choose two video or image sources for split screen.'};
    const at = name === 'Picture in picture' ? Math.min(17999, Math.max(0, Math.round(frame))) : sequenceEnd(tl);
    let next = tl;
    if (name === 'Picture in picture') { next = addSequenceTrack(next, 'video'); if (next.error) return next; next = addSequenceClip(next, 'video', selected[0].id, { start: at, len: Math.min(90, selected[0].frames, 18000 - at), trackId: next.tracks.at(-1).id, transform: { x: 0.75, y: 0.3, scale: 0.35, rotation: 0, opacity: 1, flipX: false, flipY: false }, mask: 'rounded' }); }
    else if (name === 'Slideshow') for (const media of selected) { next = addSequenceClip(next, 'video', media.id, { start: sequenceEnd(next), len: Math.min(90, media.frames), animation: { in: 'zoom', out: 'fade', duration: 15 } }); if (next.error) return next; }
    else if(name==='Vlog opener')for(const [index,media] of selected.slice(0,3).entries()){next=addSequenceClip(next,'video',media.id,{start:sequenceEnd(next),len:Math.min(60,media.frames),animation:{in:index?'slide-left':'zoom',out:'fade',duration:12}});if(next.error)return next;}
    else if(name==='Split screen'){
        for(const [index,media] of selected.slice(0,2).entries()){next=addSequenceTrack(next,'video');if(next.error)return next;next=addSequenceClip(next,'video',media.id,{start:at,len:Math.min(120,media.frames),trackId:next.tracks.at(-1).id,transform:{x:index ? .75 : .25,y:.5,scale:.5,rotation:0,opacity:1,flipX:false,flipY:false},crop:{x:index ? .5 : 0,y:0,width:.5,height:1},fit:'cover'});if(next.error)return next;}
    } else if(name==='Product promo')next=addSequenceClip(next,'video',selected[0].id,{start:sequenceEnd(next),len:Math.min(120,selected[0].frames),animation:{in:'zoom',out:'fade',duration:15}});
    if (next.error) return next;
    const start=['Slideshow','Vlog opener','Product promo'].includes(name)?at:name==='End card'?sequenceEnd(next):at;
    return addSequenceText(next, { text: headline.trim() || (name==='End card'?'Thanks for watching':'Your story'), start, len:Math.min(name==='Vlog opener'?120:90,18000-start), y:['Slideshow','Product promo'].includes(name) ? 0.85 : 0.5, size:name==='Social quote'?10:8, ...(name==='Social quote'?{style:{...TEXT_DEFAULTS,color:'#101827',background:'#ffe66d',backgroundOpacity:1,strokeWidth:0}}:{}), animation: { in: name==='Vlog opener'?'slide-left':'fade', out: 'fade', duration: 15 } });
}
export function insertGraphic(tl, shape, color, frame) {
    let next = addSequenceTrack(tl, 'video'); if (next.error) return next;
    const trackId = next.tracks.at(-1).id, id = `g-${next.seq}`;
    next = addSequenceMedia(next, { id, kind: 'graphic', frames: 18000, name: `${shape} element`, hasAudio: false, width: 512, height: 512, graphic: { shape, color } });
    return next.error ? next : addSequenceClip(next, 'video', id, { start: Math.min(frame, 17910), len: 90, trackId, transform: { x: 0.5, y: 0.5, scale: 0.3, rotation: 0, opacity: 1, flipX: false, flipY: false } });
}
