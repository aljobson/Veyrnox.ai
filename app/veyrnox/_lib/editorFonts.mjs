// The fonts the Editor ships. The files are in public/fonts/editor and, byte for byte, in the phone app's
// editor-media module, so a title looks the same on the website, on the phone and in the exported video.
const face = (file, weight, style = 'normal') => Object.freeze({ file, weight, style });
const variable = (name, italic = true) => [face(`${name}.ttf`, '300 900'), ...(italic ? [face(`${name}-Italic.ttf`, '300 900', 'italic')] : [])];
const upright = name => [face(`${name}-Regular.ttf`, '400'), face(`${name}-Bold.ttf`, '700')];
const fourFaces = name => [...upright(name), face(`${name}-Italic.ttf`, '400', 'italic'), face(`${name}-BoldItalic.ttf`, '700', 'italic')];
const font = (generic, faces) => Object.freeze({ generic, faces: Object.freeze(faces) });

export const SHIPPED_FONTS = Object.freeze({
    Figtree: font('sans-serif', variable('Figtree')),
    Montserrat: font('sans-serif', variable('Montserrat')),
    Inter: font('sans-serif', fourFaces('Inter')),
    Nunito: font('sans-serif', variable('Nunito')),
    'Alan Sans': font('sans-serif', variable('AlanSans', false)),
    Quicksand: font('sans-serif', upright('Quicksand')),
    Ubuntu: font('sans-serif', fourFaces('Ubuntu')),
    Merriweather: font('serif', fourFaces('Merriweather')),
    'PT Serif': font('serif', fourFaces('PTSerif')),
    Bangers: font('sans-serif', [face('Bangers.ttf', '400')]),
});
const shipped = name => (Object.hasOwn(SHIPPED_FONTS, name) ? SHIPPED_FONTS[name] : null);

/** Whether Italic changes this font. Without real slanted letters the website, the phone and the export all keep it upright. */
export const fontHasItalic = name => name !== 'rounded' && (!shipped(name) || shipped(name).faces.some(item => item.style === 'italic'));

/** The font list a canvas draws with. Only Apple devices have the rounded system font; others use Nunito. */
export function canvasFontFamily(name) {
    const generic = shipped(name)?.generic ?? (name === 'serif' || ['Georgia', 'Times New Roman'].includes(name) ? 'serif'
        : name === 'monospace' || name === 'Courier New' ? 'monospace' : 'sans-serif');
    return name === 'rounded' ? `ui-rounded, "Nunito", ${generic}` : `"${name}", ${generic}`;
}

/** The font files a timeline's text needs, as `{ family, file, weight, style }`. */
export function timelineFontFaces(timeline) {
    const needed = new Map();
    for (const { style } of timeline?.text ?? []) {
        const family = style?.font === 'rounded' ? 'Nunito' : style?.font, faces = shipped(family)?.faces;
        if (!faces) continue;
        const slant = style.italic && fontHasItalic(style.font) ? 'italic' : 'normal', matching = faces.filter(item => item.style === slant);
        const chosen = matching.find(item => item.weight === (style.weight === 'normal' ? '400' : '700')) ?? matching[0];
        needed.set(chosen.file, { family, ...chosen });
    }
    return [...needed.values()];
}

const PREVIEW_WAIT_MS = 3000;
/** Loads shipped fonts into the page, once each. */
export function createFontLoader({ FontFaceCtor = globalThis.FontFace, fontSet = globalThis.document?.fonts, waitMs = PREVIEW_WAIT_MS } = {}) {
    const loading = new Map(), shown = new Set();
    const load = item => {
        if (!loading.has(item.file)) {
            const task = (async () => {
                if (!FontFaceCtor || !fontSet) throw new Error('This browser cannot load the fonts in this video.');
                const loaded = new FontFaceCtor(item.family, `url(/fonts/editor/${item.file})`, { weight: item.weight, style: item.style });
                await loaded.load();
                fontSet.add(loaded);
            })();
            loading.set(item.file, task);
            // A failed file is asked for again the next time an export needs it.
            task.catch(() => loading.delete(item.file));
        }
        return loading.get(item.file);
    };
    return {
        /** An export must not fall back to another font, so this rejects when a file cannot be read. */
        async forExport(timeline) {
            const results = await Promise.allSettled(timelineFontFaces(timeline).map(load));
            if (results.some(result => result.status === 'rejected')) throw new Error('A font in this video could not be loaded. Check your connection and try again.');
        },
        /** The preview waits a moment the first time it meets a font, then goes on with a standard one. */
        async forPreview(timeline) {
            const fresh = timelineFontFaces(timeline).filter(item => !shown.has(item.file));
            if (!fresh.length) return;
            for (const item of fresh) shown.add(item.file);
            let timer;
            await Promise.race([Promise.allSettled(fresh.map(load)), new Promise(resolve => { timer = setTimeout(resolve, waitMs); })]);
            clearTimeout(timer);
        },
    };
}
export const editorFontLoader = createFontLoader();
