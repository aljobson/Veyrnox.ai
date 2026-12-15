import { requireOptionalNativeModule } from 'expo-modules-core';

export type TitleBounds = { scale: number; left: number; right: number; top: number; bottom: number };
type Compositor = { measureTitle?(text: string, width: number, height: number): TitleBounds };

function compositor() {
    try { return requireOptionalNativeModule<Compositor>('VeyrnoxEditorCompositor'); }
    catch { return null; }
}
export function canMeasureTitle() {
    return typeof compositor()?.measureTitle === 'function';
}
export function measureTitle(text: string, width: number, height: number) {
    try { return compositor()?.measureTitle?.(text, width, height) ?? null; }
    catch { return null; }
}
