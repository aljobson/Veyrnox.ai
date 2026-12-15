// Which replies are known to be made without a chosen skill (ADR-0073 amendment 1): the send hook, run for real, says so for its own reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { A, TEXT, cutBeforeText, refused, reply, run, stopAfterText, toB } from './chatSendFlow.harness.mjs';
import { hasNoSkill, skillInstructions, SKILLS } from '../app/veyrnox/_lib/studioSkills.js';

const SKILL = skillInstructions(SKILLS[0], [{ id: 'picture-one', name: 'Picture One', kind: 'image', credits: 5, media: {} }]);
const plain = { ...A, system_prompt: 'Answer briefly.' };
const saved = [{ id: 'u1', role: 'user', content: TEXT }, { id: 'r1', role: 'assistant', content: 'A lamp' }];

test('only saved instructions without a skill count as no skill; what is not known does not', () => {
    assert.deepEqual(['', 'Answer briefly.', SKILL, undefined, null].map(hasNoSkill), [true, true, false, false, false]);
    for (const skill of SKILLS) assert.equal(hasNoSkill(skillInstructions(skill, [])), false, skill.id);
});

test('a reply in a chat without a skill is noted by the id it was saved under, and while it arrives', async () => {
    const { log } = await run({ active: plain, turn: reply() });
    assert.deepEqual(log.noSkill, [['chat-a', 'm1']]);
    assert.ok(log.flagged.length && log.flagged.every((x) => x === true));
});

test('a reply in a chat with a skill, or whose instructions are not known, is not noted', async () => {
    for (const active of [{ ...A, system_prompt: SKILL }, A]) {
        const { log } = await run({ active, turn: reply(), savedMessages: saved });
        assert.deepEqual(log.noSkill, []);
        assert.ok(log.flagged.length && log.flagged.every((x) => x === false));
    }
});

test('a new chat is judged by what the server saved for it', async () => {
    const noted = async (args) => (await run({ turn: reply(), made: { system_prompt: '' }, ...args })).log.noSkill;
    assert.deepEqual(await noted({}), [['made', 'm1']]);
    assert.deepEqual(await noted({ instr: SKILL, patchThread: async (id, body) => ({ thread: { id, ...body } }) }), []);
    assert.deepEqual(await noted({ instr: SKILL, patchThread: async () => { throw new Error('offline'); } }), [['made', 'm1']], 'the skill was not saved, so the reply was made without it');
    assert.deepEqual(await noted({ made: {} }), [], 'the server did not say');
});

test('a reply that was stopped or cut off is noted when the chat is read again, and only this send\'s own', async () => {
    for (const turn of [stopAfterText(), cutBeforeText()]) {
        const older = [{ id: 'u0', role: 'user', content: TEXT }, { id: 'r0', role: 'assistant', content: 'Older' }];
        const args = { active: plain, turn, settle: 'saved', shown: ['u0', 'r0'] };
        assert.deepEqual((await run({ ...args, savedMessages: [...older, ...saved] })).log.noSkill, [['chat-a', 'r1']]);
        assert.deepEqual((await run({ ...args, savedMessages: older })).log.noSkill, []);
    }
});

test('the person is in another chat when it ends: the reply is noted under its own chat; after another account signed in it is not', async () => {
    assert.deepEqual((await run({ active: plain, turn: reply(toB) })).log.noSkill, [['chat-a', 'm1']]);
    assert.deepEqual((await run({ active: plain, turn: reply((person) => person.switchesAccount('user-b')) })).log.noSkill, []);
    assert.deepEqual((await run({ active: plain, turn: refused(new Error('no')) })).log.noSkill, []);
});

test('the screen reads the stored notes when a chat is opened, before its messages show', () => {
    const screen = readFileSync(new URL('../app/veyrnox/_components/chat/ChatWorkspace.js', import.meta.url), 'utf8');
    assert.match(screen, /const rulesOf = \(m\) => replyRules\(messages, m, m\.withoutSkill === true \|\| noSkillIds\.has\(m\.id\)\);/);
    assert.match(screen, /onRead\?\.\(r\.messages\); addNoSkillIds\(readNoSkill\(store\(\), getStoredUserId\(\), id\)\);\n/);
    assert.match(screen, /const noteNoSkill = \(chatId, replyId\) => \{ keepNoSkill\(store\(\), getStoredUserId\(\), chatId, replyId\); addNoSkillIds\(\[replyId\]\); \};/);
});
