// "Create a Song": type an idea, press Create, and the song builds itself: cover, waveform, then the words as it plays.
// The film is silent and the song is made up for it. The words are our own.
import { applyLook } from './edit-video.mjs';
import { box, COLOUR, cover, during, easeOut, FONT, FRAME, frameAt, goButton, icon, looped, mix, overshoot, panel, typedField } from './kit.mjs';

const T = { type: 0.15, typed: 1.15, press: 1.3, build: 1.4, built: 2.2, play: 2.3, loop: 7.7 };
const IDEA = 'A sunny indie pop song about a summer road trip';
const NAME = 'Summer Road';
const WORDS = ['Windows down, chase the light', 'Salt and summer on the air', 'Every mile is taking us home', 'Turn it up, we’re nearly there'];
const LINE = 1.35; // seconds each line of words is sung for
const BAR = 13;

const loudness = bar => 0.2 + 0.5 * Math.abs(Math.sin(bar * 0.21)) * (0.55 + 0.45 * Math.abs(Math.sin(bar * 1.9))) + 0.3 * Math.abs(Math.sin(bar * 0.83) * Math.cos(bar * 0.31));

function drawWave(g, x, y, width, height, t) {
    const bars = Math.floor(width / BAR), built = during(t, T.build, T.built), played = during(t, T.play, 8.6);
    const paint = g.createLinearGradient(x, 0, x + width, 0);
    paint.addColorStop(0, COLOUR.sky); paint.addColorStop(0.55, COLOUR.iris); paint.addColorStop(1, COLOUR.rose);
    for (let bar = 0; bar < bars; bar++) {
        const rise = easeOut(during(built, (bar / bars) * 0.75, (bar / bars) * 0.75 + 0.25)), done = bar / bars <= played && t >= T.play;
        const near = t >= T.play ? Math.max(0, 1 - Math.abs(bar / bars - played) * 14) : 0, beat = 1 + near * 0.35 * Math.sin(t * 15 + bar);
        const tall = Math.min(height, Math.max(6, height * loudness(bar) * rise * beat));
        g.fillStyle = done || t < T.play ? paint : '#47474e';
        box(g, x + bar * BAR, y + (height - tall) / 2, BAR - 5, tall, 4); g.fill();
    }
    if (t >= T.play) { g.fillStyle = '#fff'; box(g, x + width * played - 2, y - 8, 4, height + 16, 2); g.fill(); }
}

function drawPlayer(g, media, t) {
    const side = Math.round(FRAME.panelTop * 0.62), x = 60, y = (FRAME.panelTop - side) / 2 + (0), k = during(t, T.build, T.build + 0.45);
    if (!k) return;
    const size = side * mix(0.8, 1, overshoot(k)), at = (side - size) / 2;
    g.save(); g.globalAlpha = Math.min(1, k * 2);
    box(g, x + at, y + at, size, size, 26); g.clip(); cover(g, frameAt(media.cover.looked, 0), x + at, y + at, size, size, [0.62, 0.5]); g.restore();
    const left = x + side + 44, width = FRAME.width - left - 56;
    g.save(); g.globalAlpha = Math.min(1, k * 2); g.fillStyle = COLOUR.ink; g.textBaseline = 'middle'; g.font = `800 ${54}px ${FONT}`; g.fillText(NAME, left, y + 34); g.restore();
    drawWave(g, left, y + 84, width, side - 92, t);
}

/** The line being sung, lit word by word, with the next one waiting under it. */
function drawWords(g, t, k) {
    const sung = Math.max(0, t - T.play), index = Math.min(WORDS.length - 1, Math.floor(sung / LINE)), into = sung - index * LINE, slide = easeOut(during(into, 0, 0.25));
    g.save(); g.globalAlpha = k; g.textBaseline = 'middle';
    const size = 46, y = FRAME.panelTop + 80 + (index ? (1 - slide) * 70 : 0);
    g.font = `800 ${size}px ${FONT}`;
    const words = WORDS[index].split(' ');
    words.reduce((x, word, place) => {
        g.fillStyle = into >= (place / words.length) * (LINE - 0.25) ? COLOUR.ink : '#5c5c64'; g.fillText(word, x, y);
        return x + g.measureText(`${word} `).width;
    }, 60);
    if (WORDS[index + 1]) { g.globalAlpha = k * (index ? slide : 1); g.fillStyle = '#85858e'; g.font = `700 ${size * 0.72}px ${FONT}`; g.fillText(WORDS[index + 1], 60, FRAME.panelTop + 158); }
    g.restore();
}

function moment(g, media, icons, t) {
    g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, FRAME.width, FRAME.height);
    const waiting = 1 - during(t, T.build, T.build + 0.2), words = during(t, T.built - 0.2, T.play);
    if (waiting > 0) {
        g.save(); g.globalAlpha = waiting; box(g, 30, 30, FRAME.width - 60, FRAME.panelTop - 60, 26); g.setLineDash([14, 12]); g.lineWidth = 3; g.strokeStyle = COLOUR.pillEdge; g.stroke();
        g.globalAlpha = waiting * 0.55; icon(g, icons.song, FRAME.width / 2, FRAME.panelTop / 2, 92); g.restore();
    }
    drawPlayer(g, media, t);
    panel(g, FRAME.panelTop);
    if (words < 1) {
        g.save(); g.globalAlpha = 1 - words;
        typedField(g, IDEA, during(t, T.type, T.typed), 30, FRAME.panelTop);
        goButton(g, icons.create, t, T.press, FRAME.panelTop);
        g.restore();
    }
    if (words > 0) drawWords(g, t, words);
}

export const createSong = {
    shots: { cover: { file: 'public/motion-previews/drive.mp4', from: 1.3, seconds: 0.1 } }, look: applyLook, posterAt: 4.3,
    icons: { create: ['sparkle-fill', COLOUR.accentInk], song: ['music-notes', COLOUR.quiet] },
    draw: (g, media, icons, t) => looped(g, t, T.loop, (on, at) => moment(on, media, icons, at)),
};
