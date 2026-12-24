import { expect, test, type Locator } from '@playwright/test';
import {
	gotoStudio,
	leftColumn,
	openPart,
	openSection,
	properties,
	studioPage,
	watchConsole
} from './helpers';

const fitsAcross = (el: Locator) => el.evaluate((node) => node.scrollWidth <= node.clientWidth);

test('the frame fits a narrow window', async ({ page }) => {
	await page.setViewportSize({ width: 980, height: 680 });
	await gotoStudio(page);
	await test.step('top line controls', async () => {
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
	await test.step('canvas tools and properties', async () => {
		const tools = page.locator('.st-bottom');
		await expect(tools.getByRole('button', { name: 'Fit', exact: true })).toBeVisible();
		expect(await tools.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
		await expect(properties(page)).toHaveAccessibleName('Properties');
		const left = (await leftColumn(page).boundingBox())!;
		expect((await properties(page).boundingBox())!.x - left.x - left.width).toBeGreaterThanOrEqual(
			380
		);
	});
	await test.step('one monitor picker, whose menu fits', async () => {
		const picker = page.getByRole('combobox', { name: /monitor/i });
		await expect(picker).toHaveCount(1);
		await expect(picker).toContainText('Mock-1920');

		await picker.click();
		const menu = page.locator('.np-select-menu:visible');
		const bounds = await menu.boundingBox();
		expect(bounds!.x).toBeGreaterThanOrEqual(0);
		expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(980);
		expect(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
		await expect(menu.getByRole('option').first()).toContainText('1920×1080');
	});
});

test('pages share their type and fit from 1024 pixels, also zoomed', async ({ page }) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await test.step('titles and forms', async () => {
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
	await test.step('packages', async () => {
		await openSection(page, 'plugins');
		const panel = studioPage(page);
		const source = panel.getByLabel('Package source');
		await expect(source).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		await expect(source).toHaveCSS('font-size', '14px');
		expect(await source.evaluate((node) => getComputedStyle(node).fontFamily)).toContain('Geist');
		expect((await source.boundingBox())!.height).toBeGreaterThanOrEqual(32);
		for (const width of [1280, 1024]) {
			await page.setViewportSize({ width, height: 768 });
			expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
			await expect(panel.getByText(/^None installed\./)).toBeVisible();
		}
	});
	await test.step('plugin settings open one at a time', async () => {
		await page.setViewportSize({ width: 1024, height: 768 });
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
			for (const input of await plugin
				.locator('input[type="text"], input[type="password"]')
				.all()) {
				await expect(input).toHaveCSS('font-size', '14px');
			}
		}
	});
	await test.step('Settings and shortcuts', async () => {
		await openSection(page, 'settings');
		const panel = studioPage(page);
		await openPart(panel, 'Shortcuts');
		await expect(panel.getByText('From any app', { exact: true })).toBeVisible();
		expect(await fitsAcross(panel)).toBe(true);
		await expect(panel.getByRole('button', { name: /^Danger zone/ })).toBeVisible();
	});
	await test.step('a light theme at 125 percent', async () => {
		await page.setViewportSize({ width: 1280, height: 960 });
		await openSection(page, 'themes');
		await page.getByRole('button', { name: 'Solarized Light', exact: true }).click();
		await openSection(page, 'settings');
		await page.evaluate(() => {
			document.documentElement.style.zoom = '1.25';
		});
		const panel = studioPage(page);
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
	});
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
