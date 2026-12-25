import type { View } from 'react-native';
import { createContext, type ComponentRef } from 'react';
// A form scroll container supplies this; fields outside a form need no scrolling. A search box asks for 'top': its results
// are under it, so the field goes to the top of the form instead of just above the keyboard.
export const KeyboardFocusContext = createContext<((place?: 'top') => void) | null>(null);

// Brings something that just opened on a form into view: only as far as needed, and never past its own top.
export const ShowInFormContext = createContext<((node: ComponentRef<typeof View>) => void) | null>(null);

// Only an option sheet supplies this target. Its fields can reveal their entire group, including feedback.
type Group = ComponentRef<typeof View> | null;
export type SheetFocus = { offset: number; target(): Group; focus(group: Group, active?: boolean): void; adaptive?: boolean };
export const pageSheetOffset = (windowHeight: number, sheetHeight: number) => sheetHeight ? Math.max(0, windowHeight - sheetHeight) : 0;
export const keyboardTarget = (sheet: SheetFocus | null, field: ComponentRef<typeof View>, top: number) =>
    [sheet?.target() ?? field, Math.max(0, top || 0) + (sheet?.offset ?? 0)] as const;
export const SheetFocusContext = createContext<SheetFocus | null>(null);
