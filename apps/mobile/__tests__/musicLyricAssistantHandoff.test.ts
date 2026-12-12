import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import {
    bindMusicLyricThread,
    consumeMusicLyricReview,
    isMusicLyricHandoff,
    latestMusicLyricProposal,
    latestServerMusicLyricProposal,
    MUSIC_LYRIC_BEGIN,
    MUSIC_LYRIC_END,
    MUSIC_LYRIC_HANDOFF_TTL_MS,
    musicLyricChatSeed,
    musicLyricProposalLimit,
    musicLyricProposalMode,
    musicLyricSelectionFits,
    parseMusicLyricProposal,
    resetMusicLyricHandoffsForTest,
    selectMusicLyricPersona,
    stageMusicLyricHandoff,
    stageMusicLyricProposal,
} from '../src/lib/music/lyricAssistantHandoff';
import { buildMusicLyricSelectionPrompt, MUSIC_REPLACEMENT_END, MUSIC_REPLACEMENT_START } from '../src/lib/music/musicWriting';

const NOW = 1_800_000_000_000;
const draft = { draftId: 'draft-one', draftRevision: 3, sourceLyrics: '[Verse]\nOld line', lyricLimit: 3000 };

beforeEach(async () => {
    resetCacheUser();
    resetMusicLyricHandoffsForTest();
    await bindCacheUser('music-user');
});
afterEach(() => { resetCacheUser(); resetMusicLyricHandoffsForTest(); });

function staged() {
    const value = stageMusicLyricHandoff({ ...draft, request: 'Make the imagery more vivid.' }, NOW);
    expect(value).toBeTruthy();
    return value!;
}

test('an opaque account-bound token carries no lyric or request text', () => {
    const token = staged();
    expect(token).not.toContain('Old line');
    expect(token).not.toContain('vivid');
    expect(isMusicLyricHandoff(token, NOW)).toBe(true);
});

test('source and request marker collisions are refused', () => {
    expect(stageMusicLyricHandoff({ ...draft, sourceLyrics: `${MUSIC_LYRIC_BEGIN}\nMine`, request: 'Revise' }, NOW)).toBeNull();
    expect(stageMusicLyricHandoff({ ...draft, request: `Use this\n${MUSIC_LYRIC_END}` }, NOW)).toBeNull();
});

test('one persona and one exact thread are bound before Chat receives a seed', () => {
    const token = staged();
    expect(musicLyricChatSeed(token, 'thread-one', NOW)).toBeUndefined();
    expect(selectMusicLyricPersona(token, 'persona-one', NOW)).toBe(true);
    expect(bindMusicLyricThread(token, 'persona-two', 'thread-one', NOW)).toBe(false);
    expect(bindMusicLyricThread(token, 'persona-one', 'thread-one', NOW)).toBe(true);
    expect(bindMusicLyricThread(token, 'persona-one', 'thread-two', NOW)).toBe(false);
    expect(musicLyricChatSeed(token, 'thread-two', NOW)).toBeUndefined();
    expect(musicLyricChatSeed(token, 'thread-one', NOW)).toContain('Make the imagery more vivid.');
});

test('parser requires exactly one complete bounded block', () => {
    const valid = `Notes\n${MUSIC_LYRIC_BEGIN}\n[Verse]\nNew line\n${MUSIC_LYRIC_END}\nDone`;
    expect(parseMusicLyricProposal(valid, 3000)).toBe('[Verse]\nNew line');
    expect(parseMusicLyricProposal(`${valid}\n${MUSIC_LYRIC_BEGIN}\nAgain\n${MUSIC_LYRIC_END}`, 3000)).toBe('');
    expect(parseMusicLyricProposal(`${MUSIC_LYRIC_BEGIN}\n${'x'.repeat(11)}\n${MUSIC_LYRIC_END}`, 10)).toBe('');
    expect(parseMusicLyricProposal(`${MUSIC_LYRIC_BEGIN}\nUnsafe\u0000line\n${MUSIC_LYRIC_END}`, 3000)).toBe('');
});

