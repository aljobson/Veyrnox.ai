// "Publish something": pick the networks, write one caption, press publish, and the video lands on each one in its own shape.
// Instagram, YouTube and Facebook are shown because a video posts to them directly. TikTok takes a draft to finish there.
import { applyLook, TITLE } from './edit-video.mjs';
import { box, circle, clamp, COLOUR, cover, during, easeInOut, easeOut, FONT, FRAME, frameAt, goButton, icon, looped, mix, overshoot, panel, pressRing, typedField } from './kit.mjs';

const T = { type: 1.05, typed: 1.75, press: 1.95, split: 2.1, landed: 2.85, loop: 7.7 };
const CAPTION = 'Road trip, day one';
// The shape each network shows a video in, and the part of the picture to keep.
const POSTS = [
    { id: 'instagram', name: 'Instagram', picked: 0.3, done: 3, width: 236, height: 420, focus: [0.62, 0.5] },
    { id: 'facebook', name: 'Facebook', picked: 0.55, done: 3.2, width: 280, height: 280, focus: [0.6, 0.5] },
    { id: 'youtube', name: 'YouTube', picked: 0.8, done: 3.4, width: 404, height: 228, focus: [0.5, 0.52] },
];
const GAP = 32, HEAD = 70, FOOT = 54;

function drawVideo(g, media, t, x, y, width, height, focus, size) {
    cover(g, frameAt(media.car.looked, t), x, y, width, height, focus);
    g.save(); g.font = `900 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = size * 0.18; g.shadowOffsetY = 3;
    g.fillText(TITLE, x + width / 2, y + height / 2); g.restore();
}

function drawTick(g, icons, t, at, x, y, radius) {
    const k = during(t, at, at + 0.3);
    if (!k) return;
    const size = radius * clamp(overshoot(k), 0, 1.3);
    g.fillStyle = '#0a0a0b'; circle(g, x, y, size + 5); g.fill();
    g.fillStyle = COLOUR.accent; circle(g, x, y, size); g.fill();
    icon(g, icons.check, x, y, size * 1.25);
}

function drawPicker(g, icons, t, top) {
    panel(g, top);
    POSTS.forEach(({ id, picked }, index) => {
        const x = 78 + index * 106, y = top + 116, on = t >= picked, press = pressRing(g, t, picked, x, y, 44);
        g.fillStyle = COLOUR.field; circle(g, x, y, 44 - Math.sin(press * Math.PI) * 5); g.fill();
        g.lineWidth = on ? 5 : 2; g.strokeStyle = on ? COLOUR.accent : COLOUR.pillEdge; g.stroke();
        g.save(); g.globalAlpha = on ? 1 : 0.6; icon(g, icons[id], x, y, 44); g.restore();
        drawTick(g, icons, t, picked, x + 33, y - 33, 15);
    });
    typedField(g, CAPTION, during(t, T.type, T.typed), 360, top);
    goButton(g, icons.send, t, T.press, top);
}

function drawPost(g, media, icons, t, post, index) {
    const k = easeInOut(during(t, T.split + index * 0.07, T.landed + index * 0.07));
    const scale = Math.min(1, (FRAME.width - 96) / 984), before = POSTS.slice(0, index).reduce((sum, { width }) => sum + width + GAP, 0);
    const total = POSTS.reduce((sum, { width }) => sum + width + GAP, -GAP), middle = FRAME.height / 2;
    const width = post.width * scale, height = post.height * scale, head = HEAD * scale, foot = FOOT * scale;
    const x = (FRAME.width - total * scale) / 2 + before * scale, y = middle - (height + head + foot) / 2 + head;
    const [vx, vy, vw, vh] = [mix(0, x, k), mix(0, y, k), mix(FRAME.width, width, k), mix(FRAME.panelTop, height, k)];
    const shown = during(k, 0.75, 1);
    if (shown > 0) {
        g.save(); g.globalAlpha = shown;
        box(g, x, y - head, width, height + head + foot, 26 * scale); g.fillStyle = COLOUR.field; g.fill(); g.lineWidth = 2; g.strokeStyle = COLOUR.pillEdge; g.stroke();
        icon(g, icons[post.id], x + 36 * scale, y - head / 2, 36 * scale);
        g.fillStyle = COLOUR.ink; g.textBaseline = 'middle'; g.font = `700 ${30 * scale}px ${FONT}`; g.fillText(post.name, x + 64 * scale, y - head / 2 + 1);
        g.fillStyle = COLOUR.quiet; g.font = `600 ${21 * scale}px ${FONT}`; g.fillText(CAPTION, x + 16 * scale, y + height + foot / 2);
        g.restore();
    }
    g.save(); box(g, vx, vy, vw, vh, 1); g.clip();
    drawVideo(g, media, t, vx, vy, vw, vh, [mix(0.5, post.focus[0], k), post.focus[1]], mix(FRAME.title, width * 0.125, k));
    g.restore();
    drawTick(g, icons, t, post.done, x + width - 36 * scale, y + 36 * scale, 27 * scale);
}

function moment(g, media, icons, t) {
    g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, FRAME.width, FRAME.height);
    if (t < T.split) drawVideo(g, media, t, 0, 0, FRAME.width, FRAME.panelTop + 2, [0.5, 0.52], FRAME.title);
    const away = easeOut(during(t, T.split, T.split + 0.45));
    if (t >= T.split) for (const index of [1, 2, 0]) drawPost(g, media, icons, t, POSTS[index], index);
    if (away < 1) drawPicker(g, icons, t, mix(FRAME.panelTop, FRAME.height + 12, away));
}

export const publish = {
    shots: { car: { file: 'public/motion-previews/drive.mp4', from: 0, seconds: 8 } }, look: applyLook, posterAt: 4.1,
    icons: { ...Object.fromEntries(POSTS.map(({ id }) => [id, [`networks/${id}`, COLOUR.ink]])), check: ['check', COLOUR.accentInk], send: ['paper-plane-tilt', COLOUR.accentInk] },
    draw: (g, media, icons, t) => looped(g, t, T.loop, (on, at) => moment(on, media, icons, at)),
};
