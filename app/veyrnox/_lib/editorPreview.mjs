import { graphicCanvas } from './editorGraphics.mjs';
import {registerLocalVp9AlphaDecoder} from './editorAlphaVideo.mjs';
// Browser timeline editor (ADR-0080): draws the frame under the playhead on a canvas through editorRender.mjs, as the export does. Transport sound is provided by editorPlayback.mjs.
// One decoder per clip, created on first use. Frames are asked for by time, so scrubbing in any direction works. A newer request
// wins over a decode that is no longer wanted, but during playback a frame that arrives late is still painted: if every newer
// request cancelled it, a decoder slower than the screen refresh would never paint anything.
import { frameLayers, resolvePictures, paintFrame } from './editorRender.mjs';
import { editorFontLoader } from './editorFonts.mjs';
import { previewFrames } from './editorFrameCursor.mjs';

export function createPreviewer(blobs,proxies=new Map(),loadMedia=() => import('mediabunny'),fonts=editorFontLoader) {
    const sinks = new Map(), images = new Map();
    let latest = 0, wanted = null, disposed = false, painting = Promise.resolve(),status={sources:[]};
    async function sinkFor(id, key) {
        if (!sinks.has(key)) {
            const entry = { input: null, ready: null, mediaId: id };
            entry.ready = (async () => {
                const { Input, BlobSource, ALL_FORMATS, CanvasSink } = await loadMedia();
                if (disposed || sinks.get(key) !== entry) return null;
                const input = new Input({ source: new BlobSource(proxies.get(id)||blobs.get(id)), formats: ALL_FORMATS });
                entry.input = input;
                const track = await input.getPrimaryVideoTrack();
                if (disposed || sinks.get(key) !== entry) return null;
                if(track&&await track.canBeTransparent())await registerLocalVp9AlphaDecoder();
                return track ? previewFrames(new CanvasSink(track, { poolSize: 2, alpha: true })) : null;
            })().catch(error => {
                entry.input?.dispose();
                if (sinks.get(key) === entry) sinks.delete(key);
                throw error;
            });
            sinks.set(key, entry);
        }
        return sinks.get(key).ready;
    }
    const close = entry => { void entry.ready.then(frames => frames?.close(), () => {}).finally(() => entry.input?.dispose()); };
    // A font that arrives late has no edit or step to show it, so the last frame is painted again.
    const redraw = () => { if (!disposed) void previewer.draw(wanted.tl, wanted.frame, wanted.canvas).catch(() => {}); };
    const previewer = {
        /** Returns true when the frame was painted, false when a newer request replaced it. */
        async draw(tl, frame, canvas) {
            const ticket = ++latest;
            wanted = { tl, frame, canvas };
            // Superseded: disposed, another timeline, or the person went back. Playing on past this frame does not count.
            const superseded = () => disposed || (ticket !== latest && !(wanted.tl === tl && wanted.frame >= frame));
            const task = painting.then(async () => {
            if (disposed || ticket !== latest) return false;
            const layers = frameLayers(tl, frame);
            const pics = await resolvePictures(layers, async (k, time, relatedMediaId) => {
                const id = relatedMediaId || tl.video[k].mediaId;
                if (tl.media[id].kind === 'graphic') { if (!images.has(id)) images.set(id, Promise.resolve(graphicCanvas(tl.media[id].graphic))); return await images.get(id); }
                if (!blobs.has(id)) return null;
                if (tl.media[id].kind === 'image') {
                    if (!images.has(id)) images.set(id, createImageBitmap(blobs.get(id)));
                    return await images.get(id);
                }
                const sink = await sinkFor(id, `${id}:${tl.video[k].id}`);
                return sink && !disposed ? await sink.at(time) : null;
            });
            await fonts.forPreview(tl, redraw);
            if (superseded()) return false;
            paintFrame(canvas.getContext('2d'), canvas.width, canvas.height, layers, pics);
            const active = layers.visuals || [layers.base, layers.over].filter(Boolean);
            status={sources:active.map((v,i)=>{const id=tl.video[v.k].mediaId,pic=layers.visuals?pics.visuals[i]:(i===0?pics.base:pics.over);return {id,proxy:proxies.has(id),width:pic?.width||0,height:pic?.height||0};})};
            const used = new Set(active.flatMap(v => [
                `${tl.video[v.k].mediaId}:${tl.video[v.k].id}`,
                ...(v.clip?.semanticMask?.dynamic?[`${v.clip.semanticMask.mediaId}:${tl.video[v.k].id}`]:[]),
            ])), usedMedia = new Set(active.flatMap(v => [
                tl.video[v.k].mediaId,
                ...(v.clip?.background?.type==='image'?[v.clip.background.mediaId]:[]),
                ...(v.clip?.semanticMask?.mediaId?[v.clip.semanticMask.mediaId]:[]),
            ]));
            for (const [key, entry] of sinks) if (!used.has(key)) { close(entry); sinks.delete(key); }
            for (const [id, picture] of images) if (!usedMedia.has(id)) { picture.then(b => b.close?.(), () => {}); images.delete(id); }
            return true;
            });
            painting = task.catch(() => {});
            return task.catch(error => { if (superseded()) return false; throw error; });
        },
        status(){return status;},
        retain(ids, clipIds) { for (const [id, bitmap] of images) if (!ids.has(id)) { bitmap.then(b => b.close?.(), () => {}); images.delete(id); } for (const [key, entry] of sinks) if (!ids.has(entry.mediaId) || (clipIds && !clipIds.has(key.slice(key.lastIndexOf(':') + 1)))) { close(entry); sinks.delete(key); } },
        dispose() { for (const bitmap of images.values()) bitmap.then(b => b.close?.(), () => {}); images.clear(); disposed = true; latest++; for (const entry of sinks.values()) close(entry); sinks.clear(); },
    };
    return previewer;
}
