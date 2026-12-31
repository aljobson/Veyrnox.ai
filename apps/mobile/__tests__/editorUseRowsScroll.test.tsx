import { act } from 'react';
import { ScrollView, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { useRowsScroll } from '../src/components/editor/useRowsScroll';

let root: Root, rows: ReturnType<typeof useRowsScroll>;
function Rows({ take }: { take(value: ReturnType<typeof useRowsScroll>): void }) { const value = useRowsScroll(); take(value); return <ScrollView {...value.props}><View /></ScrollView>; }
const reports = (y: number) => rows.props.onScroll({ nativeEvent: { contentOffset: { y } } } as never);

beforeEach(async () => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); await act(async () => root.render(<Rows take={value => { rows = value; }} />)); });
afterEach(async () => { await act(async () => root.unmount()); });

// The phone reports each scroll a moment later, by when a drag at the edge has already scrolled on.
test('a late report does not put the rows back while a held clip scrolls them', () => {
    reports(20); rows.hold(true); rows.rowsScroll.to(26, false); rows.rowsScroll.to(32, false); reports(26);
    expect(rows.rowsScroll.y()).toBe(32);
    rows.hold(false); reports(40); expect(rows.rowsScroll.y()).toBe(40);
});
test('a finger that scrolls the rows is followed, also after a row was brought into view at once', () => {
    rows.rowsScroll.to(56, false); expect(rows.rowsScroll.y()).toBe(56); reports(30); expect(rows.rowsScroll.y()).toBe(30);
});
test('rows still moving when a clip is touched are followed until the drag scrolls them itself', () => {
    rows.hold(true); reports(12); expect(rows.rowsScroll.y()).toBe(12); rows.rowsScroll.to(18, false); reports(12); expect(rows.rowsScroll.y()).toBe(18);
    rows.hold(true); reports(24); expect(rows.rowsScroll.y()).toBe(24);
});
