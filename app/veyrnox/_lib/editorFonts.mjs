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
    // One weight for both: without it the browser thickens a bold title, and the phone does not.
    Bangers: font('sans-serif', [face('Bangers.ttf', '400 700')]),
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

const PREVIEW_WAIT_MS = 3000, RETRY_AFTER_MS = 10_000;
const cancelled = () => Object.assign(new Error('Export cancelled.'), { name: 'AbortError' });
/** Loads shipped fonts into the page, once each. */
export function createFontLoader({ FontFaceCtor = globalThis.FontFace, fontSet = globalThis.document?.fonts, waitMs = PREVIEW_WAIT_MS, retryMs = RETRY_AFTER_MS, now = Date.now } = {}) {
    // By file: the load under way or done, the files in the page, those a preview has waited for, when one failed, and who to tell when it arrives.
    const loading = new Map(), ready = new Set(), waited = new Set(), failedAt = new Map(), late = new Map();
    const fetchFace = async item => {
        if (!FontFaceCtor || !fontSet) throw new Error('This browser cannot load the fonts in this video.');
        const loaded = new FontFaceCtor(item.family, `url(/fonts/editor/${item.file})`, { weight: item.weight, style: item.style });
        await loaded.load();
        fontSet.add(loaded);
    };
    const load = item => {
        const { file } = item;
        if (!loading.has(file)) {
            const task = fetchFace(item);
            loading.set(file, task);
            task.then(() => {
                const redraws = late.get(file) ?? [];
                ready.add(file); late.delete(file);
                for (const redraw of redraws) redraw();
            }, () => { loading.delete(file); late.delete(file); failedAt.set(file, now()); });
        }
        return loading.get(file);
    };
    const wanted = ({ file }) => !ready.has(file) && (loading.has(file) || !failedAt.has(file) || now() - failedAt.get(file) >= retryMs);
    return {
        /** An export must not fall back to another font, so this rejects when a file cannot be read. */
        async forExport(timeline, signal) {
            if (signal?.aborted) throw cancelled();
            let stop;
            const aborted = new Promise((_, reject) => { stop = () => reject(cancelled()); signal?.addEventListener('abort', stop, { once: true }); });
            try {
                const results = await Promise.race([Promise.allSettled(timelineFontFaces(timeline).map(load)), aborted]);
                if (results.some(result => result.status === 'rejected')) throw new Error('A font in this video could not be loaded. Check your connection and try again.');
            } finally { signal?.removeEventListener('abort', stop); }
        },
        /** The preview waits a moment the first time it meets a font, then goes on with a standard one. `redraw` is called when the font arrives after that. */
        async forPreview(timeline, redraw = () => {}) {
            const missing = timelineFontFaces(timeline).filter(wanted);
            if (!missing.length) return;
            const tasks = missing.map(load), fresh = tasks.filter((_, index) => !waited.has(missing[index].file));
            for (const { file } of missing) waited.add(file);
            if (fresh.length) {
                let timer;
                await Promise.race([Promise.allSettled(fresh), new Promise(resolve => { timer = setTimeout(resolve, waitMs); })]);
                clearTimeout(timer);
            }
            for (const { file } of missing) if (!ready.has(file) && loading.has(file)) late.set(file, new Set([...(late.get(file) ?? []), redraw]));
        },
    };
}
export const editorFontLoader = createFontLoader();
