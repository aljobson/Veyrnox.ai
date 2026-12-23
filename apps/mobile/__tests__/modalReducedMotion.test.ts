import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { modalAnimationType } from '../src/components/ui/modalMotion';

const SRC = join(__dirname, '..', 'src');

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return /\.tsx?$/.test(path) ? [path] : [];
    });
}

test('reduce motion turns a modal entrance off and keeps the requested one otherwise', () => {
    expect(modalAnimationType(true, 'slide')).toBe('none');
    expect(modalAnimationType(true, 'fade')).toBe('none');
    expect(modalAnimationType(false, 'slide')).toBe('slide');
    expect(modalAnimationType(false, 'fade')).toBe('fade');
    expect(modalAnimationType(null, 'slide')).toBe('slide');
});

test('no modal hardcodes its entrance animation, so each one follows the Reduce Motion setting', () => {
    const hardcoded = sourceFiles(SRC)
        .filter((path) => /animationType="(slide|fade)"/.test(readFileSync(path, 'utf8')))
        .map((path) => path.slice(SRC.length + 1));
    expect(hardcoded).toEqual([]);
});
