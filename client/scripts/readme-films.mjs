// The film at the top of the README, and the vector displays on the project page. `npm run gen:films`.
//   <reel>.mp4     A film cut from takes (REELS). GitHub keeps the one in use as an attachment of
//                  issue 85, so the repository stays small: `gh issue edit 85 --attach`.
//   <reel>.webp    A smaller loop of it, which GitHub plays by itself.
//   vector.webp    The vector displays, for docs/showcase.md.
//   docs/img/readme/reel.jpg       A still, for people who prefer less motion.
//   site/reel.mp4, reel.jpg        The same reel on the project page, and its still.
//   site/vector.mp4, vector.jpg    The column of displays in the page's Vector look, and its still.
// The real overlay and Studio, with sample data, filmed frame by frame on a stopped clock.
// `-- --only=studio,vector` films only those takes, `--only=tour` cuts that reel again from the takes
// there are, and `--out=<folder>` is for another folder than client/films.
// Needs an ffmpeg with libx264 and libwebp. On a Mac: `brew install ffmpeg-full`.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { hand } from './hand.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const option = (name) =>
	process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = path.resolve(option('out') ?? path.join(root, 'films'));
const site = path.resolve(root, '../site');
const only = option('only')?.split(',');
const wanted = (name) => !only || only.includes(name);

const FPS = 24;
const DESKTOP = { size: { width: 960, height: 540 }, scale: 1.5 };
const TAKES = {
	basic: { url: 'sets.html?effects&set=clip&theme=hairline', ...DESKTOP },
	fancy: { url: 'sets.html?effects&set=clip&theme=overdrive', ...DESKTOP },
	glass: { url: 'sets.html?effects&set=clip&theme=liquid-glass', ...DESKTOP },
	vector: { url: 'sets.html?set=vector', size: { width: 1440, height: 810 } },
	studio: {
		url: 'studio.html?scene=small',
		size: { width: 1440, height: 810 },
		act: use
	},
	column: { url: 'sets.html?set=column', size: { width: 272, height: 770 }, scale: 2 }
};
/** Which takes follow each other, and for how many seconds. The Studio take is shown whole. */
const REELS = {
	tour: [['basic', 2.5], ['studio'], ['glass', 3], ['fancy', 3], ['vector', 5]],
	looks: [
		['basic', 4],
		['glass', 4],
		['fancy', 4],
		['vector', 5]
	]
};

/** Studio, wide enough (1400 px) for its list of widgets to have a column of its own. Arranges widgets, adds a vector display and picks a theme. */
async function use(page, keep) {
	const { film, press, drag, middle, near } = await hand(page, { fps: FPS, keep });
	const section = (name) => page.getByRole('button', { name, exact: true }).first();
	const write = async (text) => {
		for (const letter of text) {
			await page.keyboard.type(letter);
			await film(0.1);
		}
		await film(0.3);
	};
	await film(0.4);
	const weather = page.locator('.world .widget[data-type="weather"]');
	const clock = page.locator('.world .widget.floating-group').first();
	await drag(
		weather,
		near(await clock.boundingBox(), await weather.boundingBox(), { x: 16 }),
		'right of Time and date'
	);
	await press(page.getByRole('button', { name: 'Add widget', exact: true }));
	await write('vector');
	const world = await middle(page.locator('.world'));
	await drag(page.locator('.st-right').getByRole('button', { name: /^Vector display —/ }), {
		x: world.x + 76,
		y: world.y + 60
	});
	await film(1.5);
	await press(section('Themes'));
	await film(0.5);
	const theme = (name) => page.locator('.st-item-name').getByText(name, { exact: true });
	await press(theme('Pixel Square'));
	await film(0.6);
	await press(page.getByPlaceholder('Filter themes'));
	await write('glass');
	await press(theme('Liquid glass'));
	await film(0.6);
	await press(section('Layout'));
	await film(1.8);
}

/** Runs ffmpeg. `input` gets its standard input and has to end it. */
async function ffmpeg(args, input) {
	const run = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], {
		stdio: ['pipe', 'inherit', 'inherit']
	});
	const done = once(run, 'exit');
	if (input) await input(run.stdin);
	else run.stdin.end();
	const [code] = await done;
	if (code) throw new Error(`ffmpeg stopped with ${code}`);
}
const H264 = [
	'-c:v',
	'libx264',
	'-preset',
	'slow',
	'-pix_fmt',
	'yuv420p',
	'-movflags',
	'+faststart'
];
const still = (mp4, second, file) =>
	ffmpeg(['-ss', `${second}`, '-i', mp4, '-frames:v', '1', '-q:v', '3', file]);
