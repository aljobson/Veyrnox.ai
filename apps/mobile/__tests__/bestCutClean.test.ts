import { nothingWasCut } from '../src/lib/bestCutClean';
import type { BestCutPlan } from '../src/lib/bestCutPlan';

const plan = (to: number, extra: Partial<BestCutPlan> = {}) => ({ fps: 30, ranges: [{ mediaId: 'a', from: 0, to, start: 0, label: 'x' }],
    removedPauses: 0, removedRetakes: 0, removedRepeats: 0, matchedLines: 0, missingLines: [], droppedClips: 0, warnings: [], warningDetails: [], ...extra }) as BestCutPlan;
const timeline = { fps: 30, media: { a: { id: 'a', frames: 2700 } } };

test('is clean when every source was kept in full', () => {
    expect(nothingWasCut(plan(2700), timeline)).toBe(true);
});
test('is not clean when a long performance was trimmed', () => {
    expect(nothingWasCut(plan(1800), timeline)).toBe(false);
    expect(nothingWasCut(plan(2700, { warnings: ['output_limit_reached'] }), timeline)).toBe(false);
});
test('is not clean when something was removed or the source length is unknown', () => {
    expect(nothingWasCut(plan(2700, { removedPauses: 1 }), timeline)).toBe(false);
    expect(nothingWasCut(plan(2700), { fps: 30, media: {} })).toBe(false);
});
test('is not clean when half a second was trimmed from the start', () => {
    const trimmed = plan(2700);
    trimmed.ranges = [{ ...trimmed.ranges[0], from: 15 }];
    expect(nothingWasCut(trimmed, timeline)).toBe(false);
    expect(nothingWasCut(plan(2699), timeline)).toBe(true);
});
