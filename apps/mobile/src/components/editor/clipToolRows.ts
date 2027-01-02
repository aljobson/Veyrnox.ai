import { t } from '../../lib/i18n';
import type { Clip, Selection, Timeline } from '../../lib/nativeEditorModel';
import type { SheetRow } from './SimpleEditorChrome';
import { tools, type Tool } from './tools/editorTools';

/** The name on an open panel. The colour sliders are called Adjust here, because Filters is the sheet of ready-made looks. */
export const panelTitle = (tool: Tool) => tool === 'speed' ? t('editor.speed') : tool === 'layers' ? t('editorSimple.allLayers') : tool === 'filters' ? t('editor.adjust') : tools.find(item => item.id === tool)?.label ?? '';

const STILL_KINDS = ['image', 'graphic'];

/** The tools that change how the selected clip looks and moves. Each opens its panel under the picture. */
export function clipToolRows({ timeline, selection, selected, showPanel }: {
    timeline: Timeline; selection: Selection | null; selected: unknown; showPanel(tool: Tool): void;
}): SheetRow[] {
    if (!selection) return [];
    const row = (tool: Tool, icon: SheetRow['icon'], disabled = false): SheetRow => ({ id: `clip-${tool}`, icon, label: panelTitle(tool), disabled, onPress: () => showPanel(tool) });
    const still = STILL_KINDS.includes(String(timeline.media[(selected as Clip | undefined)?.mediaId ?? '']?.kind));
    if (selection.track === 'audio') return [row('speed', 'gauge')];
    if (selection.track === 'text') return [row('animation', 'path'), row('motion', 'move')];
    return [row('speed', 'gauge', still), row('filters', 'faders'), row('effects', 'lightning'), row('animation', 'path'), row('motion', 'move'), row('mask', 'mask')];
}
