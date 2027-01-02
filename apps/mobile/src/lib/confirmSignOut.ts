import { Alert } from 'react-native';
import { userDocStorage } from './appCache';
import { hasEditorFiles } from './editorDeviceMedia';
import { t } from './i18n';
import { isSyncChoiceKey } from './projectSyncKeys';

// Settings and download records: losing them costs the person nothing they made. Any other kind of saved document
// counts as work, so a kind added later is warned about until someone lists it here. The Editor's records of its files
// outlive the files, so hasEditorFiles looks for the files instead.
const NOT_WORK = ['editor.export.preferences.', 'editor-asset-packs.', 'editor-server-export.', 'veyrnox.audio.queue.', 'editor-device-media', 'music-order.'];
const isWork = (key: string) => !isSyncChoiceKey(key) && !NOT_WORK.some(prefix => key.startsWith(prefix));

/** What signing out deletes from this phone for good, or undefined when there is nothing to lose. */
export async function phoneOnlyWorkWarning(): Promise<string | undefined> {
    const atRisk = hasEditorFiles() || await userDocStorage.keys().then(keys => keys.some(isWork), () => true);
    return atRisk ? t('account.signOutLoses') : undefined;
}

let asking = false;
export async function confirmSignOut(signOut: () => Promise<void>): Promise<void> {
    if (asking) return;
    asking = true;
    try {
        const warning = await phoneOnlyWorkWarning();
        Alert.alert(t('account.signOutConfirm'), warning, [
            { text: t('acct.cancel'), style: 'cancel' },
            { text: t('public.account.signOut'), style: 'destructive', onPress: () => { void signOut(); } },
        ]);
    } finally { asking = false; }
}
