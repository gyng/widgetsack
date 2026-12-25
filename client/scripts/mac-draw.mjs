// Draws a page of branding/mac as a PNG. Uses Playwright's Chromium, or AUDIT_BROWSER=<path>.
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

export const root = resolve(import.meta.dirname, '../..');

/** Draw `page` (with an optional `#hash`) at each scale; `file(scale)` says where each goes. */
export async function draw(page, width, height, scales, file) {
	const browser = await chromium.launch({ executablePath: process.env.AUDIT_BROWSER });
	try {
		const [name, hash = ''] = page.split('#');
		const url = pathToFileURL(join(root, 'branding/mac', name));
		url.hash = hash;
		for (const deviceScaleFactor of scales) {
			const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
			await tab.goto(url.href);
			await tab.evaluate(() => document.fonts.ready);
			await tab.screenshot({ path: file(deviceScaleFactor), omitBackground: true });
		}
	} finally {
		await browser.close();
	}
}
