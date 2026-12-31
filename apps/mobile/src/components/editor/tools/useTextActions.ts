import { t } from '../../../lib/i18n';
import { animationApply, animationReset, motionLookEdit, textLookEdit, textStyleEdit, typographyEdit, titlePresetApply, titlePresetInsert,
    type AnimationMode, type AnimationOptions, type MotionTiming, type TextEditResult, type TextLook, type TextStyleKey, type TypographyKey } from '../../../lib/editorTextEdit';
import { clipAt, type Selection, type Timeline } from '../../../lib/nativeEditorModel';
import type { FrameStore } from '../editorFrameStore';
import type { Tool } from './editorTools';
import type { MotionGroup } from './motionLooks';
export function useTextActions({ timeline, selection, applyTimeline, setProblem, setSelection, setSelections, setTool, frameStore }: {
    timeline: Timeline; selection: Selection | null; applyTimeline(next: Timeline): boolean; setProblem(message: string | null): void;
    setSelection(next: Selection | null): void; setSelections(next: Selection[]): void; setTool(tool: Tool): void; frameStore: FrameStore;
}) {
    const commit = (result: TextEditResult, track = selection?.track ?? 'text', textOnly = false) => {
        if ('refused' in result) {
            setProblem(result.refused === 'locked' ? t('editor.unlockoraddatrackfirst', { value1: track })
                : result.refused === 'select' ? (textOnly ? t('editor.selectatextlayeronthetimeline') : t('editorText.visualSelection')) : t('editorEditGate.invalid'));
            return false;
        }
        if (!applyTimeline(result.timeline)) return false;
        setProblem(null); return true;
    };
    return {
        style: (key: TextStyleKey, value: string | number) => commit(textStyleEdit(timeline, selection, key, value), selection?.track, true),
        look: (change: TextLook) => commit(textLookEdit(timeline, selection, change), selection?.track, true),
        typography: (key: TypographyKey, value: string | number | boolean) => commit(typographyEdit(timeline, selection, key, value), selection?.track, true),
        /** Restyles the chosen title. With none chosen it adds one. */
        preset: (name: string) => {
            if (selection?.track === 'text' && clipAt(timeline, selection)) { commit(titlePresetApply(timeline, selection, name), 'text', true); return; }
            const sample = name === 'Lower third' ? t('editorText.lowerThirdSample') : t('editor.yourtitle');
            const result = titlePresetInsert(timeline, name, frameStore.get(), sample);
            if (!commit(result, 'text') || !('timeline' in result)) return;
            const next: Selection = { track: 'text', id: `t${result.timeline.seq}` };
            setSelection(next); setSelections([next]); setTool('text');
        },
        applyAnimation: (mode: AnimationMode, id: string, opts: AnimationOptions) => commit(animationApply(timeline, selection, mode, id, opts)),
        motionLook: (group: MotionGroup, id: string, targets: readonly Selection[] = selection ? [selection] : [], timing?: MotionTiming) => commit(motionLookEdit(timeline, targets, group, id, timing)),
        resetAnimation: () => commit(animationReset(timeline, selection)),
    };
}
export type TextActions = ReturnType<typeof useTextActions>;
