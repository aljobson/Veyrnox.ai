// Renders the films shown on the first questions, each with its poster, into public/film/.
//
//   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core/index.mjs node scripts/onboarding-films/render.mjs
//
// Options: --film publish-a-video,create-a-video  --out <folder>  --at 1.3,3.6 (stills only, as PNG)
// playwright-core is not a dependency of this repo, on purpose (see the bundler traps in CLAUDE.md).
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TYPES = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.png': 'image/png', '.ttf': 'font/ttf', '.webp': 'image/webp' };

const { values: options } = parseArgs({ options: { out: { type: 'string', default: join(ROOT, 'public/film') }, film: { type: 'string' }, at: { type: 'string' } } });

/** Serves the repo and the extracted frames to the page, so it can import the Editor's own modules. */
async function serve(frames) {
    const server = createServer(async (request, response) => {
        const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
        if (path === '/') { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><canvas></canvas>'); return; }
        const base = path.startsWith('/frames/') ? frames : ROOT, file = resolve(base, '.' + (base === frames ? path.slice('/frames'.length) : path));
        try {
            if (!file.startsWith(resolve(base) + sep)) throw new Error('outside the served folder');
            const body = await readFile(file);
            response.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream'); response.end(body);
        } catch { response.statusCode = 404; response.end(); }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
}

/** Cuts a film's shots into numbered pictures. Returns the addresses of each shot's pictures, in order. */
async function extract(frames, film, shots, fps) {
    return Object.fromEntries(await Promise.all(Object.entries(shots).map(async ([name, { file, from, seconds, still }]) => {
        if (still) return [name, [`/${still}`]];
        const folder = join(frames, film, name);
        await mkdir(folder, { recursive: true });
        await run('ffmpeg', ['-v', 'error', '-ss', String(from), '-i', join(ROOT, file), '-t', String(seconds), '-vf', `fps=${fps}`, '-q:v', '2', join(folder, '%04d.jpg')]);
        return [name, (await readdir(folder)).sort().map(picture => `/frames/${film}/${name}/${picture}`)];
    })));
}

/** Loads one film's pictures, icons and font in the page. Afterwards `window.shoot(t, type)` returns one frame. */
async function prepare(page, film, addresses) {
    await page.evaluate(async ([name, shots]) => {
        const [{ FILMS }, { FRAME }] = await Promise.all([import('/scripts/onboarding-films/films.mjs'), import('/scripts/onboarding-films/kit.mjs')]);
        const film = FILMS[name], picture = async url => createImageBitmap(await (await fetch(url)).blob());
        const tinted = async (file, colour) => {
            const shape = await picture(`/apps/mobile/assets/${file.includes('/') ? file : `icons/${file}`}.png`), canvas = new OffscreenCanvas(shape.width, shape.height), g = canvas.getContext('2d');
            g.drawImage(shape, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = colour; g.fillRect(0, 0, shape.width, shape.height);
            return canvas;
        };
        document.fonts.add(await new FontFace('Sample Montserrat', 'url(/public/fonts/editor/Montserrat.ttf)', { weight: '100 900' }).load());
        const icons = Object.fromEntries(await Promise.all(Object.entries(film.icons).map(async ([key, [file, colour]]) => [key, await tinted(file, colour)])));
        const media = Object.fromEntries(await Promise.all(Object.entries(shots).map(async ([shot, urls]) => {
            const plain = await Promise.all(urls.map(picture));
            return [shot, { plain, looked: film.look ? plain.map(film.look) : plain }];
        })));
        const canvas = Object.assign(document.querySelector('canvas'), { width: FRAME.width, height: FRAME.height }), g = canvas.getContext('2d');
        g.imageSmoothingQuality = 'high';
        window.shoot = (t, type) => {
            film.draw(g, media, icons, t);
            return canvas.toDataURL(type, 0.97).split(',')[1];
        };
    }, [film, addresses]);
}

const shoot = async (page, t, type) => Buffer.from(await page.evaluate(([at, kind]) => window.shoot(at, kind), [t, type]), 'base64');

async function film(page, name, { fps, duration, posterAt }) {
    const encoder = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '25',
        '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-movflags', '+faststart', join(options.out, `${name}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
    const finished = once(encoder, 'close');
    for (let frame = 0; frame < Math.round(duration * fps); frame++) {
        if (!encoder.stdin.write(await shoot(page, frame / fps, 'image/jpeg'))) await once(encoder.stdin, 'drain');
    }
    encoder.stdin.end();
    const [code] = await finished;
    if (code) throw new Error(`ffmpeg stopped with ${code} while writing ${name}.mp4`);
    await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(posterAt), '-i', join(options.out, `${name}.mp4`), '-frames:v', '1', '-q:v', '4', join(options.out, `${name}.jpg`)]);
}

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const frames = await mkdtemp(join(tmpdir(), 'edit-sample-'));
const server = await serve(frames);
let browser;
try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage();
    page.on('pageerror', error => { throw error; });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const { fps, duration, films } = await page.evaluate(async () => {
        const [{ FILMS }, { FPS, DURATION }] = await Promise.all([import('/scripts/onboarding-films/films.mjs'), import('/scripts/onboarding-films/kit.mjs')]);
        return { fps: FPS, duration: DURATION, films: Object.fromEntries(Object.entries(FILMS).map(([name, { shots, posterAt }]) => [name, { shots, posterAt }])) };
    });
    const wanted = options.film?.split(',') ?? Object.keys(films), unknown = wanted.find(name => !Object.hasOwn(films, name));
    if (unknown) throw new Error(`no film called "${unknown}": choose from ${Object.keys(films).join(', ')}`);
    await mkdir(options.out, { recursive: true });
    for (const name of wanted) {
        await prepare(page, name, await extract(frames, name, films[name].shots, fps));
        if (options.at) for (const at of options.at.split(',').map(Number)) await writeFile(join(options.out, `${name}-${at.toFixed(2)}.png`), await shoot(page, at, 'image/png'));
        else await film(page, name, { fps, duration, posterAt: films[name].posterAt });
    }
} finally {
    await browser?.close();
    server.close();
    await rm(frames, { recursive: true, force: true });
}
