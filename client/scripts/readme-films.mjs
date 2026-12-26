// The clips at the top of the README, and the vector displays on the project page. `npm run gen:films`.
//   <name>.mp4     The whole film, for `gh ... --attach`: GitHub keeps it, so the repository stays small.
//   <name>.webp    A smaller loop of it, which GitHub plays by itself. Also kept by GitHub: issue 85.
//   docs/img/readme/style-<name>.jpg    Its still, for people who prefer less motion.
//   site/vector.mp4, vector.jpg    The column of displays in the page's Vector look, and its still.
// Filmed frame by frame on a clock of our own, with sample data. Needs `ffmpeg`.
// `-- --only=vector,basic` for some of them, `-- --out=<folder>` for another folder than client/films.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const option = (name) =>
	process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = path.resolve(option('out') ?? path.join(root, 'films'));
const site = path.resolve(root, '../site');
const only = option('only')?.split(',');

const SCREEN = { width: 1440, height: 810 };
const SMALL = { size: { width: 960, height: 540 }, scale: 1.5 };
const FPS = 24;
const films = [
	{ name: 'basic', url: 'effects&set=clip&theme=hairline', ...SMALL },
	{ name: 'fancy', url: 'effects&set=clip&theme=overdrive', ...SMALL },
	{ name: 'vector', url: 'set=vector' },
	{ name: 'glass', url: 'effects&set=clip&theme=liquid-glass', ...SMALL },
	{ name: 'column', url: 'set=column', size: { width: 272, height: 770 }, scale: 2 }
].filter(({ name }) => !only || only.includes(name));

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
async function film({ name, url, size = SCREEN, scale = 1 }) {
	const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale });
	page.on('pageerror', (error) => errors.push(`${name}: ${error}`));
	await page.clock.install();
	await page.goto(new URL(`gallery/sets.html?${url}`, server.resolvedUrls.local[0]).href, {
		timeout: 120_000
	});
	await page.locator('.widget[data-type]').first().waitFor();
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(2000); // the cover, first samples and one layout pass
	await page.clock.pauseAt(Date.now() + 60_000);
	const second = () => page.evaluate(() => window.advance());
	const step = () => page.clock.runFor(Math.round(1000 / FPS));
	// Trails and graphs start full.
	for (let i = 0; i < 2 * FPS; i++) {
		if (i % FPS === 0) await second();
		await step();
	}
	const mp4 = path.join(
		name === 'column' ? site : out,
		name === 'column' ? 'vector.mp4' : `${name}.mp4`
	);
	const h264 = [
		'-c:v',
		'libx264',
		'-preset',
		'slow',
		'-pix_fmt',
		'yuv420p',
		'-movflags',
		'+faststart'
	];
	await ffmpeg(
		[
			'-f',
			'image2pipe',
			'-framerate',
			`${FPS}`,
			'-i',
			'-',
			...h264,
			'-crf',
			name === 'column' ? '27' : '20',
			mp4
		],
		async (stdin) => {
			for (let i = 0; i < 8 * FPS; i++) {
				if (i % FPS === 0) await second();
				await step();
				if (!stdin.write(await page.screenshot())) await once(stdin, 'drain');
			}
			stdin.end();
		}
	);
	await page.close();
	if (name === 'column')
		await ffmpeg(['-i', mp4, '-frames:v', '1', '-q:v', '3', path.join(site, 'vector.jpg')]);
	else {
		const loop = ['-c:v', 'libwebp', '-q:v', '55', '-compression_level', '5', '-loop', '0'];
		const still = path.join(root, '../docs/img/readme', `style-${name}.jpg`);
		await ffmpeg([
			'-ss',
			'4',
			'-i',
			mp4,
			'-frames:v',
			'1',
			'-vf',
			'scale=960:-1',
			'-q:v',
			'3',
			still
		]);
		await ffmpeg([
			'-i',
			mp4,
			'-vf',
			'fps=12,scale=720:-1:flags=lanczos',
			...loop,
			path.join(out, `${name}.webp`)
		]);
	}
	console.log(`  ${name}`);
}
try {
	await server.listen();
	await mkdir(out, { recursive: true });
	for (const one of films) await film(one).catch((error) => errors.push(`${one.name}: ${error}`));
} finally {
	await browser.close();
	await server.close();
}
if (errors.length) {
	console.error(errors.join('\n'));
	process.exitCode = 1;
}
