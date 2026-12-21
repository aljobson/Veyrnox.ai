import { autoLayoutCanvasV2, canvasV2Inputs, connectCanvasV2, fitCanvasV2, zoomCanvasV2 } from './canvasV2Graph.mjs';
import { speedRank } from '../../../../app/veyrnox/_lib/measuredModelSpeed.mjs';
import { estimateCredits, type CatalogModel, type Kind, isSupported, kindOf, textInput } from './media';
import { optionsFor } from './createOptions';
import { freeLeftFor, type FreeLeft } from './freeAllowance';
import { slotsFor } from './sources';
import { DEFAULT_CREATE_EXCLUDED_IDS } from './toolDirectory';

export type Viewport = { x: number; y: number; zoom: number };
export type Tile = {
    id: string;
    title: string;
    type: Kind | 'reference' | 'prompt';
    body: string;
    x: number;
    y: number;
    comment?: string;
    model?: string;
    settings?: { duration?: number; aspect?: string; audio?: boolean };
    media?: { kind: Kind; jobId?: string; staticSrc?: string; poster?: string; durationSec?: number };
    run?: {
        state: 'idle' | 'submitting' | 'queued' | 'running' | 'done' | 'failed';
        jobId?: string;
        idempotencyKey?: string;
        confirmedCredits?: number;
    };
};
export type Board = {
    version: 2;
    kind: 'blank' | 'example' | 'film';
    title: string;
    updatedAt: number;
    viewport: Viewport;
    nodes: Tile[];
    edges: { id: string; from: string; to: string }[];
};
export const origin = { x: 0, y: 0, zoom: 1 };
export const arrange = autoLayoutCanvasV2;
export const inputsFor = canvasV2Inputs;
export const fit = (nodes: Tile[], w: number, h: number) => fitCanvasV2(nodes, w, h, 32);
export const pinch = (v: Viewport, x: number, y: number, ratio: number) => zoomCanvasV2(v, v.zoom * ratio, { x, y });
export function link(b: Board, from: string, to: string) {
    const next = connectCanvasV2(b, from, to);
    return next === b ? null : next;
}
// Keep the catalog unit for pricing and submission. Match board settings by actual clip length.
function clipLength(model: CatalogModel, sold: number) {
    const p = model.capabilities?.presentation;
    const label = p?.durationByOption?.[String(sold)] ?? p?.fixedDurationLabel;
    const match = /^\s*(\d+)\s*s?\s*$/i.exec(String(label ?? ''));
    return match ? Number(match[1]) : sold;
}

export function offers(models: CatalogModel[], type: Tile['type'], inputs: Tile[], left: FreeLeft, duration?: number) {
    const eligible = models.flatMap((model) => {
        if (
            !isSupported(model) ||
            kindOf(model.modality) !== type ||
            DEFAULT_CREATE_EXCLUDED_IDS.has(model.id) ||
            textInput(model)?.key !== 'prompt' ||
            optionsFor(model).voice
        )
            return [];
        const wanted = duration ?? 5;
        const sold = !model.durations.length || model.durations.includes(wanted) ? wanted : model.durations[0];
        const slots = slotsFor(model).sort((a, b) => Number(b.required) - Number(a.required));
        const assets: { slot: string; assetId: string }[] = [];
        for (const input of inputs) {
            const m = input.media;
            if (!m?.jobId) return [];
            const slot = slots.find(
                (s) => s.kind === m.kind && assets.filter((a) => a.slot === s.slot).length < (s.maxFiles ?? 1),
            );
            if (!slot) return [];
            assets.push({ slot: slot.slot, assetId: m.jobId });
        }
        if (slots.some((s) => s.required && !assets.some((a) => a.slot === s.slot))) return [];
        const seconds = type === 'video' ? sold : null;
        const clipSeconds = seconds === null ? null : clipLength(model, seconds);
        const unit = estimateCredits(model, seconds);
        if (!Number.isSafeInteger(unit) || unit < 0) return [];
        return [{ model, assets, seconds, clipSeconds, unit, price: freeLeftFor(left, model.id) > 0 ? 0 : unit }];
    });
    const rank = speedRank(eligible.map((o) => o.model));
    return eligible
        .map((o) => ({ ...o, rank: rank(o.model) }))
        .sort(
            (a, b) =>
                (a.rank === b.rank ? 0 : a.rank - b.rank) ||
                a.price - b.price ||
                a.model.name.localeCompare(b.model.name) ||
                a.model.id.localeCompare(b.model.id),
        );
}
