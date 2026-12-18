import { ActionSheetIOS, Alert, Platform } from 'react-native';
import { t } from './i18n';

interface ThreadActions {
    pinned: boolean;
    togglePin: () => Promise<void>;
    rename: () => void;
    move: () => void;
}

export function showThreadMenu({ pinned, togglePin, rename, move }: ThreadActions) {
    if (Platform.OS === 'ios') {
        ActionSheetIOS.showActionSheetWithOptions(
            { options: [pinned ? t('chat.unpin') : t('chat.pin'), t('chat.rename'), t('chat.workspace.folder'), t('chat.renameCancel')], cancelButtonIndex: 3 },
            (index) => {
                if (index === 0) void togglePin();
                else if (index === 1) rename();
                else if (index === 2) move();
            },
        );
        return;
    }
    Alert.alert(t('chat.workspace.manage'), undefined, [
        { text: pinned ? t('chat.unpin') : t('chat.pin'), onPress: () => void togglePin() },
        { text: t('chat.rename'), onPress: rename },
        { text: t('chat.workspace.folder'), onPress: move },
        { text: t('chat.renameCancel'), style: 'cancel' },
    ]);
}
