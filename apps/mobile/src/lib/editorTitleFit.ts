import { canvasResolutionSize, type Timeline } from './nativeEditorModel';
import type { PlanResult } from './editorAgentPlan';
import { measureTitle } from './editorTitleMetrics';
import { t } from './i18n';

// Free text can describe several actions. Only intercept unambiguous standalone additions.
export function titleOnly(instruction: string) {
    const value = instruction.trim();
    const action = /^(?:please )?(?:add|insert|create|put) (?:a |the |an? opening )?(?:title|text)\b/iu;
    const explicit = /^(?:title|text)\s*:/iu;
    if (action.test(value) || explicit.test(value)) {
        const rest = value.replace(action, '').replace(explicit, '').trim();
        if (/^(?::\s*)?["“][^"”]+["”][.!]?$/u.test(rest)) return true;
        return !/[,;&+\n]|\b(?:and|then|also|plus|split|remove|trim|move|replace|delete|mute|change|adjust|lower)\b/iu.test(rest);
    }
    return /^(?:title|text|añade un título|adicionar um título|ajouter un titre|titel hinzufügen|добавить заголовок|إضافة عنوان|शीर्षक जोड़ें|添加标题|タイトルを追加|제목 추가)[.!。]?$/iu.test(value);
}
// Wording only selects the explanation. Capability checks govern every dispatch.
export function mentionsTitle(value: string) {
    const normalized = value.normalize('NFKC').toLowerCase();
    if (/^(?:remove|move|delete|resize) (?:the )?(?:existing )?(?:title|text)[.!]?$/u.test(normalized)) return false;
    return titleOnly(normalized) || /\b(?:titles?|texts?|headings?|t[ií]tulos?|titres?|titel|texte?|texto)\b|заголов|титр|текст|عنوان|نص|शीर्षक|टेक्स्ट|标题|標題|文字|タイトル|テキスト|제목|텍스트/u.test(normalized);
}
export const hasTitleTrack = (tl: Timeline) => tl.tracks.some(track => track.kind === 'text' && !track.locked && !track.hidden);

// Only newly added titles are measured. Existing captions and authored documents stay intact.
export function measuredPlan(plan: PlanResult, measure = measureTitle): PlanResult {
    const tl = plan.next;
    if (!plan.ok || !tl || !plan.placements?.length) return plan;
    const source = tl.media[tl.video[0]?.mediaId ?? ''];
    const refuse = (error: string): PlanResult => ({ ok:false, steps:[], skipped:plan.skipped, before:plan.before, error });
    for (const {id,title} of plan.placements) {
        const item = tl.text.find(clip => clip.id === id);
        if (!item || item.size !== 6 || item.x !== .5 || item.style) return refuse(t('editorAi.titleCheck'));
        for (const edge of [720,1080,2160]) {
            const size = canvasResolutionSize(plan.canvasAspect ?? tl.aspect, edge, source?.width, source?.height);
            const box = size && measure(title, size.width, size.height);
            if (!box || ![box.scale,box.left,box.right,box.top,box.bottom].every(Number.isFinite)
                || box.scale <= 0 || box.scale > 1 || box.left >= box.right || box.top >= box.bottom)
                return refuse(t('editorAi.titleCheck'));
            if (box.scale < .8 || box.left < -.45 || box.right > .45)
                return refuse(t('editorAi.titleWidth',{title}));
            if (item.y + box.top < .05 || item.y + box.bottom > .95 || box.top < -.06 || box.bottom > .06)
                return refuse(t('editorAi.noTitleSpace',{title}));
        }
    }
    return plan;
}
