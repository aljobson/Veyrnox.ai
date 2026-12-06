import { fetchWithTimeout } from './fetchWithTimeout.js';

const MODERATIONS_URL = 'https://api.openai.com/v1/moderations';
const MODEL = 'omni-moderation-latest';
const TIMEOUT_MS = 10000;
const report = (fields) => console.error(JSON.stringify({ event: 'music_video.text_screening', ...fields }));

/** What the supplier receives for a shot. music_video_submit (0644) builds the same string in SQL. */
export const musicVideoPrompt = (look, text) => `${look}\n${text}`;

/**
 * One moderation request for the look, each shot text, each composed prompt and each caption line. Fails closed:
 * anything but a complete, well-formed answer is `unavailable`. Only the outcome and the field are logged.
 * @param {{look: string, shots: {ordinal: number, text: string}[], captions?: string[]}} input
 * @returns {Promise<{ok: true} | {ok: false, error: string, field?: string, ordinal?: number}>}
 */
export async function screenMusicVideoText({ look, shots, captions = [] }, { env = process.env, fetcher = fetchWithTimeout } = {}) {
    const unavailable = () => {
        report({ outcome: 'unavailable' });
        return { ok: false, error: 'screening_unavailable' };
    };
    if (!env.OPENAI_API_KEY) return unavailable();
    const entries = [
        { text: look, field: { field: 'look' } },
        ...shots.map(({ ordinal, text }) => ({ text, field: { field: 'shot', ordinal } })),
        ...shots.map(({ ordinal, text }) => ({ text: musicVideoPrompt(look, text), field: { field: 'shot', ordinal } })),
        ...captions.map((text) => ({ text, field: { field: 'caption' } })),
    ];
    // The service refuses an empty string, and an empty prompt must never be bought.
    if (entries.some(({ text }) => typeof text !== 'string' || text === '')) return unavailable();
    let results;
    try {
        const response = await fetcher(MODERATIONS_URL, {
            method: 'POST',
            headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: MODEL, input: entries.map(({ text }) => text) }),
        }, TIMEOUT_MS);
        if (response.status !== 200) return unavailable();
        results = (await response.json())?.results;
    } catch { return unavailable(); }
    if (!Array.isArray(results) || results.length !== entries.length
        || results.some((result) => typeof result?.flagged !== 'boolean')) return unavailable();
    const flagged = results.findIndex((result) => result.flagged);
    if (flagged < 0) return { ok: true };
    report({ outcome: 'refused', ...entries[flagged].field });
    return { ok: false, error: 'text_refused', ...entries[flagged].field };
}
