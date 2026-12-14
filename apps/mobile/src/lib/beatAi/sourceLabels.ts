import { t } from '../i18n';
import { position } from '../beatNative/regionActions';
import type { AiDoc, Op, Pending, Selection } from './types';

/** The song's own name. Parts that share a name also get their track and bar, so each button is different. */
export function sourceLabels(items: Selection[]): string[] {
    const name = (item: Selection) => item.asset.name.trim() || item.track.name;
    const count = new Map<string, number>();
    for (const item of items) count.set(name(item), (count.get(name(item)) ?? 0) + 1);
    return items.map(item => count.get(name(item)) === 1 ? name(item)
        : t('beatAi.source', { name: name(item), region: `${item.track.name} · ${position(item.region.start)}` }));
}

const named = (parts: (string | undefined)[]) => parts.map(part => part?.trim()).filter(Boolean).join(' · ');
/** What the person pays for: the action, the song and, for one instrument, which one. */
export const requestName = (op: Op, song?: string, instrument?: string) =>
    named([t(`beatAi.${op}`), song, op === 'targetStems' && instrument ? t(`musicTargetStems.instrument.${instrument}`) : '']);
/** A sent or waiting request by name. A part made from text keeps its text. */
export const recordName = (row: Pending) => !row.source ? row.prompt || t(`beatAi.${row.op}`)
    : named([requestName(row.op, row.source.asset.name, row.instrument), row.prompt]);

/** Everything in the chosen part that the order and its place depend on. A price is only good for this. */
export const partMark = (op: Op, doc: AiDoc, { track, region, asset }: Selection) => JSON.stringify([op, track.id, region.id, region.start, region.length,
    region.phaseSec, region.reverse, region.assetId, asset.ref, ...(op === 'replace' ? [doc.cycle, doc.tempo.bpm] : [])]);
