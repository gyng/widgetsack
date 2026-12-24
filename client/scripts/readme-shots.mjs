// The README's pictures. Each answers one question a new user has:
//   desktop.png       What will my desktop look like?
//   set-<name>.png    What can I start with?
//   theme-<id>.png    How different can it look? The same widgets in several themes.
//   studio.png        How do I change it?
// and two clips that say it faster:
//   hero.webp         The desktop with its readings moving, in one theme after another.
//   drag.webp         Adding and dragging a widget in Studio.
// docs/showcase.md has its own, in docs/img/showcase: the GPU themes and an effect of one's own.
// The real overlay and Studio run in a headless browser, with sample data and a frozen clock.
// `npm run gen:readme`, or `-- --only=studio` for the files whose name starts with that.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { animate } from './webp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.resolve(root, '../docs/img/readme');
const only = process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length) ?? '';

const WOW = {
	overdrive: 'overdrive',
	vectorscope: 'vectorscope-gpu',
	fireflies: 'fireflies'
};

const SCREEN = { width: 1440, height: 810 };
const SET = { x: 0, y: 0, width: 416, height: 704 };
const THEME = { x: 0, y: 0, width: 336, height: 400 };
const SETS = ['Starter', 'Work', 'Gaming', 'Minimal'];
const THEMES = ['hairline', 'pixel-square', 'vectorscope', 'synthwave'];

const shots = [
	{ file: '../showcase/liquid-glass', url: 'sets.html?effects&set=hero&theme=liquid-glass' },
	{ file: 'desktop', url: 'sets.html?set=hero' },
	...SETS.map((name) => ({
		file: `set-${name.toLowerCase()}`,
		url: `sets.html?wallpaper&set=${encodeURIComponent(`Built-in: ${name}`)}`,
		clip: SET
	})),
	...THEMES.map((id) => ({
		file: `theme-${id}`,
		url: `sets.html?set=themes&theme=${id}`,
		clip: THEME
	})),
	{
		file: 'studio',
		url: 'studio.html?scene=desktop',
		size: { width: 1440, height: 900 },
		act: async (page) => {
			const readings = page.locator('.world .widget[data-type="readings"]').first();
			await readings.click();
			await page.locator('.st-right .st-head').waitFor();
			await page.mouse.move(720, 890); // off the canvas: no hover hints
		}
	}
];

const HERO_THEMES = ['hairline', 'pixel-square', 'vectorscope', 'synthwave'];
const HERO_SECONDS = 5; // of readings, per theme
const FRAME = 1000 / 15;

const clips = {
	async hero(open) {
		const frames = [];
		for (const [turn, id] of HERO_THEMES.entries()) {
			const page = await open(`sets.html?set=hero&theme=${id}`, SCREEN);
			const seconds = (n) =>
				page.evaluate((n) => {
					for (let i = 0; i < n; i++) window.advance();
				}, n);
			await seconds(turn * HERO_SECONDS); // carry on where the last theme stopped
			for (let i = 0; i < HERO_SECONDS; i++) {
				await seconds(1);
				await page.waitForTimeout(1200); // clocks look at the time once a second
				frames.push({ png: await page.screenshot(), ms: i ? 500 : 800 });
			}
			await page.close();
		}
		return { frames, size: SCREEN };
	},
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
		const size = { width: 1200, height: 750 };
		const page = await open('studio.html?scene=small', size, { clock: true, warm: true });
		await page.evaluate(() => {
			const pointer = document.createElement('div');
			pointer.innerHTML =
				'<svg width="20" height="26" viewBox="0 0 20 26"><path d="M2 2v19l5-4.6 3.4 7.6 3.4-1.5-3.4-7.5h7z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
			pointer.style.cssText = 'position:fixed;left:-2px;top:-2px;z-index:99999;pointer-events:none';
			document.body.append(pointer);
			const follow = (e) => {
				pointer.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
			};
			addEventListener('pointermove', follow, true);
			addEventListener('dragover', follow, true); // what a drag out of the list sends instead
		});
		const frames = [];
		const film = async (count = 1) => {
			for (let i = 0; i < count; i++) {
				await page.clock.runFor(Math.round(FRAME));
				await page.evaluate((ms) => {
					for (const motion of document.getAnimations()) {
						motion.pause();
						const end = motion.effect.getComputedTiming().endTime;
						if (Number(motion.currentTime) + ms >= end) motion.finish();
						else motion.currentTime = Number(motion.currentTime) + ms;
					}
				}, FRAME);
				frames.push({ png: await page.screenshot(), ms: FRAME });
			}
		};
		let at = { x: 600, y: 700 };
		const glide = async (to, count) => {
			const from = at;
			for (let i = 1; i <= count; i++) {
				const t = i / count;
				const eased = t * t * (3 - 2 * t);
				at = { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
				await page.mouse.move(at.x, at.y);
				await film();
			}
		};
		const middle = async (locator) => {
			const box = await locator.boundingBox();
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		};
		const press = async (locator) => {
			await glide(await middle(locator), 9);
			await page.mouse.down();
			await page.mouse.up();
			await film(4);
		};
		const canvas = await page.locator('.world').boundingBox();
		const spot = (x, y) => ({ x: canvas.x + canvas.width * x, y: canvas.y + canvas.height * y });
		const drag = async (locator, to) => {
			await glide(await middle(locator), 10);
			await page.mouse.down();
			await film(2);
			await glide(to, 16);
			await film(4);
			await page.mouse.up();
			await film(10);
		};
		await page.mouse.move(at.x, at.y);
		await film(4);
		await drag(page.locator('.world .widget[data-type="weather"]'), spot(0.78, 0.18));
		await press(page.getByRole('button', { name: 'Add widget', exact: true }));
		await page.getByLabel('Filter the add palette').fill('gauge');
		await film(8);
		await drag(
			page.locator('.st-left').getByRole('button', { name: /^Gauge —/ }),
			spot(0.72, 0.62)
		);
		await film(12);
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
			await page.getByRole('button', { name: 'Done', exact: true }).click();
			await page.waitForTimeout(500);
		}
		if (clock) await page.clock.pauseAt(Date.now() + 60_000);
		return page;
	};
	for (const [name, make] of Object.entries(clips)) {
		if (!path.basename(name).startsWith(only)) continue;
		const { frames, size } = await make((url, viewport, more) =>
			open(url, viewport, { scale: 1, ...more })
		);
		const clip = await animate(browser, frames, size);
		await writeFile(path.join(out, `${name}.webp`), clip);
		console.log(`  ${name}.webp, ${frames.length} frames, ${Math.round(clip.length / 1024)} KB`);
	}
	for (const { file, url, clip, size = SCREEN, act } of shots) {
		if (!path.basename(file).startsWith(only)) continue;
		const page = await open(url, size);
		if (act) {
			await act(page);
			await page.waitForTimeout(500);
		}
		await page.screenshot({ path: path.join(out, `${file}.png`), clip });
		await page.close();
		console.log(`  ${file}.png`);
	}
} finally {
	await browser.close();
	await server.close();
}
if (errors.length) {
	console.error(errors.join('\n'));
	process.exitCode = 1;
}
