// "Create a video" and "Create an image": type an idea, press Create, and the real result of that prompt appears.
// The words typed are the prompt's own words, cut short for the boat (docs/product/example-media-provenance.md).
import { box, COLOUR, cover, during, easeInOut, easeOut, FRAME, frameAt, goButton, icon, looped, mix, panel, typedField } from './kit.mjs';

const T = { type: 0.15, typed: 1.25, press: 1.4, work: 1.5, shown: 2.35, away: 2.5, gone: 3.1, loop: 7.7 };

/** The result coming into focus: rough blocks first, then sharp. */
function drawResult(g, picture, width, height, k, zoom) {
    if (k >= 1) { cover(g, picture, 0, 0, width, height, [0.5, 0.5], zoom); return; }
    const columns = Math.max(6, Math.round(mix(8, 150, k ** 2.2))), rows = Math.max(4, Math.round(columns * height / width));
    const small = new OffscreenCanvas(columns, rows), s = small.getContext('2d');
    s.imageSmoothingQuality = 'high'; cover(s, picture, 0, 0, columns, rows, [0.5, 0.5], zoom);
    g.save(); g.globalAlpha = Math.min(1, k * 4); g.drawImage(small, 0, 0, width, height); g.restore();
    const sweep = (k * 1.5 % 1) * (width + 500) - 250, light = g.createLinearGradient(sweep - 250, 0, sweep + 250, 0);
    light.addColorStop(0, 'rgba(255,255,255,0)'); light.addColorStop(0.5, `rgba(255,255,255,${0.22 * (1 - k)})`); light.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = light; g.fillRect(0, 0, width, height);
}

function film({ shot, prompt, kind, still }) {
    const moment = (media, icons) => (g, t) => {
        const open = easeInOut(during(t, T.away, T.gone)), stage = mix(FRAME.panelTop, FRAME.height, open);
        g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, FRAME.width, FRAME.height);
        const waiting = 1 - during(t, T.work, T.work + 0.2);
        if (waiting > 0) {
            g.save(); g.globalAlpha = waiting;
            box(g, 30, 30, FRAME.width - 60, FRAME.panelTop - 60, 26); g.setLineDash([14, 12]); g.lineWidth = 3; g.strokeStyle = COLOUR.pillEdge; g.stroke();
            g.globalAlpha = waiting * 0.55; icon(g, icons[kind], FRAME.width / 2, FRAME.panelTop / 2, 92); g.restore();
        }
        const k = during(t, T.work, T.shown);
        // A picture drifts closer, so it is not mistaken for a stalled video; a video plays.
        if (k > 0) drawResult(g, frameAt(media[shot].plain, still ? 0 : Math.max(0, t - T.shown)), FRAME.width, stage + (open < 1 ? 2 : 0), k, still ? 1 + 0.07 * during(t, T.shown, 8) : 1);
        if (open < 1) {
            panel(g, stage);
            typedField(g, prompt, during(t, T.type, T.typed), 30, stage);
            goButton(g, icons.create, t, T.press, stage);
            if (k > 0) { g.fillStyle = COLOUR.accent; g.fillRect(0, stage, FRAME.width * easeOut(k), 6); }
        }
    };
    return { draw: (g, media, icons, t) => looped(g, t, T.loop, moment(media, icons)) };
}

const ICONS = { create: ['sparkle-fill', COLOUR.accentInk], video: ['video-camera', COLOUR.quiet], image: ['image', COLOUR.quiet] };

export const createVideo = {
    shots: { boat: { file: 'public/showcase/veyrnox-muse-lantern-boat.mp4', from: 0, seconds: 5 } }, icons: ICONS, posterAt: 3.9,
    ...film({ shot: 'boat', kind: 'video', prompt: 'A small red wooden sailing boat with a glowing lantern at its bow' }),
};
export const createImage = {
    shots: { cabin: { still: 'public/examples/first-run-image.webp' } }, icons: ICONS, posterAt: 3.9,
    ...film({ shot: 'cabin', kind: 'image', still: true, prompt: 'A cozy cabin in a snowy forest at dusk, warm light in the windows' }),
};
