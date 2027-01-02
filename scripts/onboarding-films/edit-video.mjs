// The "Edit a video" sample, drawn as a function of the time. Every value comes from `t`, so frames can be made in any order.
// The look is the Editor's own: the same FILTER_LOOKS values and the same pixel code the preview and the export use.
import { FILTER_LOOKS } from '/app/veyrnox/_lib/editorFilters.mjs';
import { adjustColourPixels } from '/app/veyrnox/_lib/editorColour.mjs';
import { box, clamp, COLOUR, cover, during, easeInOut, easeOut, FPS, FRAME, frameAt, looped, mix, overshoot } from './kit.mjs';

// The source each clip plays from, where it starts, and the part of the picture to keep when the frame crops it.
const SHOTS = {
    harbour: { file: 'public/motion-previews/film-traveller-follows-ferry-route-harbour-hilltop.mp4', from: 0.1, seconds: 4.8, focus: { up: [0.5, 0.3], full: [0.6, 0.5] } },
    car: { file: 'public/motion-previews/drive.mp4', from: 1.3, seconds: 3.7, focus: { up: [0.5, 0.52], full: [0.66, 0.5] } },
    bay: { file: 'public/motion-previews/film-traveller-follows-ferry-route-harbour-hilltop.mp4', from: 5.3, seconds: 2.5, focus: { up: [0.5, 0.3], full: [0.36, 0.5] } },
};

const LOOK = FILTER_LOOKS.find(look => look.id === 'faded-print');
export const TITLE = 'ROAD TRIP';
const SECOND = 150; // pixels of timeline for one second
const CUT_AT = 3.2; // where the harbour clip is split, in timeline seconds
const START = 2.3; // where the playhead stands when the film opens
// What happens when, in seconds of film.
const T = { stop: 0.9, split: 1.05, remove: 1.5, play: 1.95, title: 2.3, look: 3.15, looked: 4, away: 4.3, gone: 4.85, loop: 7.7 };
const KIND = {
    video: { edge: '#287f86', fill: 'rgba(36,142,151,.24)' },
    text: { edge: '#a07d36', fill: 'rgba(202,157,65,.34)' },
    sound: { edge: '#9563c9', fill: 'rgba(149,99,201,.26)' },
};
const ROWS = { text: [14, 44], video: [70, 96], sound: [178, 42] };

/** Timeline second under the playhead. */
function playhead(t) {
    if (t < T.stop) return START + t;
    return CUT_AT + Math.max(0, t - T.play);
}

/** The clips as they stand at `t`, in timeline seconds. */
function clipsAt(t) {
    const split = t >= T.split, close = easeOut(during(t, T.remove, T.play));
    const carAt = mix(SHOTS.harbour.seconds, CUT_AT, close), rest = SHOTS.harbour.seconds - CUT_AT;
    return [
        { shot: 'harbour', at: 0, skip: 0, length: split ? CUT_AT : SHOTS.harbour.seconds },
        ...(split && close < 1 ? [{ shot: 'harbour', at: CUT_AT, skip: CUT_AT, length: rest, selected: true, leaving: easeOut(during(t, T.remove, T.remove + 0.25)) }] : []),
        { shot: 'car', at: carAt, skip: 0, length: SHOTS.car.seconds },
        { shot: 'bay', at: carAt + SHOTS.car.seconds, skip: 0, length: SHOTS.bay.seconds },
    ];
}

/** The shot and source frame the picture shows at `t`. */
function pictureAt(t) {
    if (t < T.remove) return { shot: 'harbour', seconds: playhead(t) };
    const into = playhead(t) - CUT_AT;
    return into < SHOTS.car.seconds ? { shot: 'car', seconds: into } : { shot: 'bay', seconds: into - SHOTS.car.seconds };
}

const frameOf = (media, shot, seconds, looked) => frameAt(media[shot][looked ? 'looked' : 'plain'], seconds);

/** The picture with the Editor's filter on it, in the order the Editor applies it: colour first, then contrast and saturation. */
export function applyLook(picture) {
    const { width, height } = picture, pixels = new OffscreenCanvas(width, height), out = new OffscreenCanvas(width, height);
    const from = pixels.getContext('2d', { willReadFrequently: true }), to = out.getContext('2d');
    from.drawImage(picture, 0, 0);
    const data = from.getImageData(0, 0, width, height);
    adjustColourPixels(data.data, LOOK.colour);
    from.putImageData(data, 0, 0);
    const { brightness, contrast, saturate, hue, blur } = LOOK.filter;
    to.filter = `brightness(${brightness}) contrast(${contrast}) saturate(${saturate}) hue-rotate(${hue}deg) blur(${blur}px)`;
    to.drawImage(pixels, 0, 0);
    return out;
}