/** A smaller copy that plays by itself wherever a picture can be shown. */
const loop = (mp4, name, width, quality) =>
	ffmpeg([
		'-i',
		mp4,
		'-vf',
		`fps=10,scale=${width}:-1:flags=lanczos`,
		'-c:v',
		'libwebp',
		'-loop',
		'0',
		'-q:v',
		`${quality}`,
		'-compression_level',
		'5',
		path.join(out, `${name}.webp`)
	]);

async function take(name, { url, size, scale = 1, act }) {
	const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale });
	page.on('pageerror', (error) => errors.push(`${name}: ${error}`));
	await page.clock.install();
	await page.goto(new URL(`gallery/${url}`, server.resolvedUrls.local[0]).href, {
		timeout: 120_000
	});
	await page.locator('.widget[data-type]').first().waitFor();
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(2000); // the cover, first samples and one layout pass
	if (act) {
		// Loaded on demand, which a stopped clock would hold up.
		await page.getByRole('button', { name: 'Add widget', exact: true }).click();
		await page.getByLabel('Filter the add palette').waitFor();
		await page.waitForTimeout(500);
	}
	await page.clock.pauseAt(Date.now() + 60_000);
	let frame = 0;
	const reading = async () => {
		if (frame++ % FPS === 0) await page.evaluate(() => window.advance());
	};
	const step = async () => {
		await reading();
		await page.clock.runFor(Math.round(1000 / FPS));
	};
	if (!act) for (let i = 0; i < 2 * FPS; i++) await step(); // trails and graphs start full
	const column = name === 'column';
	const mp4 = column ? path.join(site, 'vector.mp4') : path.join(out, `${name}.mp4`);
	await ffmpeg(
		[
			'-f',
			'image2pipe',
			'-framerate',
			`${FPS}`,
			'-i',
			'-',
			...H264,
			'-crf',
			column ? '27' : '18',
			mp4
		],
		async (stdin) => {
			const keep = async () => {
				if (!stdin.write(await page.screenshot())) await once(stdin, 'drain');
			};
			try {
				if (act)
					await act(page, async () => {
						await reading();
						await keep();
					});
				else
					for (let i = 0; i < 8 * FPS; i++) {
						await step();
						await keep();
					}
			} finally {
				stdin.end();
			}
		}
	);
	await page.close();
	if (column) await still(mp4, 0, path.join(site, 'vector.jpg'));
	if (name === 'vector') await loop(mp4, 'vector', 720, 55);
}

async function cut(name, shots) {
	const inputs = shots.flatMap(([from]) => ['-i', path.join(out, `${from}.mp4`)]);
	const parts = shots.map(
		([, seconds], i) =>
			`[${i}]${seconds ? `trim=0:${seconds},` : ''}setpts=PTS-STARTPTS,setsar=1[c${i}]`
	);
	const join = `${shots.map((_, i) => `[c${i}]`).join('')}concat=n=${shots.length}[film]`;
	const mp4 = path.join(out, `${name}.mp4`);
	const graph = ['-filter_complex', [...parts, join].join(';'), '-map', '[film]'];
	await ffmpeg([...inputs, ...graph, ...H264, '-crf', '20', mp4]);
	await loop(mp4, name, 900, 40);
	if (name !== 'tour') return;
	await still(mp4, 0, path.join(site, 'reel.jpg'));
	await ffmpeg([
		'-i',
		mp4,
		'-vf',
		'scale=1280:-1',
		...H264,
		'-crf',
		'24',
		path.join(site, 'reel.mp4')
	]);
}

const encoders = execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' });
for (const encoder of ['libx264', 'libwebp'])
	if (!encoders.includes(encoder))
		throw new Error(`This ffmpeg has no ${encoder}. See the top of this file.`);

const server = await createServer({
	root,
	configFile: path.join(root, 'vite.config.ts'),
	logLevel: 'warn',
	server: { port: 5201, strictPort: false }
});
const browser = await chromium.launch({
	executablePath: process.env.AUDIT_BROWSER || undefined,
	// Effects need the real graphics card, as in readme-shots.mjs.
	args: [
		`--use-angle=${process.platform === 'darwin' ? 'metal' : 'd3d11'}`,
		'--ignore-gpu-blocklist'
	]
});
const errors = [];
try {
	await server.listen();
	await mkdir(out, { recursive: true });
	const make = (all, how) =>
		Object.entries(all)
			.filter(([name]) => wanted(name))
			.map(([name, what]) => async () => {
				await how(name, what).catch((error) => errors.push(`${name}: ${error}`));
				console.log(`  ${name}`);
			});
	for (const one of [...make(TAKES, take), ...make(REELS, cut)]) await one();
	if (wanted('tour'))
		await still(path.join(out, 'fancy.mp4'), 2, path.join(root, '../docs/img/readme/reel.jpg'));
} finally {
	await browser.close();
	await server.close();
}
if (errors.length) {
	console.error(errors.join('\n'));
	process.exitCode = 1;
}
