// A short title from a music prompt, by the same rule the database uses when no title was typed and the supplier
// gave none (private.music_title_from_prompt, migration 0671): drop bracket notes and a leading "Style prompt:",
// keep whole words up to 40 characters, trim trailing punctuation, capitalise the first letter.
const MAX = 40;

export function titleFromPrompt(prompt: string | null | undefined): string | null {
    const text = (prompt ?? '')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/^\s*(style\s+prompt|prompt|style)\s*:\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!text) return null;
    let result = '';
    for (const word of text.split(' ')) {
        if (result && result.length + 1 + word.length > MAX) break;
        result = result ? `${result} ${word}` : word;
    }
    result = Array.from(result).slice(0, 80).join('').replace(/[\p{P}\p{S}\s]+$/u, '').trim();
    return result ? result.charAt(0).toUpperCase() + result.slice(1) : null;
}
