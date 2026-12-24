import { test, expect } from '@playwright/test';
import {
	addWidget,
	gotoStudio,
	openPart,
	openSection,
	properties,
	studioPage,
	watchConsole
} from './helpers';

test('Studio controls look like controls and keep their own type under any widget theme', async ({
	page
}) => {
	const log = watchConsole(page);
	await gotoStudio(page);
	await test.step('select boxes at rest', async () => {
		const looksLikeSelect = async (name: string) => {
			const trigger = page
				.locator('.np-select-trigger')
				.and(page.getByRole('combobox', { name, exact: true }));
			await expect(trigger.locator('.np-select-caret svg')).toBeVisible();
			await expect(trigger).toHaveCSS('border-top-width', '1px');
			// Drawn, not a transparent placeholder.
			await expect(trigger).not.toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
		};
		// The monitor picker names the whole window: a chevron at rest, the outline once it is pointed at.
		const monitor = page.getByRole('combobox', { name: 'Monitor', exact: true });
		await expect(monitor.locator('.np-select-caret svg')).toBeVisible();
		await monitor.hover();
		await looksLikeSelect('Monitor');
		await addWidget(page, 'Bar');
		await openPart(properties(page), 'Appearance');
		await looksLikeSelect('orientation'); // a column
		await openSection(page, 'background');
		await looksLikeSelect('Type'); // a page
	});
	await test.step('typography', async () => {
		const widget = await addWidget(page, 'Bar');
		await page.evaluate(() => document.fonts.ready);
		const inspector = properties(page);
		await expect(inspector).toHaveCSS('font-size', '14px');
		await expect(inspector).toHaveCSS('line-height', '20px');
		expect(await inspector.evaluate((node) => getComputedStyle(node).fontFamily)).toContain(
			'Geist'
		);
		expect(
			await page.evaluate(() =>
				Array.from(document.fonts).some(
					(font) => font.family.includes('Geist') && font.status === 'loaded'
				)
			)
		).toBe(true);

		await inspector.getByRole('button', { name: 'Formula for value' }).click();
		expect(
			await inspector
				.locator('textarea')
				.first()
				.evaluate((node) => getComputedStyle(node).fontFamily)
		).toContain('Consolas');
		await openPart(inspector, 'Appearance');
		const control = inspector.getByRole('combobox', { name: 'orientation' });
		expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(32);
		// Picking a widget theme changes the widget's font, never the Studio's.
		const widgetFont = () =>
			widget.evaluate((node) => getComputedStyle(node).getPropertyValue('--np-font'));
		expect(await widgetFont()).toContain('Geist');
		await openSection(page, 'themes');
		await studioPage(page).getByRole('button', { name: 'Original', exact: true }).click();
		await expect.poll(widgetFont).toContain('Bahnschrift');
		await expect(page.locator('.st-top')).toHaveCSS('font-family', /Geist/);
		await openSection(page, 'layouts');
		await widget.click();
		await openPart(inspector, 'Appearance');
		for (const width of [1280, 1024]) {
			await page.setViewportSize({ width, height: 960 });
			expect(await control.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
			await openSection(page, 'settings');
			await expect(page.getByRole('button', { name: /^About\b/ })).toBeVisible();
			await openSection(page, 'layouts');
			await openPart(inspector, 'Appearance');
		}
		await page.evaluate(() => {
			document.documentElement.style.zoom = '1.25';
		});
		const zoomed = await control.boundingBox();
		expect(zoomed!.height).toBeGreaterThanOrEqual(40);
		expect(zoomed!.x + zoomed!.width).toBeLessThanOrEqual(1024);
		await page.evaluate(() => {
			document.documentElement.style.zoom = '';
		});
	});
	expect(log.errors).toEqual([]);
	expect(log.mockWarns).toEqual([]);
});
