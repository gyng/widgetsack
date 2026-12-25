// Draws the Mac app icon and the window of the Mac download from branding/mac/*.html:
//   npm run gen:mac-art
// Needs a Mac (iconutil, tiffutil) and Playwright's Chromium, or AUDIT_BROWSER=<path>.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const out = mkdtempSync(join(tmpdir(), 'mac-art-'));
const browser = await chromium.launch({ executablePath: process.env.AUDIT_BROWSER });
/** One page as a PNG, at a scale. */
async function draw(name, width, height, scale, file) {
	const page = await browser.newPage({
		viewport: { width, height },
		deviceScaleFactor: scale
	});
	await page.goto(pathToFileURL(join(root, 'branding/mac', `${name}.html`)).href);
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: file, omitBackground: true });
	await page.close();
}
try {
	const set = join(out, 'icon.iconset');
	mkdirSync(set);
	await draw('icon', 1024, 1024, 1, join(out, 'icon.png'));
	for (const size of [16, 32, 128, 256, 512])
		for (const scale of [1, 2]) {
			const px = String(size * scale);
			const file = join(set, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`);
			execFileSync('sips', ['-z', px, px, join(out, 'icon.png'), '--out', file]);
		}
	const icon = join(root, 'widgetsack/icons/icon.icns');
	execFileSync('iconutil', ['-c', 'icns', set, '-o', icon]);

	for (const scale of [1, 2]) {
		const file = join(out, `dmg${scale}.png`);
		await draw('dmg', 660, 420, scale, file);
		const dpi = String(72 * scale);
		execFileSync('sips', ['-s', 'dpiWidth', dpi, '-s', 'dpiHeight', dpi, file]);
	}
	const background = join(root, 'branding/mac/dmg-background.tiff');
	execFileSync('tiffutil', [
		'-cathidpicheck',
		join(out, 'dmg1.png'),
		join(out, 'dmg2.png'),
		'-out',
		background
	]);
	console.log(`${icon}\n${background}`);
	if (process.env.KEEP) console.log(out);
} finally {
	await browser.close();
	if (!process.env.KEEP) rmSync(out, { recursive: true });
}
