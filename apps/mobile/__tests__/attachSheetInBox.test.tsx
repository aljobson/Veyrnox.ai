import { act, createRef } from 'react';
import * as RN from 'react-native';
import { createRoot } from 'test-renderer';
import { AttachSheet } from '../src/components/create/AttachSheet';

void [RN.View, RN.Text];
const SHEET_TOP = 200, BOX_TOP = 340, MARGIN = 56;

test.each([['on its own', undefined, SHEET_TOP - MARGIN], ['inside the Create box, below a banner', BOX_TOP, BOX_TOP + SHEET_TOP - MARGIN]])('opening the attach panel %s scrolls to where it is', async (_name, boxTop, expected) => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const frames: (() => void)[] = [];
    jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(run => { frames.push(() => run(0)); return frames.length; });
    const scrollTo = jest.fn(), scroll = createRef<any>(); (scroll as any).current = { scrollTo };
    const within = boxTop === undefined ? undefined : { current: boxTop };
    const root = createRoot();
    await act(async () => root.render(<AttachSheet visible selected={null} onClose={() => {}} items={[]} scroll={scroll} within={within}>{null}</AttachSheet>));
    const panel = root.container.queryAll(n => n.props.testID === 'create-attach-panel')[0];
    await act(async () => panel.props.onLayout({ nativeEvent: { layout: { x: 0, y: SHEET_TOP, width: 1, height: 1 } } }));
    frames.forEach(run => run());
    expect(scrollTo).toHaveBeenLastCalledWith({ y: expected, animated: false });
    await act(async () => root.unmount()); jest.restoreAllMocks();
});
