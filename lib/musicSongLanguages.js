/**
 * Single authoritative server list of supported song singing languages.
 * The supplier has no language parameter, so a fixed server-owned directive
 * (never free text) is appended to the prompt/style on the server.
 */
export const MUSIC_SONG_LANGUAGE_AUTO = 'auto';

export const MUSIC_SONG_LANGUAGES = Object.freeze([
    Object.freeze({ code: 'en', name: 'English', nativeName: 'English', directive: 'English vocals' }),
    Object.freeze({ code: 'es', name: 'Spanish', nativeName: 'Español', directive: 'Spanish vocals' }),
    Object.freeze({ code: 'fr', name: 'French', nativeName: 'Français', directive: 'French vocals' }),
    Object.freeze({ code: 'ar', name: 'Arabic', nativeName: 'العربية', directive: 'Arabic vocals' }),
    Object.freeze({ code: 'pl', name: 'Polish', nativeName: 'Polski', directive: 'Polish vocals' }),
    Object.freeze({ code: 'de', name: 'German', nativeName: 'Deutsch', directive: 'German vocals' }),
    Object.freeze({ code: 'pt', name: 'Portuguese', nativeName: 'Português', directive: 'Portuguese vocals' }),
    Object.freeze({ code: 'ru', name: 'Russian', nativeName: 'Русский', directive: 'Russian vocals' }),
    Object.freeze({ code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', directive: 'Hindi vocals' }),
    Object.freeze({ code: 'ja', name: 'Japanese', nativeName: '日本語', directive: 'Japanese vocals' }),
    Object.freeze({ code: 'ko', name: 'Korean', nativeName: '한국어', directive: 'Korean vocals' }),
    Object.freeze({ code: 'zh', name: 'Chinese', nativeName: '中文', directive: 'Chinese vocals' }),
]);

const BY_CODE = new Map(MUSIC_SONG_LANGUAGES.map((entry) => [entry.code, entry]));
const BY_DIRECTIVE = new Map(MUSIC_SONG_LANGUAGES.map((entry) => [entry.directive.toLowerCase(), entry.code]));
// Managed custom-draft directive marker (mirrors "[Smart direction: ...]") so server-added
// directives are unambiguous on save, reload, and conflict resolution and ordinary user text
// like "Soft jazz, English vocals" is never stripped.
const MANAGED_DIRECTIVE_PREFIX = '[Song language: ';
const MANAGED_DIRECTIVE_SUFFIX_RE = new RegExp(
    `\\n?\\[Song language: (${MUSIC_SONG_LANGUAGES.map((entry) => entry.directive).join('|')})\\]\\s*$`,
);

export function songLanguageProjection() {
    return MUSIC_SONG_LANGUAGES.map(({ code, name, nativeName, directive }) => ({
        code,
        label: nativeName,
        english_name: name,
        overhead_chars: directive.length + 2,
        style_overhead_chars: directive.length + MANAGED_DIRECTIVE_PREFIX.length + 2,
    }));
}

export function parseSongLanguage(value) {
    if (value === undefined || value === null || value === '' || value === MUSIC_SONG_LANGUAGE_AUTO) {
        return { ok: true, code: MUSIC_SONG_LANGUAGE_AUTO };
    }
    if (typeof value === 'string' && BY_CODE.has(value)) {
        return { ok: true, code: value };
    }
    return { ok: false, error: 'song_language_invalid' };
}

export function songLanguageOverhead(code, { managed = false } = {}) {
    const entry = BY_CODE.get(code);
    if (!entry) return 0;
    return managed ? entry.directive.length + MANAGED_DIRECTIVE_PREFIX.length + 2 : entry.directive.length + 2;
}

export function stripSongLanguageDirective(text) {
    const raw = String(text || '');
    const match = raw.match(MANAGED_DIRECTIVE_SUFFIX_RE);
    if (!match) return { text: raw, code: MUSIC_SONG_LANGUAGE_AUTO };
    const code = BY_DIRECTIVE.get(match[1].toLowerCase()) || MUSIC_SONG_LANGUAGE_AUTO;
    const stripped = raw.slice(0, match.index).trimEnd();
    return { text: stripped, code };
}

export function applySongLanguageDirective(
    text,
    code,
    maxCodePoints,
    { stripExisting = false, managed = false } = {},
) {
    const parsed = parseSongLanguage(code);
    if (!parsed.ok) return parsed;
    const raw = String(text || '').trim();
    if (parsed.code === MUSIC_SONG_LANGUAGE_AUTO) {
        const cleaned = stripExisting ? stripSongLanguageDirective(raw).text.trim() : raw;
        return { ok: true, text: cleaned, code: parsed.code };
    }
    const stripped = stripExisting ? stripSongLanguageDirective(raw).text : raw;
    const base = managed ? stripped.trim() : stripped.trim().replace(/,\s*$/, '').trim();
    if (!base) {
        return { ok: true, text: '', code: parsed.code };
    }
    const entry = BY_CODE.get(parsed.code);
    const combined = managed
        ? `${base}\n${MANAGED_DIRECTIVE_PREFIX}${entry.directive}]`
        : `${base}, ${entry.directive}`;
    if (Number.isSafeInteger(maxCodePoints) && Array.from(combined).length > maxCodePoints) {
        return { ok: false, error: 'too_long' };
    }
    return { ok: true, text: combined, code: parsed.code };
}
