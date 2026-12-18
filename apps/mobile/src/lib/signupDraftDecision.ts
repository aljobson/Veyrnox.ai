import { keepSongIdea, readSongIdea } from './music/songIdea';
import { Alert } from 'react-native';
import type { ApiClient } from './api';
import { appCache } from './appCache';
import { POLICIES, type CheckedRead } from './cache';
import { draftIsEmpty, parseDraft, type CreateDraft } from './createOptions';
import { fetchLibrarySync, fromSharedDraft, type LibrarySync } from './librarySync';
import { t } from './i18n';
import { protectedPhone, releaseSignupConflict } from './createDraftStore';
import { boundedSignupRead, captureSignupDecision, captureSignupDraftRevision, claimSignupRecord, discardKeptWords, holdSignupDecision, resolveSignupRecord, settleSignupDecision, signupDecisionSettled } from './signupDraft';

// Route changes/foreground passes share this decision. Its lifetime follows the session, not a route effect.
let activeDecision: { current: () => boolean; launch: () => boolean } | null = null;
const READ_TIMEOUT_MS = 2000;
function nonempty(value: unknown): CreateDraft | null {
    if (!value || typeof value !== 'object' || !('modelId' in value) || typeof value.modelId !== 'string') return null;
    const draft = parseDraft(value, value.modelId);
    return draft && !draftIsEmpty(draft) ? draft : null;
}
const excerpt = (prompt: string): string => {
    const chars = Array.from(prompt.replace(/\s+/g, ' ').trim());
    return chars.length > 80 ? chars.slice(0, 79).join('') + '…' : chars.join('');
};

async function runDecision(userId: string, api: Pick<ApiClient, 'request'>, current: () => boolean, open: (modelId: string) => void): Promise<void> {
    if (signupDecisionSettled(userId) || (activeDecision?.current() && activeDecision.launch()) || !current()) return;
    const revision = captureSignupDraftRevision();
    const token = { current: () => revision() && current(), launch: captureSignupDecision() };
    activeDecision = token;
    const valid = () => activeDecision === token && token.current();
    const unreadable = (keepHold = false) => {
        if (!valid()) return;
        if (keepHold) holdSignupDecision(userId);
        else { settleSignupDecision(userId); activeDecision = null; }
        Alert.alert(t('tryCreate.draftUnreadableTitle'), t('tryCreate.draftUnreadableBody'));
    };
    try {
        const draft = await boundedSignupRead(claimSignupRecord(userId, valid), undefined, READ_TIMEOUT_MS);
        if (!valid()) return;
        if (draft === undefined) { unreadable(true); return; }
        if (draft === null) { settleSignupDecision(userId); activeDecision = null; return; }
        if (draft.kind === 'song') {
            const old = await boundedSignupRead(readSongIdea(userId), undefined, READ_TIMEOUT_MS);
            if (old === undefined) { unreadable(true); return; }
            let chosen = false;
            const chooseSong = async (useNew: boolean) => {
                if (chosen || !valid()) return;
                chosen = true;
                if (useNew && !await keepSongIdea(userId, draft.prompt, draft.modelId)) { unreadable(true); return; }
                if (!valid() || !await resolveSignupRecord(userId, false, valid) || !valid()) { unreadable(true); return; }
                if (!useNew) discardKeptWords(userId);
                settleSignupDecision(userId);
                activeDecision = null;
                open(draft.modelId);
            };
            if (!valid()) return;
            if (!old || (old.prompt === draft.prompt && old.modelId === draft.modelId)) { await chooseSong(true); return; }
            const keep = () => { void chooseSong(false); };
            Alert.alert(t('tryCreate.draftChoiceTitle'), t('tryCreate.draftChoiceBody', { saved: excerpt(old.prompt), fresh: excerpt(draft.prompt) }), [
                { text: t('tryCreate.keepSaved'), style: 'cancel', onPress: keep },
                { text: t('tryCreate.useNew'), onPress: () => { void chooseSong(true); } },
            ], { cancelable: true, onDismiss: keep });
            return;
        }
        const [phone, account] = await Promise.all([
            boundedSignupRead<CheckedRead>(Promise.resolve().then(() => appCache.readChecked?.(POLICIES.createDraft, userId) ?? { state: 'error' } as CheckedRead), { state: 'error' }, READ_TIMEOUT_MS),
            boundedSignupRead<LibrarySync>(fetchLibrarySync(api), { kind: 'unavailable' }, READ_TIMEOUT_MS),
        ]);
        if (!valid()) return;
        // Even an identical readable copy cannot establish what the unreadable copy contains.
        if (phone.state === 'error' || (account.kind === 'unavailable' && !account.off)) { unreadable(); return; }
        const local = phone.state === 'present' && !protectedPhone(phone.value) ? nonempty(phone.value) : null;
        const accountPresent = account.kind === 'ok' && (account.draftPresent ?? account.draft != null);
        const accountDraft = account.kind === 'ok' && account.draft && typeof account.draft === 'object' && 'modelId' in account.draft && typeof account.draft.modelId === 'string'
            ? fromSharedDraft(account.draft, account.draft.modelId) : null;
        if (accountPresent && !accountDraft) { unreadable(); return; }
        const cloud = accountDraft && !draftIsEmpty(accountDraft) ? accountDraft : null;
        const saved = [local, cloud].filter((value): value is CreateDraft => value !== null);
        let chosen = false;
        const finish = async (useNew: boolean, navigate: boolean, same = false) => {
            if (chosen || !valid()) return;
            chosen = true;
            try {
                const resolved = await boundedSignupRead(resolveSignupRecord(userId, useNew, valid, account.kind === 'ok' ? account.draftRevision : undefined), false, READ_TIMEOUT_MS);
                if (!valid()) return;
                if (resolved && !useNew && !same) discardKeptWords(userId);
                if (!resolved) { unreadable(); return; }
                if (!await boundedSignupRead(releaseSignupConflict(userId, valid, useNew), false, READ_TIMEOUT_MS)) { unreadable(); return; }
                settleSignupDecision(userId);
                activeDecision = null;
                if (navigate && token.current()) open(draft.modelId);
            } catch { unreadable(); } finally { if (activeDecision === token && !token.current()) activeDecision = null; }
        };
        if (!saved.length) { await finish(true, true); return; }
        if (saved.every(value => value.modelId === draft.modelId && value.prompt === draft.prompt)) { await finish(false, true, true); return; }
        const localAt = phone.state === 'present' ? phone.savedAt ?? 0 : 0;
        const cloudAt = account.kind === 'ok' ? account.draftUpdatedAt ?? 0 : 0;
        const shown = cloud && (!local || cloudAt > localAt) ? cloud : local!;
        const choose = (useNew: boolean) => {
            void finish(useNew, useNew).catch(() => { if (activeDecision === token) activeDecision = null; });
        };
        const keep = () => choose(false);
        Alert.alert(t('tryCreate.draftChoiceTitle'), t('tryCreate.draftChoiceBody', { saved: excerpt(shown.prompt), fresh: excerpt(draft.prompt) }), [
            { text: t('tryCreate.keepSaved'), style: 'cancel', onPress: keep },
            { text: t('tryCreate.useNew'), onPress: () => choose(true) },
        ], { cancelable: true, onDismiss: keep });
    } catch { unreadable(); }
    finally { if (activeDecision === token && !token.current()) activeDecision = null; }
}

export async function decideSignupDraft(userId: string, api: Pick<ApiClient, 'request'>, current: () => boolean, open: (modelId: string) => void): Promise<void> {
    try { await runDecision(userId, api, current, open); }
    catch { activeDecision = null; }
}