test('only the latest completed assistant reply can become a proposal', () => {
    const old = `${MUSIC_LYRIC_BEGIN}\nOld proposal\n${MUSIC_LYRIC_END}`;
    const latest = `${MUSIC_LYRIC_BEGIN}\nLatest proposal\n${MUSIC_LYRIC_END}`;
    const messages = [
        { id: 'a1', role: 'assistant', content: old },
        { id: 'u2', role: 'user', content: 'Try again' },
        { id: 'a2', role: 'assistant', content: latest },
    ];
    expect(latestMusicLyricProposal(messages, true, 3000)).toBeNull();
    expect(latestMusicLyricProposal(messages, false, 3000)).toEqual({ messageId: 'a2', lyrics: 'Latest proposal' });
    expect(latestMusicLyricProposal([...messages, { id: 'a3', role: 'assistant', content: 'No markers' }], false, 3000)).toBeNull();
    expect(latestMusicLyricProposal([...messages.slice(0, 2), { id: 'a2', role: 'assistant', status: 'canceled', content: latest }], false, 3000)).toBeNull();
    expect(latestMusicLyricProposal([...messages, { id: 'u3', role: 'user', content: 'One more change' }], false, 3000)).toBeNull();
    expect(latestServerMusicLyricProposal(messages, false, 3000, new Set(['a1']))).toBeNull();
    expect(latestServerMusicLyricProposal(messages, false, 3000, new Set(['a1', 'a2']))).toEqual({ messageId: 'a2', lyrics: 'Latest proposal' });
});

test('Music review is explicit and rejects changed drafts or active-model limits', () => {
    const token = staged();
    selectMusicLyricPersona(token, 'persona-one', NOW);
    bindMusicLyricThread(token, 'persona-one', 'thread-one', NOW);
    const reply = `${MUSIC_LYRIC_BEGIN}\nNew line\n${MUSIC_LYRIC_END}`;
    expect(stageMusicLyricProposal(token, 'thread-two', 'a1', reply, NOW)).toBe(false);
    expect(stageMusicLyricProposal(token, 'thread-one', 'a1', reply, NOW)).toBe(true);
    expect(consumeMusicLyricReview(token, { ...draft, sourceLyrics: 'Changed elsewhere' }, NOW)).toEqual({ ok: false, reason: 'stale' });

    const second = staged();
    selectMusicLyricPersona(second, 'persona-one', NOW);
    bindMusicLyricThread(second, 'persona-one', 'thread-one', NOW);
    stageMusicLyricProposal(second, 'thread-one', 'a2', reply, NOW);
    expect(consumeMusicLyricReview(second, { ...draft, lyricLimit: 3 }, NOW)).toEqual({ ok: false, reason: 'over_length' });
});

test('account change clears the selection, thread and proposal', async () => {
    const token = staged();
    selectMusicLyricPersona(token, 'persona-one', NOW);
    bindMusicLyricThread(token, 'persona-one', 'thread-one', NOW);
    await bindCacheUser('another-user');
    expect(isMusicLyricHandoff(token, NOW)).toBe(false);
    expect(musicLyricChatSeed(token, 'thread-one', NOW)).toBeUndefined();
});

