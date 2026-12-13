import { LANGUAGES, type LanguageOption } from './language';

export type PreviewSynopsisPart =
    | { kind: 'text'; value: string }
    | { kind: 'link'; href: string; host: string };

// The public template catalogue currently contains English server-authored copy.
// Keep this isolated until the catalogue API supplies source-language metadata.
export const TEMPLATE_CATALOG_SOURCE_LANGUAGE = 'en';

export function differentSourceLanguage(source: string | null | undefined, current: string): LanguageOption | null {
    if (!source) return null;
    const sourceCode = source.toLowerCase().split(/[-_]/u)[0];
    const option = LANGUAGES.find(language => language.code === sourceCode);
    const currentCode = current.toLowerCase().split('-')[0];
    return option && option.code !== currentCode ? option : null;
}

const URL_CANDIDATE = /\b(?:https?|javascript|data):[^\s<>"']+/giu;
const TRAILING_PROSE = /[),.;!?\]}]+$/u;

function approvedHttps(candidate: string): { href: string; host: string } | null {
    try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !parsed.hostname) return null;
        return { href: parsed.href, host: parsed.hostname };
    } catch {
        return null;
    }
}

// Extract URL-looking candidates first, then parse them. Unapproved candidates remain
// ordinary prose and can never acquire a press handler.
export function previewSynopsisParts(value: string): PreviewSynopsisPart[] {
    const parts: PreviewSynopsisPart[] = [];
    let cursor = 0;
    for (const match of value.matchAll(URL_CANDIDATE)) {
        const start = match.index ?? cursor;
        const raw = match[0];
        const trailing = raw.match(TRAILING_PROSE)?.[0] ?? '';
        const candidate = raw.slice(0, raw.length - trailing.length);
        const approved = approvedHttps(candidate);
        if (start > cursor) parts.push({ kind: 'text', value: value.slice(cursor, start) });
        if (approved) parts.push({ kind: 'link', ...approved });
        else parts.push({ kind: 'text', value: candidate });
        if (trailing) parts.push({ kind: 'text', value: trailing });
        cursor = start + raw.length;
    }
    if (cursor < value.length) parts.push({ kind: 'text', value: value.slice(cursor) });
    return parts.length ? parts : [{ kind: 'text', value }];
}
