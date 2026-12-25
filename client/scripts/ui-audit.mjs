// UI audit: photographs Studio, its components, every widget and every built-in widget set in several
// themes and window sizes,
// measures each picture (ui-checks.mjs) and writes a page to browse them. Needs no Tauri, and opens no
// window. Run from client/:
//
//   npm run audit:ui                           everything
//   npm run audit:ui -- --only=studio          one group: studio, components, widgets or sets
//   npm run audit:ui -- --match=gauge          only pictures whose name contains this
//   npm run audit:ui -- --themes=nord,paper    other built-in themes, by id
//   npm run audit:ui -- --strict               exit 1 when a problem is found
//
// Output: target/ui-audit/index.html. The last run is kept beside it, so changed pictures are marked.
// AUDIT_BROWSER=<path> uses another Chromium; without Playwright's own, installed Chrome is used.

import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { inspect, inspectSet } from './ui-checks.mjs';
import { reportPage } from './ui-report.mjs';

const clientRoot = fileURLToPath(new URL('..', import.meta.url));
const outDir = path.resolve(clientRoot, '../target/ui-audit');
const lastDir = path.join(outDir, 'last');
const option = (name) =>
	process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = option('only');
const match = option('match');
const wants = (group, name) => (!only || only === group) && (!match || name.includes(match));

const SIZES = [
	{ id: 'wide', width: 1440, height: 900 },
	{ id: 'small', width: 1000, height: 700 }
];
const themeIds = option('themes')?.split(',');

/** @type {{ group: string, name: string, theme: string, size: string, file: string, issues: object[], changed?: boolean }[]} */
const pictures = [];
const failures = [];

