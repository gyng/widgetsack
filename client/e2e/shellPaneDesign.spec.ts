import { expect, test, type Locator } from '@playwright/test';
import { gotoStudio, openPart, openSection, studioPage } from './helpers';

const fitsAcross = (el: Locator) => el.evaluate((node) => node.scrollWidth <= node.clientWidth);

test('Settings and shortcuts stay readable in a small window', async ({ page }) => {
	await page.setViewportSize({ width: 1024, height: 768 });
	await gotoStudio(page);
	await openSection(page, 'settings');
	const panel = studioPage(page);
	await openPart(panel, 'Shortcuts');
	await expect(panel.getByText('From any app', { exact: true })).toBeVisible();
	expect(await fitsAcross(panel)).toBe(true);
	await expect(panel.getByRole('button', { name: /^Danger zone/ })).toBeVisible();
});

test('the MCP link opens its setup, with manual setup closed at first', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'MCP settings', exact: true }).click();
	const setup = studioPage(page);
	await expect(setup.getByLabel('Enable MCP')).toBeVisible();
	await expect(setup.getByRole('button', { name: 'Copy setup prompt' })).toBeVisible();
	await expect(setup.getByLabel('MCP client configuration')).toHaveCount(0);
	await openPart(setup, 'Set up by hand');
	await expect(setup.getByLabel('MCP client configuration')).toBeVisible();
});

test('top line controls follow the shared control sizes and stay inside a narrow window', async ({
	page
}) => {
	await page.setViewportSize({ width: 980, height: 680 });
	await gotoStudio(page);
	const shell = page.locator('.st-top');
	await expect(shell.getByRole('button', { name: 'Menu', exact: true })).toHaveCSS(
		'border-radius',
		'5px'
	);
	for (const button of await shell.getByRole('button').all()) {
		if (!(await button.isVisible())) continue;
		const box = await button.boundingBox();
		expect
			.soft(box!.height, (await button.getAttribute('aria-label')) ?? '')
			.toBeGreaterThanOrEqual(32);
		expect(box!.x + box!.width).toBeLessThanOrEqual(980);
	}
});

test('pages share title and form sizing at narrow and wide widths', async ({ page }) => {
	test.setTimeout(60_000);
	await gotoStudio(page);
	const panel = studioPage(page);
	for (const width of [1024, 1600]) {
		await page.setViewportSize({ width, height: 900 });
		for (const [section, heading] of [
			['sensors', 'Sensors'],
			['themes', 'Themes'],
			['background', 'Background'],
			['sacks', 'Saved and shared']
		]) {
			await openSection(page, section);
			await expect(panel.getByRole('heading', { name: heading, level: 1 })).toHaveCSS(
				'font-size',
				'22px'
			);
			expect(await fitsAcross(panel), `${section} at ${width}`).toBe(true);
			if (section === 'sacks') {
				await expect(panel.getByLabel('Sack name')).toHaveAttribute('aria-invalid', 'false');
				await expect(panel.getByRole('button', { name: 'Export', exact: true })).toBeEnabled();
			}
			if (['background', 'sacks'].includes(section)) {
				const form = panel.locator('form, .st-field').first();
				expect((await form.boundingBox())!.width).toBeLessThanOrEqual(600);
			}
		}
	}
});

test('all plugin settings fit a small window and open one at a time', async ({ page }) => {
	test.setTimeout(60_000);
	await page.setViewportSize({ width: 1024, height: 768 });
	await gotoStudio(page);
	await openSection(page, 'plugins');
	const panel = studioPage(page);
	for (const id of [
		'home-assistant',
		'now-playing',
		'mqtt',
		'stocks',
		'weather',
		'rss',
		'agenda',
		'ai-provider'
	]) {
		const plugin = panel.locator(`[data-section="${id}"]`);
		const heading = plugin.getByRole('heading').getByRole('button').first();
		await heading.click();
		await expect(heading).toHaveAttribute('aria-expanded', 'true');
		await expect(
			panel.locator('[data-section] > section > h2 > [aria-expanded="true"]')
		).toHaveCount(1);
		expect(await fitsAcross(panel), id).toBe(true);
		for (const input of await plugin.locator('input[type="text"], input[type="password"]').all()) {
			await expect(input).toHaveCSS('font-size', '14px');
		}
	}
});

test('Settings stays readable at 125 percent zoom with a light theme', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 960 });
	await gotoStudio(page);
	await openSection(page, 'themes');
	await page.getByRole('button', { name: 'Solarized Light', exact: true }).click();
	await openSection(page, 'settings');
	await page.evaluate(() => {
		document.documentElement.style.zoom = '1.25';
	});
	const panel = studioPage(page);
	await openPart(panel, 'Shortcuts');
	expect(await fitsAcross(panel)).toBe(true);
	await openPart(panel, /^Agent connection/);
	await expect(panel.getByRole('button', { name: 'Copy setup prompt' })).toBeVisible();
	await expect(panel.getByLabel('MCP client configuration')).toHaveCount(0);
	const contrast = await panel.evaluate((el) => {
		const luminance = (color: string) => {
			const channels = color
				.match(/[\d.]+/g)!
				.slice(0, 3)
				.map(Number)
				.map((value) => {
					const channel = value / 255;
					return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
				});
			return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
		};
		const background = luminance(getComputedStyle(el).backgroundColor);
		const text = luminance(getComputedStyle(el.querySelector('h1')!).color);
		return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
	});
	expect(contrast).toBeGreaterThanOrEqual(4.5);
	await page.screenshot({ path: 'test-results/studio-light-zoom-settings.png' });
});
