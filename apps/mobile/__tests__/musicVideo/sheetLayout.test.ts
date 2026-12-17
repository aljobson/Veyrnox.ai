import { keyboardTarget, pageSheetOffset, type SheetFocus } from '../../src/components/KeyboardFocusContext';

test.each([[874, 812, 62], [667, 647, 20], [667, 0, 0]])('sheet height %i / %i reveals the entire focused group', (height, sheetHeight, extra) => {
    const field = {} as Parameters<typeof keyboardTarget>[1];
    const group = {} as typeof field;
    const sheet: SheetFocus = { offset: pageSheetOffset(height, sheetHeight), target: () => group, focus: jest.fn() };
    const [target, origin] = keyboardTarget(sheet, field, 120);
    expect(target).toBe(group);
    expect(origin).toBe(120 + extra);
    expect(keyboardTarget(null, field, 120)[0]).toBe(field);
    expect(keyboardTarget(null, field, 120)[1]).toBe(120);
});