async function launch() {
	if (process.env.AUDIT_BROWSER)
		return chromium.launch({ executablePath: process.env.AUDIT_BROWSER });
	return chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

async function save(png, entry) {
	const file = `${slug([entry.group, entry.name, entry.theme, entry.size].join(' '))}.png`;
	await writeFile(path.join(outDir, file), png);
	const before = path.join(lastDir, file);
	const changed = existsSync(before) ? !(await readFile(before)).equals(png) : undefined;
	pictures.push({ ...entry, file, changed });
}

async function open(browser, url, theme, viewport, scale = 1, css = theme.css) {
	const page = await browser.newPage({
		viewport,
		deviceScaleFactor: scale,
		reducedMotion: 'reduce'
	});
	page.setDefaultTimeout(60_000);
	page.on('pageerror', (error) => failures.push(`${url} (${theme.id}): ${error}`));
	// Last in the document, so it wins over the theme the page picks for itself.
	await page.addInitScript((css) => {
		document.addEventListener('DOMContentLoaded', () => {
			const style = document.createElement('style');
			style.textContent = css;
			document.body.append(style);
		});
	}, css);
	await page.goto(url, { waitUntil: 'load', timeout: 120_000 });
	await page.locator('body[data-ready="true"]').waitFor({ state: 'attached', timeout: 60_000 });
	await page.evaluate(() => document.fonts.ready);
	return page;
}

/** Each scene continues from the one before it. */
const go = (page, id) => page.locator(`.st-nav [data-section="${id}"]`).click();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const openEvery = async (page, scope) => {
	const closed = page.locator(`${scope} h2 > button[aria-expanded="false"]`);
	for (let left = 20; left && (await closed.count()); left--) await closed.first().click();
};
const STUDIO = [
	['Layout', (page) => go(page, 'layouts')],
	[
		'Widget selected',
		(page) => page.locator('.world [data-w="sg-g-needle"]').click({ force: true })
	],
	['Every property', (page) => openEvery(page, '.st-right')],
	['Add a widget', (page) => button(page, 'Add widget').click()],
	['Add, with previews', (page) => button(page, 'Previews').click()],
	[
		'My widgets',
		async (page) => {
			await button(page, 'Previews').click();
			await go(page, 'widget-designer');
		}
	],
	['Start a widget', (page) => button(page, 'New custom widget').click()],
	['Editing a widget', (page) => button(page, 'Create blank widget').click()],
	[
		'Themes',
		async (page) => {
			await button(page, 'Back to layout').click();
			await go(page, 'themes');
		}
	],
	['Theme editor', (page) => page.getByRole('button', { name: /^New (theme|from)/ }).click()],
	[
		'Background',
		async (page) => {
			await button(page, 'Cancel').click();
			await go(page, 'background');
		}
	],
	['Sensors', (page) => go(page, 'sensors')],
	['Plugins', (page) => go(page, 'plugins')],
	['Plugin settings', (page) => page.getByRole('button', { name: /^Home Assistant/ }).click()],
	['Saved and shared', (page) => go(page, 'sacks')],
	['MCP', (page) => go(page, 'mcp')],
	['Settings', (page) => go(page, 'settings')],
	['Shortcuts', (page) => button(page, 'Shortcuts').click()],
	['Help', (page) => button(page, 'Help').click()],
	['Menu', (page) => button(page, 'Menu').click()]
];

const WELCOME = [
	['Welcome', (page) => page.getByRole('complementary', { name: 'Welcome' }).waitFor()]
];

async function studio(browser, base, theme, size) {
	await scenes(browser, new URL('gallery/studio.html', base).href, STUDIO, theme, size);
	const welcome = new URL('gallery/studio.html?starter&mockNewInstall', base).href;
	await scenes(browser, welcome, WELCOME, theme, size);
}

async function scenes(browser, url, list, theme, size) {
	if (!list.some(([name]) => wants('studio', name.toLowerCase()))) return;
	const page = await open(browser, url, theme, size);
	page.on('dialog', (dialog) => dialog.accept());
	await page.locator('.st-nav').waitFor();
	for (const [name, act] of list) {
		try {
			await act(page);
		} catch (error) {
			failures.push(`Studio, ${name} (${theme.id}, ${size.id}): ${String(error).split('\n')[0]}`);
			continue;
		}
		if (!wants('studio', name.toLowerCase())) continue;
		await page.mouse.move(size.width / 2, size.height - 2);
		await page
			.getByText(/^(Loading|Checking)\b(?! windows).*…$/) // the browser has no widget windows to find
			.first()
			.waitFor({ state: 'hidden' })
			.catch(() => failures.push(`Studio, ${name} (${theme.id}, ${size.id}): still loading`));
		await page.waitForTimeout(250); // lazy panels and transitions have no single event to await
		const issues = await page.locator('body').evaluate(inspect, {
			widget: false,
			backdrop: '#000'
		});
		await save(await page.screenshot(), {
			group: 'studio',
			name,
			theme: theme.id,
			size: size.id,
			issues
		});
	}
	await page.close();
}

async function specimens(browser, base, theme, group, file, prefix) {
	if (only && only !== group) return;
	const page = await open(
		browser,
		new URL(file, base).href,
		theme,
		{ width: 1200, height: 900 },
		2
	);
	const backdrop = theme.light ? '#dfe3e6' : '#101114';
	if (group === 'widgets')
		await page.addStyleTag({ content: `.stage { background: ${backdrop} !important; }` });
	await page.waitForTimeout(800); // widgets settle: fonts, the cover image, first samples
	const names = await page
		.locator('[data-shot]')
		.evaluateAll((all) => all.map((el) => el.dataset.shot));
	for (const shot of names) {
		if (!shot.startsWith(prefix) || !wants(group, shot.slice(prefix.length))) continue;
		const target = page.locator(`[data-shot="${shot}"]`).first();
		const issues = await target.evaluate(inspect, { widget: group === 'widgets', backdrop });
		const clip = await target.evaluate((el) => {
			const { x, y, width, height } = el.getBoundingClientRect();
			return { x: x + scrollX, y: y + scrollY, width, height };
		});
		await save(await page.screenshot({ clip, fullPage: true }), {
			group,
			name: shot.slice(prefix.length),
			theme: theme.id,
			size: '',
			issues
		});
	}
	await page.close();
}

/** Each built-in widget set, laid out on a screen by the overlay itself. */
async function sets(browser, base, theme) {
	if (only && only !== 'sets') return;
	const url = new URL('gallery/sets.html', base).href;
	const size = { width: 1920, height: 1080 };
	const list = await open(browser, url, theme, size, 1, '');
	const names = await list.evaluate(() => window.widgetSets);
	await list.close();
	const backdrop = theme.light ? '#dfe3e6' : '#101114';
	for (const name of names) {
		if (!wants('sets', name.toLowerCase())) continue;
		const page = await open(
			browser,
			`${url}?set=${encodeURIComponent(name)}&theme=${theme.id}`,
			theme,
			size,
			1,
			'' // the page picks the theme itself
		);
		try {
			await page.addStyleTag({ content: `html { background: ${backdrop} !important; }` });
			await page.locator('.widget[data-type]').first().waitFor();
			await page.waitForTimeout(1500); // fonts, the cover, first samples and one layout pass
			const { issues, box } = await page.locator('body').evaluate(inspectSet);
			for (const widget of await page.locator('.widget[data-type]:not(:has(.widget))').all())
				issues.push(...(await widget.evaluate(inspect, { widget: true, backdrop })));
			const margin = 24;
			const x = Math.max(0, box.x - margin);
			const y = Math.max(0, box.y - margin);
			const clip = {
				x,
				y,
				width: Math.min(size.width, box.x + box.width + margin) - x,
				height: Math.min(size.height, box.y + box.height + margin) - y
			};
			await save(await page.screenshot({ clip }), {
				group: 'sets',
				name: name.replace('Built-in: ', ''),
				theme: theme.id,
				size: '',
				issues
			});
		} catch (error) {
			failures.push(`${name} (${theme.id}): ${String(error).split('\n')[0]}`);
		}
		await page.close();
	}
}

async function main() {
	await rm(lastDir, { recursive: true, force: true });
	if (existsSync(outDir)) {
		await rename(outDir, `${outDir}-last`);
		await mkdir(outDir, { recursive: true });
		await rename(`${outDir}-last`, lastDir);
	}
	await mkdir(outDir, { recursive: true });

	const server = await createServer({
		root: clientRoot,
		configFile: path.join(clientRoot, 'vite.config.ts'),
		logLevel: 'warn',
		server: { port: 5198, strictPort: false, watch: null, hmr: false }
	});
	const browser = await launch();
	try {
		await server.listen();
		const base = server.resolvedUrls.local[0];
		const { BUILTIN_THEMES } = await server.ssrLoadModule('/src/lib/core/builtinThemes.ts');
		const theme = (id) => {
			const found = BUILTIN_THEMES.find((one) => one.id === id);
			if (!found) throw new Error(`No built-in theme “${id}”`);
			const light = /--ui-bg:\s*#[c-f]/i.test(found.css);
			return { id, css: found.css, light };
		};
		const pick = (defaults) => (themeIds ?? defaults).map(theme);

		const jobs = [
			...pick(['hairline', 'paper']).flatMap((one) =>
				SIZES.filter((size) => size.id === 'wide' || one.id === 'hairline').map(
					(size) => () => studio(browser, base, one, size)
				)
			),
			...pick(['hairline', 'paper']).map(
				(one) => () => specimens(browser, base, one, 'components', 'gallery/kit.html', 'kit-')
			),
			...pick(['hairline', 'hairline-light', 'app']).map(
				(one) => () => specimens(browser, base, one, 'widgets', 'gallery/', 'widget-')
			),
			...pick(['hairline', 'hairline-light']).map((one) => () => sets(browser, base, one))
		];
		const run = async () => {
			for (let job = jobs.shift(); job; job = jobs.shift()) await job();
		};
		await Promise.all([run(), run(), run()]);
	} finally {
		await browser.close();
		await server.close();
	}

	pictures.sort((a, b) => a.group.localeCompare(b.group));
	await writeFile(
		path.join(outDir, 'report.json'),
		JSON.stringify({ failures, pictures }, null, '\t')
	);
	await writeFile(path.join(outDir, 'index.html'), reportPage(pictures, failures));

	const byRule = new Map();
	for (const { issues } of pictures)
		for (const { rule } of issues) byRule.set(rule, (byRule.get(rule) ?? 0) + 1);
	console.log(`${pictures.length} pictures, ${pictures.filter((p) => p.changed).length} changed`);
	for (const [rule, count] of [...byRule].sort((a, b) => b[1] - a[1]))
		console.log(`  ${String(count).padStart(4)}  ${rule}`);
	for (const failure of failures) console.log(`  FAILED  ${failure}`);
	console.log(path.join(outDir, 'index.html'));
	if (failures.length || (process.argv.includes('--strict') && byRule.size)) process.exitCode = 1;
}

await main();
