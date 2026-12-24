/**
 * How far to scroll a list of rows so one row can be seen: negative to go up, positive to go down, 0 when it is already in view.
 * `header` is the height of a heading row that stays over the top of the list. The row's own top is never pushed out of view.
 */
export function revealScrollDelta(container, row, header = 0) {
    const visibleTop = container.top + header;
    if (row.top < visibleTop) return row.top - visibleTop;
    if (row.bottom > container.bottom) return Math.min(row.bottom - container.bottom, row.top - visibleTop);
    return 0;
}
