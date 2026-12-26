// The README's pictures. Each answers one question a new user has:
//   set-<name>.png    What can I start with?
//   theme-<id>.png    How different can it look? The same widgets in several themes.
//   studio.png        How do I change it?
//   preview.jpg       What a link to the page or the repository shows. It is in site/, and has to be
//                     uploaded by hand under the repository's Settings, Social preview.
// and a clip that says it faster (readme-films.mjs makes those at the top):
//   drag.webp         Arranging in Studio: an even gap, a new widget, and a group opened to edit its parts.
// docs/showcase.md has its own, in docs/img/showcase: the GPU themes and an effect of one's own.
// The real overlay and Studio run in a headless browser, with sample data and a frozen clock.
// `npm run gen:readme`, or `-- --only=studio,set` for the files whose names start with those. They are made
// several at a time; `--jobs=1` is for a busy computer. `npm run check:docs` finds pictures that a guide
// names and that are missing, or that nothing shows.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { hand } from './hand.mjs';
import { animate } from './webp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.resolve(root, '../docs/img/readme');
const option = (name) =>
	process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = option('only')?.split(',') ?? [''];
const wanted = (file) => only.some((start) => path.basename(file).startsWith(start));
const jobs = Number(option('jobs')) || 3;

const WOW = {
	overdrive: 'overdrive',
	vectorscope: 'vectorscope-gpu',
	fireflies: 'fireflies'
};

const SCREEN = { width: 1440, height: 810 };
/** A small screen, so the widgets can be read in a picture half as wide as the page. */
const SET = { width: 960, height: 600 };
const THEME = { x: 0, y: 0, width: 336, height: 400 };
const SETS = ['Starter', 'Work', 'Gaming', 'Minimal'];
const THEMES = ['hairline', 'pixel-square', 'vectorscope', 'synthwave'];

const shots = [
	{ file: '../showcase/liquid-glass', url: 'sets.html?effects&set=hero&theme=liquid-glass' },
	...SETS.map((name) => ({
		file: `set-${name.toLowerCase()}`,
		url: `sets.html?wallpaper&set=${encodeURIComponent(`Built-in: ${name}`)}`,
		size: SET
	})),
	...THEMES.map((id) => ({
		file: `theme-${id}`,
		url: `sets.html?set=themes&theme=${id}`,
		clip: THEME
	})),
	{
		file: '../../../site/preview',
		type: 'jpg',
		url: 'sets.html?set=social',
		size: { width: 1280, height: 640 },
		scale: 1,
		act: async (page) => {
			await page.evaluate(() => {
				const title = document.createElement('div');
				title.innerHTML =
					'<b>widgetsack</b><p>Live widgets on your desktop.</p><small>Free and open source</small>';
				title.style.cssText =
					'position:fixed;left:72px;top:64px;z-index:9;color:#fff;font:500 40px/1.3 "Geist",sans-serif';
				const [name, line, note] = title.children;
				name.style.cssText = 'font:500 104px/1.1 "Geist Pixel";letter-spacing:-2px';
				line.style.cssText = 'margin:20px 0 12px';
				note.style.cssText = 'font-size:26px;opacity:.75';
				document.body.append(title);
			});
			await page.evaluate(() => document.fonts.ready);
		}
	},
	{
		file: 'studio',
		url: 'studio.html?scene=desktop',
		size: { width: 1440, height: 900 },
		act: async (page) => {
			const readings = page.locator('.world .widget[data-type="readings"]').first();
			await readings.click();
			await page.locator('.st-right .st-head:visible').waitFor();
			await page.mouse.move(720, 890); // off the canvas: no hover hints
		}
	}
];

const FRAME = 1000 / 15;

