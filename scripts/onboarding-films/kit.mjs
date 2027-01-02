// What every onboarding film shares: its shape, the app's dark colours, easing, and the drawing helpers.
// Each film is a function of the time `t`, so its frames can be made in any order.
export const FPS = 24;
export const DURATION = 8;

// A picture on top and a panel of controls under it. The phone app puts its play button over the bottom right corner,
// so nothing that matters is drawn from (911, 435) to (1044, 568).
export const FRAME = { width: 1080, height: 604, panelTop: 372, toolsTop: 26, title: 124 };

export const COLOUR = {
    panel: '#101011', line: '#242427', field: '#1b1b1e', ink: '#f2f2f3', quiet: '#a1a1aa', accent: '#3ee6c4', accentInk: '#06231f',
    iris: '#a99cff', sky: '#6cb4ff', rose: '#ff86b8', amber: '#e8b765', pill: 'rgba(26,26,28,.88)', pillEdge: '#36363a',
};
export const FONT = '"Sample Montserrat"';

export const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n));
export const mix = (a, b, k) => a + (b - a) * k;
export const during = (t, from, to) => clamp((t - from) / (to - from));
export const easeOut = k => 1 - (1 - k) ** 3;
export const easeInOut = k => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
export const overshoot = k => Math.max(0, 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2); // rounding can take it just under 0 at the start

export const box = (g, x, y, width, height, radius) => { g.beginPath(); g.roundRect(x, y, width, height, radius); };
export const circle = (g, x, y, radius) => { g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); };

/** Draws `picture` so it fills the box, keeping the part around (fx, fy) when it has to crop. */
export function cover(g, picture, x, y, width, height, [fx, fy] = [0.5, 0.5], zoom = 1) {
    const scale = Math.max(width / picture.width, height / picture.height) * zoom, w = width / scale, h = height / scale;
    g.drawImage(picture, (picture.width - w) * fx, (picture.height - h) * fy, w, h, x, y, width, height);
}

/** The source frame of a shot at `seconds`; a still picture is a shot of one frame. */
export const frameAt = (frames, seconds) => frames[clamp(Math.round(seconds * FPS), 0, frames.length - 1)];

export function icon(g, picture, x, y, size) { g.drawImage(picture, x - size / 2, y - size / 2, size, size); }

/** A ring that spreads from a button as it is pressed at `at`. Returns how far the press has gone, 0 before and after. */
export function pressRing(g, t, at, x, y, radius) {
    const k = t >= at ? 1 - during(t, at, at + 0.4) : 0;
    if (k <= 0) return 0;
    g.save(); g.globalAlpha *= k; g.strokeStyle = COLOUR.accent; g.lineWidth = 4; circle(g, x, y, radius + (1 - k) * 30); g.stroke(); g.restore();
    return k;
}

/** The round accent button that starts something. It sits on the edge between the picture and the panel, whose top is at `top`. */
export function goButton(g, picture, t, at, top) {
    const x = FRAME.width - 92, y = top - 10, radius = 52, press = pressRing(g, t, at, x, y, radius), size = radius - Math.sin(press * Math.PI) * 7;
    g.fillStyle = COLOUR.panel; circle(g, x, y, size + 9); g.fill();
    g.fillStyle = COLOUR.accent; circle(g, x, y, size); g.fill();
    icon(g, picture, x, y, radius * 1.05);
}

/** Breaks words into lines no wider than `width`, in the font already set on `g`. */
export function lines(g, text, width) {
    return text.split(' ').reduce((rows, word) => {
        const last = rows[rows.length - 1], longer = last ? `${last} ${word}` : word;
        return last !== undefined && g.measureText(longer).width <= width ? [...rows.slice(0, -1), longer] : [...rows, word];
    }, []);
}

/** A text field with `text` typed up to `k`, and a cursor while it is being typed. Lines never move as the words arrive. */
export function typedField(g, text, k, x, top) {
    const y = top + 48, width = FRAME.width - 30 - x, height = 156, size = 37;
    box(g, x, y, width, height, 28); g.fillStyle = COLOUR.field; g.fill(); g.lineWidth = 2; g.strokeStyle = COLOUR.pillEdge; g.stroke();
    g.save(); g.font = `600 ${size}px ${FONT}`; g.textBaseline = 'middle'; g.fillStyle = COLOUR.ink;
    const rows = lines(g, text, width - 190), step = size * 1.34, first = y + height / 2 - ((rows.length - 1) * step) / 2;
    let left = Math.round(text.length * k), cursor = [x + 32, first];
    rows.forEach((row, index) => {
        const shown = row.slice(0, Math.max(0, left)), rowY = first + index * step;
        g.fillText(shown, x + 32, rowY);
        if (left > 0) cursor = [x + 32 + g.measureText(shown).width, rowY];
        left -= row.length + 1;
    });
    if (k < 1) { g.fillStyle = COLOUR.accent; g.fillRect(cursor[0] + 3, cursor[1] - size * 0.6, 4, size * 1.2); }
    g.restore();
}

export function panel(g, top) {
    g.fillStyle = COLOUR.panel; g.fillRect(0, top, FRAME.width, FRAME.height - top);
    g.fillStyle = COLOUR.line; g.fillRect(0, top, FRAME.width, 2);
}

/** Runs `moment` at `t`, and melts its last moments into its first frame so the film loops. */
export function looped(g, t, loop, moment) {
    moment(g, t);
    const melt = during(t, loop, DURATION);
    if (!melt) return;
    const first = new OffscreenCanvas(FRAME.width, FRAME.height);
    moment(first.getContext('2d'), 0);
    g.save(); g.globalAlpha = melt; g.drawImage(first, 0, 0); g.restore();
}
