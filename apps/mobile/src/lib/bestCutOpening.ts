import type { SpeechAnalysis } from './speechCut';

// Veto only. Rounding upstream can conceal defects, so this never authorizes an automatic trim.
const disqualified = new WeakSet<SpeechAnalysis>();
export function checkOpeningResponse(raw: SpeechAnalysis, parsed: SpeechAnalysis) {
    if (!canCompareOpening(raw) || !canCompareOpening(parsed)) disqualified.add(parsed);
}

export function canCompareOpening(source: SpeechAnalysis) {
    const words = source.chunks;
    if (source.provider !== 'fal-scribe-v2' || disqualified.has(source) || (source.timingQuality !== undefined && source.timingQuality !== 'word') || words.length < 14 ||
        source.transcript.trim().replace(/\s+/g, ' ') !== words.map(word => word.text).join(' ') ||
        words.some((word, i) => typeof word.text !== 'string' || !/^\S+$/.test(word.text)
            || word.end <= word.start || word.end > source.duration || (i > 0 && word.start < words[i-1].end))) return false;
    const pause = words[6].start - words[5].end;
    if (pause < .45 - 1e-12 || pause > 2 + 1e-12 || words[13].end > 10) return false;
    const first = words.slice(0,6).map(w => w.text).join(' ');
    const next = words.slice(6,14).map(w => w.text).join(' ');
    const match = /^Welcome to (my|our) (channel|garden|kitchen|studio) (um|uh) today\.?$/i.exec(first);
    return !!match && /^Welcome to (my|our) (channel|garden|kitchen|studio) today (we|I) (cook pasta|bake bread|plant beans|paint flowers)\.$/i.test(next)
        && next.toLowerCase().startsWith('welcome to ' + match[1].toLowerCase() + ' ' + match[2].toLowerCase() + ' today ');
}
