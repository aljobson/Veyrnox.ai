import type { ReactNode } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { useRowMoving, type RowsOnScreen } from '../../lib/useRowsOnScreen';

// Tells one row of Home when it is on screen, so a scroll redraws that row and not the whole screen.
export function OnScreen({ rows, id, children }: {
    readonly rows: RowsOnScreen; readonly id: string; children(moving: boolean, onLayout: (event: LayoutChangeEvent) => void): ReactNode;
}) {
    return children(useRowMoving(rows, id), rows.onRow(id));
}
