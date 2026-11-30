import { Alert } from 'react-native';
import type { ApiClient } from './api';
import { appCache } from './appCache';
import { POLICIES, type CheckedRead } from './cache';
import { draftIsEmpty, parseDraft, type CreateDraft } from './createOptions';
import { fetchLibrarySync, fromSharedDraft, type LibrarySync } from './librarySync';
import { t } from './i18n';
import { boundedSignupRead, captureSignupDraftRevision, claimSignupRecord, resolveSignupRecord, settleSignupDecision, signupDecisionSettled } from './signupDraft';

// Route changes/foreground passes share this decision. Its lifetime follows the session, not a route effect.
let activeDecision: { current: () => boolean } | null = null;
const READ_TIMEOUT_MS = 2000;
function nonempty(value: unknown, shared = false): CreateDraft | null {
    if (!value || typeof value !== 'object' || !('modelId' in value) || typeof value.modelId !== 'string') return null;
    const draft = shared ? fromSharedDraft(value, value.modelId) : parseDraft(value, value.modelId);
    return draft && !draftIsEmpty(draft) ? draft : null;
}
const excerpt = (prompt: string): string => {
    const chars = Array.from(prompt.replace(/\s+/g, ' ').trim());
    return chars.length > 80 ? chars.slice(0, 79).join('') + '…' : chars.join('');
};

export async function decideSignupDraft(userId: string, api: Pick<ApiClient, 'request'>, current: () => boolean, open: (modelId: string) => void): Promise<void> {
    if (signupDecisionSettled(userId) || activeDecision?.current() || !current()) return;
    const revision = captureSignupDraftRevision();
    const token = { current: () => revision() && current() };
    activeDecision = token;
    const valid = () => activeDecision === token && token.current();
    const unreadable = () => {
        if (!valid()) return;
        settleSignupDecision(userId);
        activeDecision = null;
        Alert.alert(t('tryCreate.draftUnreadableTitle'), t('tryCreate.draftUnreadableBody'));
    };
    const draft = await boundedSignupRead(claimSignupRecord(userId, valid), null, READ_TIMEOUT_MS);
    if (!valid()) return;
    if (!draft) { unreadable(); return; }
    const [phone, account] = await Promise.all([
        boundedSignupRead<CheckedRead>(appCache.readChecked!(POLICIES.createDraft, userId), { state: 'error' }, READ_TIMEOUT_MS),
        boundedSignupRead<LibrarySync>(fetchLibrarySync(api), { kind: 'unavailable' }, READ_TIMEOUT_MS),
    ]);
    if (!valid()) return;
    // Even an identical readable copy cannot establish what the unreadable copy contains.
    if (phone.state === 'error' || (account.kind === 'unavailable' && !account.off)) { unreadable(); return; }
    const local = phone.state === 'present' ? nonempty(phone.value) : null;
    const cloud = account.kind === 'ok' ? nonempty(account.draft, true) : null;
    const saved = [local, cloud].filter((value): value is CreateDraft => value !== null);
    let chosen = false;
    const finish = async (useNew: boolean, navigate: boolean) => {
        if (chosen || !valid()) return;
        chosen = true;
        const resolved = await boundedSignupRead(resolveSignupRecord(userId, useNew, valid), false, READ_TIMEOUT_MS);
        if (!valid()) return;
        if (!resolved) { unreadable(); return; }
        settleSignupDecision(userId);
        activeDecision = null;
        if (navigate && token.current()) open(draft.modelId);
    };
    if (!saved.length) { await finish(true, true); return; }
    if (saved.every(value => value.modelId === draft.modelId && value.prompt === draft.prompt)) { await finish(false, true); return; }
    const localAt = phone.state === 'present' ? phone.savedAt ?? 0 : 0;
    const cloudAt = account.kind === 'ok' ? account.draftUpdatedAt ?? 0 : 0;
    const shown = cloud && (!local || cloudAt > localAt) ? cloud : local!;
    const keep = () => { void finish(false, false); };
    Alert.alert(t('tryCreate.draftChoiceTitle'), t('tryCreate.draftChoiceBody', { saved: excerpt(shown.prompt), fresh: excerpt(draft.prompt) }), [
        { text: t('tryCreate.keepSaved'), style: 'cancel', onPress: keep },
        { text: t('tryCreate.useNew'), onPress: () => { void finish(true, true); } },
    ], { cancelable: true, onDismiss: keep });
}
