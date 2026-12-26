import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot } from 'test-renderer';
import { GeneratedChip } from '../src/components/library/GeneratedChip';
import { AppearanceContext } from '../src/components/ui/AppearanceContext';
import { t } from '../src/lib/i18n';
import { getAppearance, tokensForScheme } from '../src/theme';

test.each(['light', 'dark'] as const)('the AI label is light words on a dark pill in the %s theme', async theme => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot();
    await act(async () => root.render(<AppearanceContext.Provider value={{ ...getAppearance(), theme }}><GeneratedChip /></AppearanceContext.Provider>));
    const words = root.container.queryAll(n => n.children.includes(t('libraryCreate.generated')))[0];
    expect(StyleSheet.flatten(words.props.style).color).toBe(tokensForScheme(theme).onMedia);
    expect(StyleSheet.flatten(words.parent!.props.style).backgroundColor).toBe(tokensForScheme(theme).mediaShade);
    await act(async () => root.unmount());
});
