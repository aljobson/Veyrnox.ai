import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { BeatInstrumentLibrary } from '../src/components/beats/BeatInstrumentLibrary';
import { t } from '../src/lib/i18n';
import { closeButtons, tapHeight } from './helpers/editorSheets';

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('the X of the instrument library stays in view above the list and closes the sheet', async () => {
    const onClose = jest.fn();
    await act(async () => root.render(<BeatInstrumentLibrary apply={() => true} onClose={onClose} />));
    const { fixed, scrolling } = closeButtons(root.container, t('beatPiano.library.close'));
    expect(scrolling).toHaveLength(0); expect(fixed).toHaveLength(1);
    const size = tapHeight(fixed[0]);
    expect(size.width).toBeGreaterThanOrEqual(44); expect(size.height).toBeGreaterThanOrEqual(44);
    await act(async () => fixed[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onClose).toHaveBeenCalledTimes(1);
});
