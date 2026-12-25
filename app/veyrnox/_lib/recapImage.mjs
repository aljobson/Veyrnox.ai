// The picture a person shares: one card drawn on its own 1080x1920 canvas, apart from the screen, so no button is ever in it.
import { PHOSPHOR } from '../_components/phosphorIcons.mjs';

export const IMAGE_WIDTH = 1080, IMAGE_HEIGHT = 1920;
// Instagram Stories puts its own controls over the top 250 and bottom 350 pixels.
export const SAFE_TOP = 250, SAFE_BOTTOM = IMAGE_HEIGHT - 350;
// Tried in order until the words fit the height between the icon and the app's name.
const SCALES = [1, 0.9, 0.8, 0.7, 0.6, 0.5];
const MARGIN = 96, TEXT_WIDTH = IMAGE_WIDTH - 2 * MARGIN, ICON_GRID = 256, ICON_SIZE = 190;
export const APP_NAME = 'Veyrnox.ai';

/** Breaks where the language allows it, so Japanese and Chinese wrap without spaces. A single word is never split. */
export function wrapLines(text, width, measure, locale) {
    const pieces = [...new Intl.Segmenter(locale, { granularity: 'word' }).segment(text)].reduce((all, part) => (
        // Punctuation stays with the word before it, and a hyphenated word stays whole.
        (part.isWordLike && !/\S-$/.test(all.at(-1) ?? '')) || /\s/.test(part.segment) || !all.length ? [...all, part.segment] : [...all.slice(0, -1), all.at(-1) + part.segment]), []);
    return pieces.reduce((lines, piece) => {
        const longer = lines.at(-1) + piece;
        return measure(longer.trimEnd()) <= width ? [...lines.slice(0, -1), longer] : [...lines, piece.trimStart()];
    }, ['']).map(line => line.trim()).filter(Boolean);
}

/** The same number of lines, as even as they can be, so no word is left alone on the last one. */
function balanced(text, lines, width, measure, locale) {
    const narrower = Array.from({ length: 12 }, (_, i) => width * (0.45 + i * 0.05)).find(tried => {
        const next = wrapLines(text, tried, measure, locale);
        return next.length === lines.length && next.every(line => measure(line) <= width);
    });
    return narrower ? wrapLines(text, narrower, measure, locale) : lines;
}

/** The largest size, from `sizes`, at which the text fits the width in `maxLines`; the smallest one otherwise. */
export function fitText(text, { sizes, maxLines, width = TEXT_WIDTH, measureAt, locale }) {
    for (const size of sizes) {
        const measure = value => measureAt(size, value), lines = wrapLines(text, width, measure, locale);
        if (lines.length <= maxLines && lines.every(line => measure(line) <= width)) return { size, lines: balanced(text, lines, width, measure, locale) };
    }
    return { size: sizes.at(-1), lines: wrapLines(text, width, value => measureAt(sizes.at(-1), value), locale) };
}

/** Where every line of text goes. Pure, so a test can hold it inside the safe area. */
export function imageLayout(card, { measureAt, locale }) {
    const block = (text, weight, sizes, maxLines, colour) => {
        const { size, lines } = fitText(text, { sizes, maxLines, locale, measureAt: (px, value) => measureAt(weight, px, value) });
        return lines.map(line => ({ text: line, size, weight, colour, step: Math.round(size * 1.18) }));
    };
    const wordsAt = scale => [
        ...(card.figure ? block(card.figure, 900, [360, 300, 240, 180, 130].map(px => px * scale), 1, 'hue') : []),
        ...block(card.headline, 900, [128, 112, 96, 84, 72, 60].map(px => Math.max(56, px * scale)), 3, 'fg'),
        ...block(card.line, 500, [54, 48, 42, 38], 3, 'body').map((line, i) => (i ? line : { ...line, step: line.step + 28 })),
    ];
    const heightOf = lines => lines.reduce((sum, line) => sum + line.step, 0);
    const top = SAFE_TOP + 90 + ICON_SIZE + 60, bottom = SAFE_BOTTOM - 130;
    const tries = SCALES.map(wordsAt), words = tries.find(lines => heightOf(lines) <= bottom - top) ?? tries.at(-1);
    let y = top + Math.max(0, (bottom - top - heightOf(words)) / 2);
    const placed = words.map(line => { y += line.step; return { ...line, y: Math.round(y - line.size * 0.22) }; });
    return [
        { text: card.period, size: 46, weight: 700, colour: 'body', y: SAFE_TOP + 52 },
        ...placed,
        { text: APP_NAME, size: 60, weight: 900, colour: 'fg', y: SAFE_BOTTOM - 24 },
    ];
}

/** `scope` is an element inside the dark theme: its font and colour tokens are the ones used. */
export async function drawRecapImage(card, { scope, locale }) {
    const style = getComputedStyle(scope), token = name => `rgb(${style.getPropertyValue(`--vx-${name}`).trim()})`;
    const family = style.fontFamily, rtl = style.direction === 'rtl';
    const colours = { hue: token(card.hue), fg: token('fg'), body: token('fg-body') };
    // Fonts arrive in pieces by alphabet, so every word drawn is named, not only the headline.
    const words = [card.figure ?? '', card.headline, card.line, card.period, APP_NAME].join(' ');
    // Settled, not all: the list ends in a stand-in for Arial, and one missing font (Android, Linux) rejects the whole request.
    await Promise.allSettled([500, 700, 900].map(weight => document.fonts.load(`${weight} 60px ${family}`, words)));
    const canvas = Object.assign(document.createElement('canvas'), { width: IMAGE_WIDTH, height: IMAGE_HEIGHT });
    const c = canvas.getContext('2d');
    const measureAt = (weight, px, value) => { c.font = `${weight} ${px}px ${family}`; return c.measureText(value).width; };
    c.fillStyle = token('base');
    c.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
    for (const [x, y, radius, strength] of [[rtl ? 0 : IMAGE_WIDTH, 0, 1250, 0.55], [rtl ? IMAGE_WIDTH : 0, IMAGE_HEIGHT, 900, 0.28]]) {
        const glow = c.createRadialGradient(x, y, 0, x, y, radius);
        glow.addColorStop(0, colours.hue); glow.addColorStop(1, 'transparent');
        c.globalAlpha = strength; c.fillStyle = glow; c.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
    }
    c.globalAlpha = 1;
    c.save();
    c.translate(rtl ? IMAGE_WIDTH - MARGIN - ICON_SIZE : MARGIN, SAFE_TOP + 90); c.scale(ICON_SIZE / ICON_GRID, ICON_SIZE / ICON_GRID);
    c.fillStyle = colours.hue; c.fill(new Path2D(PHOSPHOR[card.icon]));
    c.restore();
    c.direction = rtl ? 'rtl' : 'ltr'; c.textAlign = 'start'; c.textBaseline = 'alphabetic';
    for (const line of imageLayout(card, { measureAt, locale })) {
        c.font = `${line.weight} ${line.size}px ${family}`; c.fillStyle = colours[line.colour];
        c.fillText(line.text, rtl ? IMAGE_WIDTH - MARGIN : MARGIN, line.y);
    }
    return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('recap image failed'))), 'image/png'));
}

/** The phone's share sheet where it takes pictures, a download where it does not. Says which one happened. */
export async function shareRecapImage(blob, title) {
    const file = new File([blob], 'veyrnox-recap.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title }); return 'shared'; } catch (error) {
            if (error?.name === 'AbortError') return 'cancelled';
            // Refused for another reason, for example too long since the tap: the download below still gives them the picture.
        }
    }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    return 'saved';
}