test('the one-hour window refreshes at binding but expired proposal staging fails', () => {
    const token = staged();
    const almostExpired = NOW + MUSIC_LYRIC_HANDOFF_TTL_MS - 1;
    expect(selectMusicLyricPersona(token, 'persona-one', almostExpired)).toBe(true);
    expect(bindMusicLyricThread(token, 'persona-one', 'thread-one', almostExpired)).toBe(true);
    expect(musicLyricProposalLimit(token, 'thread-one', almostExpired + MUSIC_LYRIC_HANDOFF_TTL_MS - 1)).toBe(3000);
    const reply = `${MUSIC_LYRIC_BEGIN}\nNew line\n${MUSIC_LYRIC_END}`;
    expect(stageMusicLyricProposal(token, 'thread-one', 'a1', reply, almostExpired + MUSIC_LYRIC_HANDOFF_TTL_MS + 1)).toBe(false);
    expect(isMusicLyricHandoff(token, almostExpired + MUSIC_LYRIC_HANDOFF_TTL_MS + 1)).toBe(false);
});
test('missing or already-consumed tokens cannot return a second proposal', () => {
    expect(consumeMusicLyricReview('missing', draft, NOW)).toEqual({ ok: false, reason: 'missing' });
    const token = staged();
    selectMusicLyricPersona(token, 'persona-one', NOW); bindMusicLyricThread(token, 'persona-one', 'thread-one', NOW);
    stageMusicLyricProposal(token, 'thread-one', 'a1', `${MUSIC_LYRIC_BEGIN}\nNew\n${MUSIC_LYRIC_END}`, NOW);
    expect(consumeMusicLyricReview(token, draft, NOW)).toEqual({ ok: true, lyrics: 'New' });
    expect(consumeMusicLyricReview(token, draft, NOW)).toEqual({ ok: false, reason: 'missing' });
});

