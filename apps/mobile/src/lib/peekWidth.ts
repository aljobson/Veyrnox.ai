/** The width for each item in a sideways row. When they do not all fit, the last one in view is cut in half, so the row looks like it scrolls. */
export function peekWidth(available: number, minimum: number, gap: number, count: number): number {
    const step = minimum + gap;
    if (count * step - gap <= available || available < step * 1.5) return minimum;
    return available / (Math.floor(available / step - .5) + .5) - gap;
}