const clips = {
	...Object.fromEntries(
		Object.entries(WOW).map(([name, theme]) => [
			`../showcase/${name}`,
			async (open) => {
				const size = { width: 1440, height: 810 };
				const page = await open(`sets.html?effects&set=hero&theme=${theme}`, size, { clock: true });
				const frames = [];
				const fps = 12;
				for (let i = 0; i < fps * 6; i++) {
					if (i % fps === 0) await page.evaluate(() => window.advance());
					await page.clock.runFor(Math.round(1000 / fps));
					frames.push({ png: await page.screenshot(), ms: 1000 / fps });
				}
				await page.close();
				return { frames, size: { ...size, quality: 0.72 } };
			}
		])
	),
	/** Filmed frame by frame on a clock of our own, so a busy computer cannot make it stutter. */
	async drag(open) {
		const size = { width: 1440, height: 900 };
		const page = await open('studio.html?scene=small', size, { clock: true, warm: true });
		const frames = [];
		const { film, press, drag, glide, middle, near } = await hand(page, {
			fps: 15,
			keep: async () => frames.push({ png: await page.screenshot(), ms: FRAME })
		});
		await film(0.27);
		const weather = page.locator('.world .widget[data-type="weather"]');
		const clock = page.locator('.world .widget.floating-group').first();
		await drag(
			weather,
			near(await clock.boundingBox(), await weather.boundingBox(), { x: 16 }),
			'right of Time and date'
		);
		await press(page.getByRole('button', { name: 'Add widget', exact: true }));
		await page.getByLabel('Filter the add palette').fill('gauge');
		await film(0.53);
		await drag(
			page.locator('.st-right').getByRole('button', { name: /^Gauge —/ }),
			near(await weather.boundingBox(), { width: 60, height: 60 }, { y: 16 }),
			'below Weather'
		);
		// Open the clock's group, move the date above the time, and go back.
		const date = await middle(clock.locator('.widget').last());
		await glide(date, 0.93);
		await page.mouse.dblclick(date.x, date.y);
		await film(0.93);
		await page.keyboard.press('ArrowUp');
		await film(0.93);
		await press(page.locator('.def-banner').getByRole('button', { name: 'Done' }));
		await film(0.93);
		await page.close();
		return { frames, size };
	}
};

const server = await createServer({
	root,
	configFile: path.join(root, 'vite.config.ts'),
	logLevel: 'warn',
	server: { port: 5199, strictPort: false }
});
const errors = [];
// Another Chromium than Playwright's own, as in ui-audit.mjs.
const browser = await chromium.launch({
	executablePath: process.env.AUDIT_BROWSER || undefined,
	// Effects need the real graphics card: drawn by the processor they would be switched off as too slow.
	args: process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist'] : []
});
try {
	await server.listen();
	await mkdir(path.join(out, '../showcase'), { recursive: true });
	await mkdir(out, { recursive: true });
	const open = async (url, viewport, { scale = 2, clock = false, warm = false } = {}) => {
		const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
		page.setDefaultTimeout(60_000);
		page.on('pageerror', (error) => errors.push(`${url}: ${error}`));
		if (clock) await page.clock.install();
		await page.goto(new URL(`gallery/${url}`, server.resolvedUrls.local[0]).href, {
			timeout: 120_000
		});
		await page.locator('.widget[data-type]').first().waitFor();
		await page.evaluate(() => document.fonts.ready);
		await page.waitForTimeout(2000); // the cover, first samples and one layout pass
		if (warm) {
			// Loaded on demand, which a stopped clock would hold up.
			await page.getByRole('button', { name: 'Add widget', exact: true }).click();
			await page.getByLabel('Filter the add palette').waitFor();
			await page.waitForTimeout(500);
		}
		if (clock) await page.clock.pauseAt(Date.now() + 60_000);
		return page;
	};
	const kept = [];
	const save = async (file, data, about = '') => {
		await writeFile(path.join(out, file), data);
		kept.push(data.length);
		console.log(`  ${file}, ${about}${Math.round(data.length / 1024)} KB`);
	};
	const clipTasks = Object.entries(clips).map(([name, make]) => ({
		file: name,
		async run() {
			const { frames, size } = await make((url, viewport, more) =>
				open(url, viewport, { scale: 1, ...more })
			);
			await save(`${name}.webp`, await animate(browser, frames, size), `${frames.length} frames, `);
		}
	}));
	const shotTasks = shots.map(({ file, type = 'png', url, clip, size = SCREEN, scale, act }) => ({
		file,
		async run() {
			const page = await open(url, size, { scale });
			if (act) {
				await act(page);
				await page.waitForTimeout(500);
			}
			const how = type === 'jpg' ? { type: 'jpeg', quality: 92 } : {};
			await save(`${file}.${type}`, await page.screenshot({ clip, ...how }));
			await page.close();
		}
	}));
	const tasks = [...clipTasks, ...shotTasks].filter(({ file }) => wanted(file));
	const total = tasks.length;
	// One that fails does not stop the others, so a rerun only has to make that one.
	const worker = async () => {
		for (let task = tasks.shift(); task; task = tasks.shift()) {
			const { file, run } = task;
			await run().catch((error) => errors.push(`${file}: ${error}`));
		}
	};
	await Promise.all(Array.from({ length: jobs }, worker));
	const size = kept.reduce((sum, n) => sum + n, 0) / 1024 / 1024;
	console.log(`${kept.length} of ${total} made, ${size.toFixed(1)} MB`);
} finally {
	await browser.close();
	await server.close();
}
if (errors.length) {
	console.error(errors.join('\n'));
	process.exitCode = 1;
}