function drawPicture(g, media, t, open) {
    const { shot, seconds } = pictureAt(t), { up, full } = SHOTS[shot].focus;
    const height = mix(FRAME.panelTop + 8, FRAME.height, open), focus = [mix(up[0], full[0], open), mix(up[1], full[1], open)];
    const wipe = easeInOut(during(t, T.look, T.looked)), edge = FRAME.width * wipe;
    cover(g, frameOf(media, shot, seconds, wipe === 1), 0, 0, FRAME.width, height, focus);
    if (wipe > 0 && wipe < 1) {
        g.save(); g.beginPath(); g.rect(0, 0, edge, height); g.clip();
        cover(g, frameOf(media, shot, seconds, true), 0, 0, FRAME.width, height, focus);
        g.restore();
        g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 14; g.fillRect(edge - 3, 0, 6, height);
        g.shadowBlur = 0;
    }
    drawTitle(g, t, height);
}

function drawTitle(g, t, height) {
    if (t < T.title || pictureAt(t).shot !== 'car') return;
    g.save();
    g.font = `900 ${FRAME.title}px "Sample Montserrat"`; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff';
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 22; g.shadowOffsetY = 4;
    const size = FRAME.title, baseline = height * 0.5 + size * 0.36, letters = [...TITLE];
    let x = (FRAME.width - g.measureText(TITLE).width) / 2;
    letters.forEach((letter, index) => {
        const begin = T.title + 0.12 + index * 0.035, k = during(t, begin, begin + 0.32);
        g.globalAlpha = clamp(k * 2.5);
        g.fillText(letter, x, baseline + (1 - overshoot(k)) * size * 0.55);
        x += g.measureText(letter).width;
    });
    g.restore();
}

function drawStrip(g, media, clip, x, y, width, height, looked) {
    const tile = Math.round(height * 16 / 9);
    for (let left = 0; left < width; left += tile) {
        const picture = frameOf(media, clip.shot, clip.skip + (left + tile / 2) / SECOND, looked);
        g.drawImage(picture, x + left, y, tile, height);
    }
}

function drawVideoClip(g, media, clip, origin, top, t) {
    const [offset, height] = ROWS.video, leaving = clip.leaving || 0;
    const x = origin + clip.at * SECOND + 2, width = clip.length * SECOND - 4, y = top + offset + leaving * 46;
    if (x > FRAME.width || x + width < 0) return;
    g.save();
    g.globalAlpha = 1 - leaving;
    box(g, x, y, width, height, 12); g.save(); g.clip();
    drawStrip(g, media, clip, x, y, width, height, t >= T.looked);
    g.restore();
    g.lineWidth = clip.selected ? 6 : 3; g.strokeStyle = clip.selected ? COLOUR.accent : KIND.video.edge; g.stroke();
    if (clip.selected) for (const [gripX, corners] of [[x - 2, [12, 0, 0, 12]], [x + width - 24, [0, 12, 12, 0]]]) {
        g.fillStyle = COLOUR.accent; box(g, gripX, y - 2, 26, height + 4, corners); g.fill();
        g.fillStyle = COLOUR.accentInk; box(g, gripX + 11, y + height / 2 - 18, 4, 36, 2); g.fill();
    }
    g.restore();
}

function drawBlock(g, kind, x, top, width) {
    const [offset, height] = ROWS[kind], { edge, fill } = KIND[kind];
    box(g, x, top + offset, width, height, 10); g.fillStyle = fill; g.fill(); g.lineWidth = 3; g.strokeStyle = edge; g.stroke();
    return [top + offset, height];
}

function drawTitleClip(g, icons, origin, top, t) {
    const grow = easeOut(during(t, T.title, T.title + 0.4));
    if (!grow) return;
    const x = origin + (CUT_AT + T.title - T.play) * SECOND, width = (SHOTS.car.seconds - (T.title - T.play)) * SECOND * grow;
    g.save();
    const [y, height] = drawBlock(g, 'text', x, top, width);
    g.clip(); g.drawImage(icons.text, x + 12, y + 7, 30, 30);
    g.fillStyle = COLOUR.ink; g.font = '700 23px "Sample Montserrat"'; g.textBaseline = 'middle'; g.fillText(TITLE, x + 52, y + height / 2 + 1);
    g.restore();
}

