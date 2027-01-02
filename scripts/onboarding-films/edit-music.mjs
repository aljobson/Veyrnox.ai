// "Edit music": a beat in the Music Editor. The voice moves to the front, the keys are copied, and the synth is muted.
import { box, circle, clamp, COLOUR, during, easeInOut, easeOut, FRAME, icon, looped, mix, overshoot } from './kit.mjs';

const T = { move: 0.7, moved: 1.4, copy: 1.9, copied: 2.5, mute: 3.1, loop: 7.7 };
const BARS = 8;
const HEAD = 118; // the column of track buttons
// Each track's blocks as [first bar, bars]; `at` can change them with the time.
const TRACKS = [
    { icon: 'drum', colour: COLOUR.iris, kind: 'hits', at: () => [{ from: 0, bars: 8 }] },
    { icon: 'guitar', colour: COLOUR.sky, kind: 'notes', at: () => [{ from: 0, bars: 4 }, { from: 4, bars: 4 }] },
    { icon: 'keys', colour: COLOUR.accent, kind: 'notes', at: t => [{ from: 0, bars: 2, held: t >= T.copy - 0.15 && t < T.copy }, ...(t >= T.copy ? [{ from: mix(0, 4, easeInOut(during(t, T.copy, T.copied))), bars: 2, held: t < T.copied + 0.25 }] : [])] },
    { icon: 'synth', colour: COLOUR.amber, kind: 'wave', muteAt: T.mute, at: () => [{ from: 2, bars: 5 }] },
    { icon: 'voice', colour: COLOUR.rose, kind: 'wave', at: t => [{ from: mix(4, 1, easeInOut(during(t, T.move, T.moved))), bars: 3, held: t >= T.move - 0.2 && t < T.moved + 0.25 }] },
];
const USES = [['move', T.move - 0.2, T.moved + 0.25], ['copy', T.copy - 0.15, T.copied + 0.25], ['mute', T.mute - 0.1, T.mute + 0.7]];

const alpha = (hex, a) => `rgba(${[1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)).join(',')},${a})`;

function drawPattern(g, kind, x, y, width, height, barWidth, seed) {
    if (kind === 'wave') {
        for (let at = 8; at < width - 8; at += 9) {
            const tall = height * (0.12 + 0.62 * Math.abs(Math.sin(at * 0.031 + seed) * Math.sin(at * 0.19 + seed)));
            box(g, x + at, y + (height - tall) / 2, 5, tall, 2); g.fill();
        }
        return;
    }
    const step = barWidth / 8;
    for (let index = 0; index * step < width - 8; index++) {
        const note = kind === 'hits' ? (index % 4 === 0 ? 0.72 : index % 2 === 0 ? 0.18 : index % 8 === 3 ? 0.45 : null) : (index * 5 + seed) % 8 < 5 ? ((index * 3 + seed) % 7) / 8 : null;
        if (note !== null) { box(g, x + 7 + index * step, y + 8 + note * (height - 26), kind === 'hits' ? 9 : step * 0.78, 10, 4); g.fill(); }
    }
}

function drawTools(g, icons, t) {
    const size = 64, x = FRAME.width - size - 26, y = FRAME.toolsTop;
    box(g, x - 7, y - 7, size + 14, size * USES.length + 14, 39); g.fillStyle = COLOUR.pill; g.fill(); g.lineWidth = 2; g.strokeStyle = COLOUR.pillEdge; g.stroke();
    USES.forEach(([name, from, to], index) => {
        const cx = x + size / 2, cy = y + size * (index + 0.5), on = t >= from && t < to;
        if (on) { g.fillStyle = COLOUR.accent; circle(g, cx, cy, 29 * overshoot(during(t, from, from + 0.3))); g.fill(); }
        icon(g, on ? icons[`${name}On`] : icons[name], cx, cy, 38);
    });
}

function moment(g, icons, t) {
    g.fillStyle = COLOUR.panel; g.fillRect(0, 0, FRAME.width, FRAME.height);
    const top = 26, lane = 110, left = HEAD + 20, barWidth = (FRAME.width - left - 16) / BARS;
    const head = left + ((t / T.loop) * BARS) * barWidth, beat = (t * 2.08) % 1;
    for (let bar = 0; bar <= BARS; bar++) { g.fillStyle = bar % 4 ? '#1a1a1d' : '#2c2c31'; g.fillRect(left + bar * barWidth - 1, top, 2, lane * TRACKS.length); }
    TRACKS.forEach((track, index) => {
        const y = top + index * lane, mute = track.muteAt ? easeOut(during(t, track.muteAt, track.muteAt + 0.35)) : 0, height = lane - 14;
        const blocks = track.at(t), sounding = !mute && blocks.some(({ from, bars }) => head >= left + from * barWidth && head < left + (from + bars) * barWidth);
        g.save(); g.globalAlpha = 1 - mute * 0.55;
        box(g, 20, y, HEAD - 20, height, 20); g.fillStyle = alpha(track.colour, 0.2); g.fill();
        icon(g, mute > 0.5 ? icons.muted : icons[track.icon], 20 + 38, y + height / 2, 46);
        const level = sounding ? clamp(0.35 + 0.6 * (1 - beat) * (0.6 + 0.4 * Math.sin(index * 2 + t * 3))) : 0.06;
        g.fillStyle = '#2c2c31'; box(g, HEAD - 22, y + 14, 9, height - 28, 4); g.fill();
        g.fillStyle = track.colour; box(g, HEAD - 22, y + 14 + (height - 28) * (1 - level), 9, (height - 28) * level, 4); g.fill();
        g.restore();
        for (const { from, bars, held } of blocks) {
            const x = left + from * barWidth + 3, width = bars * barWidth - 6, lift = held ? 5 : 0;
            g.save(); g.globalAlpha = 1 - mute * 0.72;
            if (held) { g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 24; g.shadowOffsetY = 8; }
            box(g, x, y - lift, width, height, 16); g.fillStyle = COLOUR.panel; g.fill(); g.shadowColor = 'transparent';
            g.fillStyle = alpha(track.colour, held ? 0.42 : 0.26); g.fill(); g.lineWidth = held ? 6 : 3; g.strokeStyle = held ? '#fff' : alpha(track.colour, 0.75); g.stroke();
            g.clip(); g.fillStyle = track.colour; drawPattern(g, track.kind, x, y - lift, width, height, barWidth, index * 3 + 1);
            g.restore();
        }
    });
    g.fillStyle = '#fff'; box(g, head - 2, top - 8, 4, lane * TRACKS.length + 4, 2); g.fill(); circle(g, head, top - 8, 9); g.fill();
    drawTools(g, icons, t);
}

const pair = (key, name) => [[key, [name, COLOUR.ink]], [`${key}On`, [name, COLOUR.accentInk]]];
export const editMusic = {
    shots: {}, posterAt: 2.3,
    icons: Object.fromEntries([...pair('move', 'arrows-horizontal'), ...pair('copy', 'copy'), ...pair('mute', 'speaker-slash'), ['muted', ['speaker-slash', COLOUR.ink]],
        ['drum', ['drum', COLOUR.iris]], ['guitar', ['guitar', COLOUR.sky]], ['keys', ['piano-keys', COLOUR.accent]], ['synth', ['keyboard', COLOUR.amber]], ['voice', ['microphone', COLOUR.rose]]]),
    draw: (g, media, icons, t) => looped(g, t, T.loop, (on, at) => moment(on, icons, at)),
};
