import { screenSafePadding } from '../src/components/SafeContentScrollView';

declare const require: (id: string) => any;
declare const __dirname: string;

describe('safe content layout', () => {
    const landscape = { top: 0, right: 59, bottom: 21, left: 59 };

    test('stack content protects landscape sides and the home indicator without double-insetting the header', () => {
        expect(screenSafePadding(landscape, 16)).toEqual({
            paddingTop: 16,
            paddingRight: 75,
            paddingBottom: 37,
            paddingLeft: 75,
        });
    });

    test('standalone public content also protects the physical top edge', () => {
        expect(screenSafePadding({ top: 47, right: 0, bottom: 34, left: 0 }, 16, true)).toEqual({
            paddingTop: 63,
            paddingRight: 16,
            paddingBottom: 50,
            paddingLeft: 16,
        });
    });
});

test('a page above the app bar does not add the home indicator space again, and a sheet over the bar keeps it', () => {
    const { readFileSync } = require('fs');
    const read = (file: string): string => readFileSync(require('path').join(__dirname, '..', 'src', 'components', file), 'utf8');
    expect(read('SafeContentScrollView.tsx').match(/const insets = usePageInsets\(\);/g)).toHaveLength(2);
    for (const sheet of ['create/OptionSheet.tsx', 'music/MusicPublication.tsx']) expect(read(sheet)).toContain('<BottomBarHeight.Provider value={0}>');
});