function drawSound(g, origin, top) {
    const width = (SHOTS.harbour.seconds + SHOTS.car.seconds + SHOTS.bay.seconds) * SECOND;
    const [y, height] = drawBlock(g, 'sound', origin, top, width);
    g.fillStyle = 'rgba(242,242,243,.62)';
    for (let bar = 0; bar * 10 < width - 20; bar++) {
        const beat = Math.abs(Math.sin(bar * 0.39)) ** 3, detail = Math.abs(Math.sin(bar * 1.7) * Math.cos(bar * 0.23));
        const tall = 5 + (height - 14) * (0.55 * beat + 0.45 * detail);
        box(g, origin + 10 + bar * 10, y + (height - tall) / 2, 5, tall, 2); g.fill();
    }
}

function drawPanel(g, media, icons, t, open) {
    const top = mix(FRAME.panelTop, FRAME.height + 12, open), middle = FRAME.width / 2, origin = middle - playhead(t) * SECOND;
    g.fillStyle = COLOUR.panel; g.fillRect(0, top, FRAME.width, FRAME.height - top);
    g.fillStyle = COLOUR.line; g.fillRect(0, top, FRAME.width, 2);
    drawSound(g, origin, top);
    for (const clip of clipsAt(t)) drawVideoClip(g, media, clip, origin, top, t);
    drawTitleClip(g, icons, origin, top, t);
    const flash = t >= T.split ? 1 - during(t, T.split, T.split + 0.3) : 0;
    g.fillStyle = flash > 0 ? '#fff' : COLOUR.accent;
    const half = 2.5 + flash * 4; g.fillRect(middle - half, top + 4, half * 2, 224);
    g.beginPath(); g.arc(middle, top + 6, 9, 0, Math.PI * 2); g.fill();
}

const TOOL = 68;
const USES = [['cut', T.split - 0.15, T.play], ['text', T.title - 0.15, T.look - 0.25], ['look', T.look - 0.15, T.away]];
function drawTools(g, icons, t, open) {
    const x = FRAME.width - TOOL - 30, y = FRAME.toolsTop;
    g.save(); g.globalAlpha = 1 - clamp(open * 2); g.translate(open * 60, 0);
    box(g, x - 7, y - 7, TOOL + 14, TOOL * USES.length + 14, 41); g.fillStyle = COLOUR.pill; g.fill(); g.lineWidth = 2; g.strokeStyle = COLOUR.pillEdge; g.stroke();
    USES.forEach(([name, from, to], index) => {
        const cx = x + TOOL / 2, cy = y + TOOL * (index + 0.5), on = t >= from && t < to, press = on ? 1 - during(t, from, from + 0.35) : 0;
        if (on) { g.fillStyle = COLOUR.accent; g.beginPath(); g.arc(cx, cy, 31 - Math.sin(press * Math.PI) * 5, 0, Math.PI * 2); g.fill(); }
        g.drawImage(on ? icons[name + 'On'] : icons[name], cx - 20, cy - 20, 40, 40);
        if (press > 0) { g.globalAlpha *= press; g.strokeStyle = COLOUR.accent; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, 31 + (1 - press) * 26, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1 - clamp(open * 2); }
    });
    g.restore();
}

function drawMoment(g, media, icons, t) {
    const open = easeInOut(during(t, T.away, T.gone));
    g.fillStyle = '#000'; g.fillRect(0, 0, FRAME.width, FRAME.height);
    drawPicture(g, media, t, open);
    drawPanel(g, media, icons, t, open);
    drawTools(g, icons, t, open);
}

export const editVideo = {
    shots: SHOTS, look: applyLook, posterAt: 3.55, // the cut is made, the title is on and the look is half way across
    icons: Object.fromEntries([['cut', 'scissors'], ['text', 'text-aa'], ['look', 'magic-wand']].flatMap(([key, name]) => [[key, [name, COLOUR.ink]], [key + 'On', [name, COLOUR.accentInk]]])),
    draw: (g, media, icons, t) => looped(g, t, T.loop, (on, at) => drawMoment(on, media, icons, at)),
};