describe('selected-lines mode (gap 4)', () => {
    const source = '[Verse]\nOld line\nKeep this line';
    const selection = { start: 8, end: 16 }; // "Old line"
    const reply = (body: string) => `Sure.\n${MUSIC_REPLACEMENT_START}\n${body}\n${MUSIC_REPLACEMENT_END}\nThanks.`;
    function stagedSelection() {
        const token = stageMusicLyricHandoff({ ...draft, sourceLyrics: source, request: 'Brighter', selection }, NOW)!;
        expect(token).toBeTruthy();
        expect(selectMusicLyricPersona(token, 'p', NOW)).toBe(true);
        expect(bindMusicLyricThread(token, 'p', 'thread', NOW)).toBe(true);
        return token;
    }
    test('Chat gets the web selection prompt as an unsent draft and only the selected range is replaced', () => {
        const token = stagedSelection();
        expect(musicLyricChatSeed(token, 'thread', NOW)).toBe(buildMusicLyricSelectionPrompt({ lyrics: source, selectionStart: 8, selectionEnd: 16, request: 'Brighter' }));
        expect(musicLyricProposalMode(token, 'thread', NOW)).toBe('selection');
        expect(stageMusicLyricProposal(token, 'thread', 'm1', reply('Bright new line'), NOW)).toBe(true);
        expect(consumeMusicLyricReview(token, { ...draft, sourceLyrics: source }, NOW))
            .toEqual({ ok: true, lyrics: '[Verse]\nBright new line\nKeep this line' });
    });
    test('a reply with no block, two blocks or whole-lyrics markers is not offered', () => {
        const token = stagedSelection();
        expect(stageMusicLyricProposal(token, 'thread', 'm1', 'No markers here', NOW)).toBe(false);
        expect(stageMusicLyricProposal(token, 'thread', 'm1', `${reply('One')}\n${reply('Two')}`, NOW)).toBe(false);
        expect(stageMusicLyricProposal(token, 'thread', 'm1', `${MUSIC_LYRIC_BEGIN}\nWhole\n${MUSIC_LYRIC_END}`, NOW)).toBe(false);
        const messages = [{ id: 'm1', role: 'assistant', content: reply('Line'), status: 'complete' as const }];
        expect(latestServerMusicLyricProposal(messages, false, 3000, new Set(['m1']), 'selection')).toEqual({ messageId: 'm1', lyrics: 'Line' });
        expect(latestServerMusicLyricProposal(messages, false, 3000, new Set(['m1']))).toBeNull();
    });
    test('changed lyrics or a moved draft revision are refused', () => {
        const changed = stagedSelection();
        stageMusicLyricProposal(changed, 'thread', 'm1', reply('New'), NOW);
        expect(consumeMusicLyricReview(changed, { ...draft, sourceLyrics: `${source}!` }, NOW)).toEqual({ ok: false, reason: 'stale' });
        const moved = stagedSelection();
        stageMusicLyricProposal(moved, 'thread', 'm1', reply('New'), NOW);
        expect(consumeMusicLyricReview(moved, { ...draft, sourceLyrics: source, draftRevision: 4 }, NOW)).toEqual({ ok: false, reason: 'stale' });
        const long = stagedSelection();
        stageMusicLyricProposal(long, 'thread', 'm1', reply('x'.repeat(40)), NOW);
        expect(consumeMusicLyricReview(long, { ...draft, sourceLyrics: source, lyricLimit: 30 }, NOW)).toEqual({ ok: false, reason: 'over_length' });
    });
    // The reply is trimmed, so the selection's own closing line breaks must come from the source lyrics.
    const replace = (lyrics: string, selected: string, body: string, lyricLimit = 3000) => {
        const start = lyrics.indexOf(selected), input = { ...draft, sourceLyrics: lyrics, lyricLimit };
        const token = stageMusicLyricHandoff({ ...input, lyricLimit: 3000, request: 'x', selection: { start, end: start + selected.length } }, NOW)!;
        selectMusicLyricPersona(token, 'p', NOW); bindMusicLyricThread(token, 'p', 'thread', NOW);
        expect(stageMusicLyricProposal(token, 'thread', 'm1', reply(body), NOW)).toBe(true);
        return consumeMusicLyricReview(token, input, NOW);
    };
    test.each([
        ['without a trailing line break', 'One\nTwo\nThree', 'Two', 'New', 'One\nNew\nThree'],
        ['with one', 'One\nTwo\nThree', 'Two\n', 'New', 'One\nNew\nThree'],
        ['with one, when the reply ends with breaks too', 'One\nTwo\nThree', 'Two\n', 'New\n\n', 'One\nNew\nThree'],
        ['with a blank line before the next verse', 'One\nTwo\n\nThree', 'Two\n\n', 'New\nNewer', 'One\nNew\nNewer\n\nThree'],
        ['with a break and the next line\'s indent', 'One\nTwo\n  Three', 'Two\n  ', 'New', 'One\nNew\n  Three'],
        ['at the end of the lyrics, without one', 'One\nTwo', 'Two', 'New', 'One\nNew'],
        ['at the end of the lyrics, with one', 'One\nTwo\n', 'Two\n', 'New', 'One\nNew\n'],
        ['that starts with a line break', 'One\nTwo\nThree', '\nTwo', 'New', 'One\nNew\nThree'],
        ['that starts with a blank line and ends with a break', 'One\n\nTwo\nThree', '\n\nTwo\n', '\nNew', 'One\n\nNew\nThree'],
    ])('a selection %s keeps exactly its own line breaks', (_name, lyrics, selected, body, expected) => {
        expect(replace(lyrics, selected, body)).toEqual({ ok: true, lyrics: expected });
    });
    test.each([
        ['inside a line, with the spaces around it', 'hello big world', ' big ', 'small', 'hello small world'],
        ['with the next line\'s indent only', 'One\n  Two', '  Two', 'New', 'One\n  New'],
        ['with Windows line breaks', 'One\r\nTwo\r\nThree', 'Two\r\n', 'New', 'One\r\nNew\r\nThree'],
    ])('a selection %s keeps its own edges', (_name, lyrics, selected, body, expected) => {
        expect(replace(lyrics, selected, body)).toEqual({ ok: true, lyrics: expected });
    });
    // Chat gets the first 3,000 characters, counted with plain line breaks; Suno lyrics may be longer.
    test.each([['plain', '\n'], ['Windows', '\r\n']])('a selection goes to Chat whole or not at all (%s line breaks)', (_name, br) => {
        const line = 'x'.repeat(98), lines = Array.from({ length: 45 }, (_, i) => `${line}${String.fromCharCode(65 + i % 26)}`);
        const lyrics = lines.join(br), at = (n: number) => lines.slice(0, n).join(br).length + (n ? br.length : 0);
        const stage = (start: number, end: number) => stageMusicLyricHandoff({ ...draft, sourceLyrics: lyrics, lyricLimit: 5000, request: 'x', selection: { start, end } }, NOW);
        const sent = (token: string) => { selectMusicLyricPersona(token, 'p', NOW); bindMusicLyricThread(token, 'p', 'thread', NOW);
            return musicLyricChatSeed(token, 'thread', NOW)!.split('\nEND SELECTED RANGE')[0].split('SELECTED RANGE\n')[1]; };
        // Thirty lines of 100 with their line break: the last of them ends exactly at 3,000.
        const token = stage(at(28), at(30))!;
        expect(sent(token)).toBe(`${lines[28]}\n${lines[29]}\n`);
        expect(stageMusicLyricProposal(token, 'thread', 'm1', reply('New'), NOW)).toBe(true);
        expect(consumeMusicLyricReview(token, { ...draft, sourceLyrics: lyrics, lyricLimit: 5000 }, NOW))
            .toEqual({ ok: true, lyrics: `${lyrics.slice(0, at(28))}New${br}${lyrics.slice(at(30))}` });
        expect(musicLyricSelectionFits(lyrics, { start: at(28), end: at(30) })).toBe(true);
        for (const [start, end] of [[at(28), at(30) + 1], [at(29), at(32)], [at(30), at(31)], [at(40), lyrics.length]]) {
            expect(stage(start, end)).toBeNull(); expect(musicLyricSelectionFits(lyrics, { start, end })).toBe(false);
        }
    });
    test('the kept line break counts towards the length limit', () => {
        expect(replace('One\nTwo\nSix', 'Two\n', 'Seven', 13)).toEqual({ ok: true, lyrics: 'One\nSeven\nSix' });
        expect(replace('One\nTwo\nSix', 'Two\n', 'Seven', 12)).toEqual({ ok: false, reason: 'over_length' });
    });
    test('an empty, blank or out-of-range selection, or replacement markers in the lyrics, cannot be staged', () => {
        for (const bad of [{ start: 3, end: 3 }, { start: 7, end: 8 }, { start: 0, end: 99 }, { start: -1, end: 2 }, { start: 1.5, end: 4 }]) {
            expect(stageMusicLyricHandoff({ ...draft, sourceLyrics: source, request: 'x', selection: bad }, NOW)).toBeNull();
        }
        expect(stageMusicLyricHandoff({ ...draft, sourceLyrics: `${MUSIC_REPLACEMENT_START}\nOld`, request: 'x', selection: { start: 0, end: 5 } }, NOW)).toBeNull();
        expect(stageMusicLyricHandoff({ ...draft, request: `x\n${MUSIC_REPLACEMENT_END}` }, NOW)).toBeNull();
    });
    test('whole-lyrics mode is unchanged', () => {
        const token = staged();
        selectMusicLyricPersona(token, 'p', NOW); bindMusicLyricThread(token, 'p', 't', NOW);
        expect(musicLyricProposalMode(token, 't', NOW)).toBe('lyrics');
        expect(musicLyricChatSeed(token, 't', NOW)).toContain('Return the complete proposed lyrics');
        expect(parseMusicLyricProposal(reply('Line'), 3000)).toBe('');
        expect(stageMusicLyricProposal(token, 't', 'm', `${MUSIC_LYRIC_BEGIN}\nAll new\n${MUSIC_LYRIC_END}`, NOW)).toBe(true);
        expect(consumeMusicLyricReview(token, draft, NOW)).toEqual({ ok: true, lyrics: 'All new' });
    });
});
