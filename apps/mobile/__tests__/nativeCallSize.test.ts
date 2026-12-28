import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const modules = resolve(__dirname, '../modules');
const swift = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? swift(join(folder, entry.name)) : entry.name.endsWith('.swift') ? [join(folder, entry.name)] : []);

/** The text between a bracket at `open` and its partner. */
function inside(source: string, open: number): string {
    const partner: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>' }, stack: string[] = [];
    for (let at = open; at < source.length; at += 1) {
        const char = source[at];
        if (partner[char]) stack.push(partner[char]);
        else if (char === stack.at(-1) && !(char === '>' && source[at - 1] === '-')) { stack.pop(); if (!stack.length) return source.slice(open + 1, at); }
    }
    throw Error('unbalanced brackets');
}
/** The values in a Swift closure's own list. The promise and a view or class owner are values too. */
function values(list: string): number {
    if (!list.trim()) return 0;
    let depth = 0, count = 1;
    for (const [at, char] of [...list].entries()) {
        if ('([{<'.includes(char)) depth += 1;
        else if (')]}'.includes(char) || char === '>' && list[at - 1] !== '-') depth -= 1;
        else if (char === ',' && depth === 0) count += 1;
    }
    return count;
}
type Call = { file: string; name: string; count: number };
function calls(source: string, file: string): Call[] {
    const clean = source.replace(/^\s*\/\/.*$/gm, '');
    return [...clean.matchAll(/\b(?:Static)?(?:Async)?Function\(\s*"([^"]+)"|\bConstructor\b/g)].map(match => {
        const name = match[1] ?? 'Constructor', rest = match.index + match[0].length,
            brace = rest + (clean.slice(rest).match(match[1] ? /^\s*\)\s*/ : /^\s*/)?.[0].length ?? 0);
        // A form this test cannot count must fail, not pass unseen.
        if (clean[brace] !== '{') throw Error(`${file} ${name}: write the function as a closure, so its values can be counted`);
        const first = brace + 1 + clean.slice(brace + 1).search(/\S/);
        const attributes = clean.slice(first).match(/^(?:@\w+\s+|\[[^\]]*\]\s*)*/)![0].length, start = first + attributes;
        if (clean[start] === '(') {
            const list = inside(clean, start), after = clean.slice(start + list.length + 2);
            if (/^\s*(?:async\s*)?(?:throws\s*)?(?:->[^\n{}]*?)?\bin\b/.test(after)) return { file, name, count: values(list) };
        }
        const bare = clean.slice(start).match(/^([\w\s,]+?)\s+in\b/);
        return { file, name, count: bare ? values(bare[1]) : 0 };
    });
}
const limit = () => {
    const source = readFileSync(resolve(__dirname, '../node_modules/expo-modules-core/ios/ExpoModulesCore/Core/Conversions.swift'), 'utf8');
    const body = inside(source, source.indexOf('{', source.indexOf('static func toTuple')));
    return Math.max(...[...body.matchAll(/case (\d+):/g)].map(match => Number(match[1])));
};

test('the installed Expo library still takes at most 10 values in one call', () => { expect(limit()).toBe(10); });

test('no function of our own phone modules takes more values than Expo accepts', () => {
    const found = swift(modules).flatMap(path => calls(readFileSync(path, 'utf8'), path.slice(modules.length + 1)));
    expect(found.length).toBeGreaterThan(30);
    for (const name of ['renderFrame', 'segmentVideo', 'mixAudio', 'transcribePcm', 'capabilities']) expect(found.map(call => call.name)).toContain(name);
    expect(found.find(call => call.name === 'segmentVideo')?.count).toBe(10);
    expect(found.filter(call => call.count > 10)).toEqual([]);
});

test('the counter counts owner, promise and nested types once each', () => {
    const count = (source: string) => calls(source, 'sample').map(call => call.count);
    expect(count('AsyncFunction("a") { (view: Sample, sources: [String: String], done: (Int, Int) -> Void, promise: Promise) in }')).toEqual([4]);
    expect(count('Function("a") { () -> [String: Any] in [:] }')).toEqual([0]);
    expect(count('AsyncFunction("a") { manager.disconnect() }')).toEqual([0]);
    expect(count('Function("a") { first, second in }')).toEqual([2]);
    expect(count('Constructor { (a: Int, b: Map<String, Int>) in }')).toEqual([2]);
    expect(() => count('Function("a", run)')).toThrow();
});
