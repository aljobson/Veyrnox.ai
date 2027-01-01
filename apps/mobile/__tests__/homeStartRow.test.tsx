import { act } from 'react';
import * as RN from 'react-native';
import { createRoot } from 'test-renderer';
import { StartOption } from '../src/components/home/StartOption';
import { homeStartRow } from '../src/lib/homeStartRow';
import { ds } from '../src/theme';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Pressable];

const TILES = 3;
const rowWidth = ({ tile, gap }: { tile: number; gap: number }) => TILES * tile + (TILES - 1) * gap;

test.each([['iPhone SE', 320, ds.space.sm], ['iPhone', 390, ds.space.sm], ['iPhone Pro Max', 440, ds.space.sm], ['iPad mini', 744, ds.space.lg], ['iPad 11-inch', 834, ds.space.lg], ['iPad 13-inch', 1024, ds.space.lg], ['iPad 13-inch sideways', 1366, ds.space.lg]])('%s shows all three tiles at once, spread across the whole row', (_name, width, gap) => {
    const row = homeStartRow(width, 1);
    const room = width - 2 * ds.space.gutter;
    expect(row.gap).toBe(gap);
    expect(rowWidth(row)).toBeLessThanOrEqual(room);
    expect(room - rowWidth(row)).toBeLessThan(TILES);
});

test('tiles still grow with the reader\'s text size, up to a limit', () => {
    expect(homeStartRow(390, 1.5).tile).toBe(156);
    expect(homeStartRow(390, 3).tile).toBe(240);
    expect(homeStartRow(744, 2).tile).toBe(Math.floor((744 - 2 * ds.space.gutter - 2 * ds.space.lg) / TILES));
    expect(homeStartRow(390, 0.8)).toEqual(homeStartRow(390, 1));
});

test('a tile is drawn at the width it is given', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot();
    await act(async () => root.render(<StartOption href="/create" hue="mint" icon="sparkle" title={'Create' as never} hint={'Make something' as never} width={184} />));
    const button = root.container.queryAll(n => n.props.accessibilityRole === 'button')[0];
    const widths = root.container.queryAll(n => RN.StyleSheet.flatten(n.props.style)?.width === 184);
    expect(button).toBeDefined();
    expect(widths.length).toBeGreaterThan(0);
    await act(async () => root.unmount());
});
